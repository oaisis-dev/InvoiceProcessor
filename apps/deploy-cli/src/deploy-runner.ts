import { resolve, dirname, basename } from "path";
import { fileURLToPath } from "url";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "fs";
import { execSync, spawn } from "child_process";
import * as pty from "@lydell/node-pty";
import { PROJECT_ID, REGION, REGISTRY } from "./constants.js";

/** Escape an argument for cmd.exe — prevents || being interpreted as command chaining */
function escapeForShell(arg: string): string {
  if (process.platform !== "win32") return arg;
  // cmd.exe interprets || as OR, ^ as escape. Wrap in double quotes to prevent interpretation.
  if (arg.includes("||") || arg.includes("^")) {
    return `"${arg}"`;
  }
  return arg;
}
import type { ServiceConfig } from "./services.js";

export type StepName = "configure" | "build" | "push" | "deploy";
export type StepStatus = "pending" | "running" | "done" | "failed";

export interface DeployEvent {
  service: string;
  step: StepName;
  status: StepStatus;
  line?: string;
  elapsed?: number;
  serviceUrl?: string;
  error?: string;
}

export type DeployCallback = (event: DeployEvent) => void;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function getRepoRoot(): string {
  return resolve(__dirname, "..", "..", "..");
}

function getGitSha(): string {
  return execSync("git rev-parse --short HEAD", { cwd: getRepoRoot() })
    .toString()
    .trim();
}

