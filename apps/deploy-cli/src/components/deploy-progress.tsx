import React from "react";
import { Box, Text } from "ink";
import Spinner from "ink-spinner";
import type { StepName, StepStatus } from "../deploy-runner.js";

interface StepState {
  status: StepStatus;
  elapsed?: number;
  lastLine?: string;
}

export interface ServiceDeployState {
  service: string;
  steps: Record<StepName, StepState>;
  serviceUrl?: string;
  error?: string;
}

interface DeployProgressProps {
  services: ServiceDeployState[];
  currentIndex: number;
  total: number;
  gitSha: string;
  environment: string;
}

const stepLabels: Record<StepName, string> = {
  configure: "Configure Docker",
  build: "Build Docker image",
  push: "Push to Artifact Registry",
  deploy: "Deploy to Cloud Run",
};

function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 3) + "...";
}

function StepLine({ name, state }: { name: StepName; state: StepState }) {
  const label = stepLabels[name];
  const dots = ".".repeat(Math.max(1, 34 - label.length));
  const secondaryLine = state.lastLine ? truncate(state.lastLine, 70) : " ";

  let primaryLine: React.ReactNode;

  if (state.status === "done") {
    primaryLine = (
      <Text>
        {"    "}
        <Text color="green">+</Text>
        {` ${label} ${dots} `}
        <Text dimColor>{state.elapsed?.toFixed(0)}s</Text>
      </Text>
    );
  } else if (state.status === "failed") {
    primaryLine = (
      <Text>
        {"    "}
        <Text color="red">x</Text>
        {` ${label} ${dots} `}
        <Text color="red">failed</Text>
      </Text>
    );
  } else if (state.status === "running") {
    primaryLine = (
      <Box>
        <Text>{"    "}</Text>
        <Text color="cyan">
          <Spinner type="dots" />
        </Text>
        <Text>{` ${label} ${dots}`}</Text>
      </Box>
    );
  } else {
    primaryLine = (
      <Text dimColor>
        {"    o "}
        {label}
      </Text>
    );
  }

  return (
    <Box flexDirection="column">
      {primaryLine}
      <Text dimColor>{"      "}{secondaryLine}</Text>
    </Box>
  );
}

export function DeployProgress({
  services,
  currentIndex,
  total,
  gitSha,
  environment,
}: DeployProgressProps) {
  const completed = services.filter((s) => {
    const deployStep = s.steps.deploy;
    return deployStep.status === "done" || deployStep.status === "failed";
  }).length;

  const pct = total > 0 ? Math.floor((completed / total) * 100) : 0;
  const barWidth = 40;
  const filled = total > 0 ? Math.floor((completed / total) * barWidth) : 0;
  const bar = "=".repeat(filled) + "-".repeat(barWidth - filled);

  return (
    <Box flexDirection="column">
      <Text color="cyan">
        {"  "}Deploying {total} service{total > 1 ? "s" : ""} to{" "}
        {environment.toUpperCase()} ({gitSha})
      </Text>
      <Text> </Text>

      {services.map((svc, i) => (
        <Box key={svc.service} flexDirection="column">
          <Text bold={i === currentIndex}>
            {"  "}[{i + 1}/{total}]{" "}
            <Text color={svc.error ? "red" : i <= currentIndex ? "white" : "gray"}>
              {svc.service}
            </Text>
          </Text>
          <StepLine name="configure" state={svc.steps.configure} />
          <StepLine name="build" state={svc.steps.build} />
          <StepLine name="push" state={svc.steps.push} />
          <StepLine name="deploy" state={svc.steps.deploy} />
          {svc.error && (
            <Text color="red">{"    Error: "}{svc.error}</Text>
          )}
          <Text> </Text>
        </Box>
      ))}

      <Text>
        {"  "}
        <Text color="cyan">{bar}</Text>
        {` ${pct}% (${completed}/${total} complete)`}
      </Text>
    </Box>
  );
}
