#!/usr/bin/env node
import React from "react";
import { render } from "ink";
import meow from "meow";
import { App } from "./app.js";
import { services } from "./services.js";
import { configureDocker, deployService, type DeployEvent } from "./deploy-runner.js";

const cli = meow(
  `
  Usage
    $ deploy              Interactive TUI mode
    $ deploy --service    Direct deploy (no TUI)

  Options
    --service, -s   Service to deploy (${services.map((s) => s.key).join(", ")})
    --env, -e       Environment (staging, production) [default: staging]

  Examples
    $ deploy
    $ deploy --service frontend --env staging
    $ deploy --service all --env production
`,
  {
    importMeta: import.meta,
    flags: {
      service: { type: "string", shortFlag: "s" },
      env: { type: "string", shortFlag: "e", default: "staging" },
    },
  }
);

async function directDeploy(serviceKey: string, environment: string) {
  const targets =
    serviceKey === "all"
      ? services
      : services.filter((s) => s.key === serviceKey);

  if (targets.length === 0) {
    console.error(`Unknown service: ${serviceKey}`);
    process.exit(1);
  }

  console.log(`Deploying ${targets.length} service(s) to ${environment}...\n`);

  await configureDocker();

  for (const svc of targets) {
    console.log(`\n[${svc.key}]`);
    const onEvent = (event: DeployEvent) => {
      if (event.status === "running" && event.line) {
        // Only show non-noisy lines
        if (!event.line.includes("Waiting")) {
          process.stdout.write(`  ${event.step}: ${event.line}\n`);
        }
      } else if (event.status === "done") {
        console.log(
          `  ✓ ${event.step} (${event.elapsed?.toFixed(0)}s)${event.serviceUrl ? ` → ${event.serviceUrl}` : ""}`
        );
      } else if (event.status === "failed") {
        console.error(`  ✗ ${event.step}: ${event.error}`);
      }
    };

    const result = await deployService(svc, environment, onEvent);
    if (!result.success) {
      console.error(`  Deploy failed for ${svc.key}`);
    }
  }
}

// Direct mode or interactive TUI
if (cli.flags.service) {
  directDeploy(cli.flags.service, cli.flags.env).catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  render(<App />);
}