function loadEnvDeploy(): void {
  const envFile = resolve(getRepoRoot(), ".env.deploy");
  try {
    const content = readFileSync(envFile, "utf-8");
    for (const line of content.split("\n")) {
      const match = line.match(/^\s*([^#=][^=]*)=(.*)$/);
      if (match) {
        process.env[match[1].trim()] = match[2].trim();
      }
    }
  } catch {
    // .env.deploy doesn't exist
  }
}

const ANSI_ESCAPE_PATTERN = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function sanitizeOutputLine(line: string): string {
  return line
    .replace(ANSI_ESCAPE_PATTERN, "")
    .replace(CONTROL_CHAR_PATTERN, "")
    .trim();
}

export function createOutputLineBuffer(onLine?: (line: string) => void): {
  push: (chunk: Buffer | string) => void;
  flush: () => void;
} {
  let pending = "";

  function emit(rawLine: string): void {
    const line = sanitizeOutputLine(rawLine);
    if (line && !line.includes("Waiting")) {
      onLine?.(line);
    }
  }

  return {
    push(chunk: Buffer | string) {
      pending += chunk.toString();
      const parts = pending.split(/\r\n|\n|\r/);
      pending = parts.pop() ?? "";

      for (const part of parts) {
        emit(part);
      }
    },
    flush() {
      if (!pending) {
        return;
      }

      emit(pending);
      pending = "";
    },
  };
}

function writeDebugLog(message: string): void {
  const debugLogPath = process.env.DEPLOY_CLI_DEBUG_LOG;
  if (!debugLogPath) {
    return;
  }

  appendFileSync(debugLogPath, `${new Date().toISOString()} ${message}\n`);
}

const FILTERED_COPY_NAMES = new Set([
  ".git",
  ".next",
  ".turbo",
  "__pycache__",
  "coverage",
  "dist",
  "e2e",
  "node_modules",
  "playwright-report",
  "test",
  "tests",
]);

function shouldSkipCopiedPath(sourcePath: string): boolean {
  const name = basename(sourcePath);
  if (FILTERED_COPY_NAMES.has(name)) {
    return true;
  }

  if (name === ".env" || name.startsWith(".env.")) {
    return true;
  }

  return name === ".DS_Store" || name === "Thumbs.db";
}

function copyFilteredTree(sourcePath: string, destinationPath: string): void {
  cpSync(sourcePath, destinationPath, {
    recursive: true,
    filter: (currentSource) => !shouldSkipCopiedPath(currentSource),
  });
}

function shouldUsePreparedBuildContext(config: ServiceConfig): boolean {
  return config.buildContext === "." && config.dockerfile.startsWith("apps/");
}

function prepareBuildContext(config: ServiceConfig, repoRoot: string): {
  contextDir: string;
  cleanup: () => void;
} {
  const contextDir = mkdtempSync(resolve(repoRoot, ".deploy-build-"));

  const rootFiles = ["package.json", "bun.lock", "turbo.json"];
  for (const file of rootFiles) {
    const sourcePath = resolve(repoRoot, file);
    if (existsSync(sourcePath)) {
      cpSync(sourcePath, resolve(contextDir, file));
    }
  }

  const packagesDir = resolve(repoRoot, "packages");
  if (existsSync(packagesDir)) {
    copyFilteredTree(packagesDir, resolve(contextDir, "packages"));
  }

  const appsDir = resolve(repoRoot, "apps");
  const appEntries = readdirSync(appsDir, { withFileTypes: true });
  for (const entry of appEntries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const packageJsonPath = resolve(appsDir, entry.name, "package.json");
    if (!existsSync(packageJsonPath)) {
      continue;
    }

    const targetDir = resolve(contextDir, "apps", entry.name);
    mkdirSync(targetDir, { recursive: true });
    cpSync(packageJsonPath, resolve(targetDir, "package.json"));
  }

  const appDirRel = dirname(config.dockerfile);
  copyFilteredTree(resolve(repoRoot, appDirRel), resolve(contextDir, appDirRel));

  writeDebugLog(
    `[build-context] prepared ${contextDir} for ${config.key} from ${appDirRel}`
  );

  return {
    contextDir,
    cleanup: () => {
      rmSync(contextDir, { recursive: true, force: true });
    },
  };
}

function runPtyCommand(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    onLine?: (line: string) => void;
  }
): Promise<{ exitCode: number; output: string }> {
  return new Promise((resolve, reject) => {
    writeDebugLog(
      `[pty-spawn] cwd=${options.cwd ?? process.cwd()} command=${command} args=${JSON.stringify(args)}`
    );

    let output = "";
    const outputBuffer = createOutputLineBuffer(options.onLine);
    let proc: pty.IPty;
    try {
      proc = pty.spawn(command, args, {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        cols: 120,
        rows: 40,
        name: "xterm-color",
      });
    } catch (error) {
      writeDebugLog(`[pty-error] ${error instanceof Error ? error.message : String(error)}`);
      reject(error);
      return;
    }

    const dataDisposable = proc.onData((data) => {
      output += data;
      writeDebugLog(`[pty-chunk] ${JSON.stringify(data)}`);
      outputBuffer.push(data);
    });
    const exitDisposable = proc.onExit(({ exitCode, signal }) => {
      dataDisposable.dispose();
      exitDisposable.dispose();
      outputBuffer.flush();
      writeDebugLog(`[pty-close] exitCode=${exitCode} signal=${signal ?? ""}`);
      resolve({ exitCode, output });
    });

    try {
      writeDebugLog(`[pty-pid] ${proc.pid}`);
    } catch (error) {
      writeDebugLog(
        `[pty-pid-error] ${error instanceof Error ? error.message : String(error)}`
      );
    }
  });
}

/** Run a command, stream output line by line, return exit code + captured output */
function runCommand(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    onLine?: (line: string) => void;
    shell?: boolean;
    usePty?: boolean;
  }
): Promise<{ exitCode: number; output: string }> {
  if (options.usePty && process.platform === "win32") {
    return runPtyCommand(command, args, options);
  }

  return new Promise((resolve, reject) => {
    const shell = options.shell ?? false;
    writeDebugLog(
      `[spawn] shell=${shell} cwd=${options.cwd ?? process.cwd()} command=${command} args=${JSON.stringify(args)}`
    );

    const proc = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      shell,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let output = "";
    const stdoutBuffer = createOutputLineBuffer(options.onLine);
    const stderrBuffer = createOutputLineBuffer(options.onLine);

    proc.stdout.on("data", (data: Buffer | string) => {
      const text = data.toString();
      output += text;
      writeDebugLog(`[stdout-chunk] ${JSON.stringify(text)}`);
      stdoutBuffer.push(data);
    });
    proc.stderr.on("data", (data: Buffer | string) => {
      const text = data.toString();
      output += text;
      writeDebugLog(`[stderr-chunk] ${JSON.stringify(text)}`);
      stderrBuffer.push(data);
    });

    proc.on("error", (err) => {
      writeDebugLog(`[error] ${err instanceof Error ? err.message : String(err)}`);
      reject(err);
    });
    proc.on("close", (code) => {
      stdoutBuffer.flush();
      stderrBuffer.flush();
      writeDebugLog(`[close] exitCode=${code ?? 1}`);
      resolve({ exitCode: code ?? 1, output });
    });
  });
}

export async function configureDocker(): Promise<void> {
  // Check if already configured
  try {
    const dockerConfigPath = resolve(
      process.env.USERPROFILE ?? process.env.HOME ?? "",
      ".docker",
      "config.json"
    );
    const config = readFileSync(dockerConfigPath, "utf-8");
    if (config.includes(`${REGION}-docker.pkg.dev`)) {
      return;
    }
  } catch {
    // need to configure
  }

  const { exitCode } = await runCommand("gcloud", [
    "auth",
    "configure-docker",
    `${REGION}-docker.pkg.dev`,
    "--quiet",
  ], { shell: process.platform === "win32" });

  if (exitCode !== 0) {
    throw new Error("Failed to configure Docker for Artifact Registry");
  }
}

export async function fetchServiceStatus(
  cloudRunName: string,
  environment: string,
  isJob?: boolean
): Promise<{ status: string; lastDeploy: string }> {
  const name =
    environment === "production"
      ? cloudRunName
      : `${cloudRunName}-${environment}`;

  try {
    const cmd = isJob ? "jobs" : "services";
    const format = isJob
      ? "value(metadata.annotations.run.googleapis.com/lastModified)"
      : "value(status.conditions[0].status,metadata.annotations.run.googleapis.com/lastModified)";

    const { exitCode, output } = await runCommand("gcloud", [
      "run",
      cmd,
      "describe",
      name,
      "--region",
      REGION,
      "--project",
      PROJECT_ID,
      "--format",
      format,
    ], { shell: process.platform === "win32" });

    if (exitCode !== 0) return { status: "Unknown", lastDeploy: "" };

    const parts = output.trim().split("\t");
    if (isJob) {
      return { status: "True", lastDeploy: parts[0] ?? "" };
    }
    return { status: parts[0] ?? "Unknown", lastDeploy: parts[1] ?? "" };
  } catch {
    return { status: "Unknown", lastDeploy: "" };
  }
}

export function formatRelativeTime(isoDate: string): string {
  if (!isoDate) return "—";
  const diff = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export async function deployService(
  config: ServiceConfig,
  environment: string,
  onEvent: DeployCallback,
  promoteSha?: string
): Promise<{ success: boolean; serviceUrl?: string }> {
  const repoRoot = getRepoRoot();
  const gitSha = getGitSha();
  const isProd = environment === "production";
  const saSuffix = isProd ? "" : "-stg";

  if (config.ciOnlyReason) {
    onEvent({
      service: config.key,
      step: "deploy",
      status: "failed",
      error: `${config.key} can only be deployed via CI: ${config.ciOnlyReason}`,
    });
    return { success: false };
  }

  if (isProd && config.requiresProdRebuild) {
    onEvent({
      service: config.key,
      step: "deploy",
      status: "failed",
      error:
        `${config.key} bakes build-time NEXT_PUBLIC_* values into the image; ` +
        `promote via CI: gh workflow run deploy-${config.key}.yml ` +
        `-f environment=production -f promote_sha=<sha>`,
    });
    return { success: false };
  }

  const fullTag = `${REGISTRY}/${config.imageName}:staging-${gitSha}`;
  const latestTag = `${REGISTRY}/${config.imageName}:staging-latest`;

  const imageRef = isProd
    ? `${REGISTRY}/${config.imageName}:staging-${promoteSha ?? "latest"}`
    : fullTag;
  const cloudRunName = isProd
    ? config.cloudRunName
    : `${config.cloudRunName}-${environment}`;

  // Load .env.deploy unconditionally — populates process.env for both
  // build-time args (NEXT_PUBLIC_*) and runtime env-var lookups. Idempotent
  // and cheap; missing file is silently ignored.
  loadEnvDeploy();

  // Step 1: Build
  if (!isProd) {
    const stepStart = Date.now();
    onEvent({
      service: config.key,
      step: "build",
      status: "running",
      line: shouldUsePreparedBuildContext(config)
        ? "Preparing minimal Docker build context..."
        : "Preparing Docker build context...",
    });

    try {
      const preparedContext = shouldUsePreparedBuildContext(config)
        ? prepareBuildContext(config, repoRoot)
        : null;
      const buildContextPath = preparedContext?.contextDir ?? resolve(repoRoot, config.buildContext);

      onEvent({
        service: config.key,
        step: "build",
        status: "running",
        line: "Starting Docker build...",
      });

      const buildArgs = [
        "build",
        "--progress=plain",
        "-f",
        resolve(repoRoot, config.dockerfile),
        "-t",
        fullTag,
        "-t",
        latestTag,
        ...(config.getBuildArgs?.() ?? []),
        buildContextPath,
      ];

      try {
        const { exitCode } = await runCommand("docker", buildArgs, {
          cwd: repoRoot,
          env: { BUILDKIT_PROGRESS: "plain" },
          shell: false,
          usePty: true,
          onLine: (line) => {
            writeDebugLog(`[build-line] ${line}`);
            onEvent({ service: config.key, step: "build", status: "running", line });
          },
        });

        if (exitCode !== 0) throw new Error(`Docker build exited with code ${exitCode}`);
      } finally {
        preparedContext?.cleanup();
      }

      onEvent({
        service: config.key,
        step: "build",
        status: "done",
        elapsed: (Date.now() - stepStart) / 1000,
      });
    } catch (err) {
      onEvent({
        service: config.key,
        step: "build",
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
      return { success: false };
    }

    // Step 2: Push
    const pushStart = Date.now();
    onEvent({ service: config.key, step: "push", status: "running" });

    try {
      const pushTargets = [fullTag, latestTag];
      for (const pushTarget of pushTargets) {
        onEvent({
          service: config.key,
          step: "push",
          status: "running",
          line: `Pushing ${pushTarget.split(":").pop()}...`,
        });

        const { exitCode } = await runCommand("docker", [
          "push",
          pushTarget,
        ], {
          shell: false,
          usePty: true,
          onLine: (line) => {
            writeDebugLog(`[push-line] ${line}`);
            onEvent({ service: config.key, step: "push", status: "running", line });
          },
        });

        if (exitCode !== 0) {
          throw new Error(`Docker push failed for ${pushTarget} with code ${exitCode}`);
        }
      }

      onEvent({
        service: config.key,
        step: "push",
        status: "done",
        elapsed: (Date.now() - pushStart) / 1000,
      });
    } catch (err) {
      onEvent({
        service: config.key,
        step: "push",
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
      return { success: false };
    }
  }

  // Step 3: Deploy
  const deployStart = Date.now();
  onEvent({ service: config.key, step: "deploy", status: "running" });

  try {
    let serviceUrl: string | undefined;
    let deployOutput = "";

    // Multi-container manifest path (worker = invoice-worker-ts + ocr sidecar).
    // Mirrors the CI workflow at .github/workflows/deploy-ts-worker-invoice.yml.
    if (config.multiContainerManifest) {
      const sha = isProd ? (promoteSha ?? "latest") : gitSha;
      const workerImage = `${REGISTRY}/invoice-worker-ts:staging-${sha}`;
      const ocrImage = `${REGISTRY}/ocr-service:staging-${sha}`;
      const manifestSrc = resolve(
        repoRoot,
        isProd ? config.multiContainerManifest.production : config.multiContainerManifest.staging
      );
      const renderedPath = resolve(repoRoot, `.deploy-rendered-${config.key}.yaml`);
      const manifest = readFileSync(manifestSrc, "utf-8")
        .replaceAll("__WORKER_IMAGE__", workerImage)
        .replaceAll("__OCR_IMAGE__", ocrImage);
      writeFileSync(renderedPath, manifest);

      onEvent({
        service: config.key,
        step: "deploy",
        status: "running",
        line: `Rendering ${manifestSrc} → ${renderedPath}`,
      });

      try {
        const { exitCode: replaceExitCode } = await runCommand("gcloud", [
          "run", "services", "replace", renderedPath,
          "--region", REGION,
          "--project", PROJECT_ID,
        ], {
          shell: process.platform === "win32",
          onLine: (line) => {
            deployOutput += line + "\n";
            writeDebugLog(`[replace-line] ${line}`);
            onEvent({ service: config.key, step: "deploy", status: "running", line });
          },
        });
        if (replaceExitCode !== 0) {
          throw new Error(`gcloud run services replace exited with code ${replaceExitCode}`);
        }
      } finally {
        rmSync(renderedPath, { force: true });
      }

      // Idempotent Pub/Sub invoker IAM binding (mirrors CI workflow).
      await runCommand("gcloud", [
        "run", "services", "add-iam-policy-binding", cloudRunName,
        "--region", REGION,
        "--project", PROJECT_ID,
        `--member=serviceAccount:${config.serviceAccount}${saSuffix}@${PROJECT_ID}.iam.gserviceaccount.com`,
        "--role=roles/run.invoker",
      ], { shell: process.platform === "win32" });

      // Surface URL for downstream display.
      const { output: urlOutput } = await runCommand("gcloud", [
        "run", "services", "describe", cloudRunName,
        "--region", REGION,
        "--project", PROJECT_ID,
        "--format=value(status.url)",
      ], { shell: process.platform === "win32" });
      serviceUrl = urlOutput.trim();

      onEvent({
        service: config.key,
        step: "deploy",
        status: "done",
        elapsed: (Date.now() - deployStart) / 1000,
        serviceUrl,
      });
      return { success: true, serviceUrl };
    }

    const extraArgs = (config.getExtraDeployArgs?.(environment) ?? []).map(escapeForShell);

    // Re-apply non-secret runtime env vars on every deploy. Cloud Run
    // preserves env across revisions, but we don't want deploys to depend on
    // that hidden state — see ServiceConfig.getRuntimeEnvVars.
    const runtimeEnv = config.getRuntimeEnvVars?.(environment) ?? {};
    const runtimeEnvArgs = Object.keys(runtimeEnv).length > 0
      ? [`--update-env-vars=^||^${
          Object.entries(runtimeEnv)
            .map(([k, v]) => `${k}=${v}`)
            .join("||")
        }`].map(escapeForShell)
      : [];

    const baseArgs = config.isJob
      ? ["run", "jobs", "update", cloudRunName, "--image", imageRef, "--region", REGION, "--project", PROJECT_ID]
      : [
          "run", "deploy", cloudRunName,
          "--image", imageRef,
          "--region", REGION,
          "--project", PROJECT_ID,
          `--service-account=${config.serviceAccount}${saSuffix}@${PROJECT_ID}.iam.gserviceaccount.com`,
          ...runtimeEnvArgs,
          ...extraArgs,
        ];

    const { exitCode, output } = await runCommand("gcloud", baseArgs, {
      shell: process.platform === "win32",
      onLine: (line) => {
        deployOutput += line + "\n";
        writeDebugLog(`[deploy-line] ${line}`);
        onEvent({ service: config.key, step: "deploy", status: "running", line });
      },
    });

    if (exitCode !== 0) throw new Error(`gcloud deploy exited with code ${exitCode}`);

    if (!config.isJob) {
      onEvent({
        service: config.key,
        step: "deploy",
        status: "running",
        line: "Routing 100% traffic to latest ready revision...",
      });

      const { exitCode: trafficExitCode, output: trafficOutput } = await runCommand("gcloud", [
        "run",
        "services",
        "update-traffic",
        cloudRunName,
        "--to-latest",
        "--region",
        REGION,
        "--project",
        PROJECT_ID,
      ], {
        shell: process.platform === "win32",
        onLine: (line) => {
          deployOutput += line + "\n";
          writeDebugLog(`[traffic-line] ${line}`);
          onEvent({ service: config.key, step: "deploy", status: "running", line });
        },
      });

      if (trafficExitCode !== 0) {
        throw new Error(`gcloud update-traffic exited with code ${trafficExitCode}`);
      }

      deployOutput += trafficOutput;
    }

    const urlMatch = deployOutput.match(/Service URL:\s*(https:\/\/\S+)/);
    if (urlMatch) {
      serviceUrl = urlMatch[1];
    }

    onEvent({
      service: config.key,
      step: "deploy",
      status: "done",
      elapsed: (Date.now() - deployStart) / 1000,
      serviceUrl,
    });

    return { success: true, serviceUrl };
  } catch (err) {
    onEvent({
      service: config.key,
      step: "deploy",
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
    return { success: false };
  }
}
