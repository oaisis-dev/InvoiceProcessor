import React, { useState, useEffect, useCallback } from "react";
import { Box, Text, useApp } from "ink";
import { execSync } from "child_process";
import { services as allServices, type ServiceConfig } from "./services.js";
import {
  configureDocker,
  fetchServiceStatus,
  formatRelativeTime,
  deployService,
  type DeployEvent,
} from "./deploy-runner.js";
import { EnvSelector } from "./components/env-selector.js";
import { ServiceSelector } from "./components/service-selector.js";
import {
  DeployProgress,
  type ServiceDeployState,
} from "./components/deploy-progress.js";
import { DeploySummary } from "./components/deploy-summary.js";

type Phase = "select" | "deploying" | "done";

function makeEmptySteps() {
  return {
    configure: { status: "pending" as const },
    build: { status: "pending" as const },
    push: { status: "pending" as const },
    deploy: { status: "pending" as const },
  };
}

function cloneDeployStates(states: ServiceDeployState[]): ServiceDeployState[] {
  return states.map((state) => ({
    ...state,
    steps: {
      configure: { ...state.steps.configure },
      build: { ...state.steps.build },
      push: { ...state.steps.push },
      deploy: { ...state.steps.deploy },
    },
  }));
}

export function App() {
  const { exit } = useApp();
  const [phase, setPhase] = useState<Phase>("select");
  const [environment, setEnvironment] = useState("staging");
  const [statusMap, setStatusMap] = useState<
    Map<string, { status: string; lastDeploy: string }>
  >(new Map());
  const [statusLoading, setStatusLoading] = useState(true);
  const [deployStates, setDeployStates] = useState<ServiceDeployState[]>([]);
  const [currentDeployIdx, setCurrentDeployIdx] = useState(0);
  const [deployStartTime, setDeployStartTime] = useState(0);

  const gitSha = (() => {
    try {
      return execSync("git rev-parse --short HEAD").toString().trim();
    } catch {
      return "unknown";
    }
  })();

  // Fetch service statuses on mount
  useEffect(() => {
    async function fetchStatuses() {
      const results = await Promise.allSettled(
        allServices.map(async (svc) => {
          const result = await fetchServiceStatus(
            svc.cloudRunName,
            environment,
            svc.isJob
          );
          return { key: svc.key, ...result };
        })
      );

      const map = new Map<string, { status: string; lastDeploy: string }>();
      for (const r of results) {
        if (r.status === "fulfilled") {
          map.set(r.value.key, {
            status: r.value.status,
            lastDeploy: formatRelativeTime(r.value.lastDeploy),
          });
        }
      }
      setStatusMap(map);
      setStatusLoading(false);
    }
    fetchStatuses();
  }, [environment]);

  const handleSubmit = useCallback(
    async (selected: ServiceConfig[]) => {
      setPhase("deploying");
      setDeployStartTime(Date.now());

      const states: ServiceDeployState[] = selected.map((s) => ({
        service: s.key,
        steps: makeEmptySteps(),
      }));
      setDeployStates(cloneDeployStates(states));

      // Deploy sequentially
      let dockerConfigured = false;
      for (let i = 0; i < selected.length; i++) {
        setCurrentDeployIdx(i);
        const publishStates = () => setDeployStates(cloneDeployStates(states));

        const onEvent = (event: DeployEvent) => {
          const state = states[i];
          const step = state.steps[event.step];
          step.status = event.status;
          if (event.elapsed !== undefined) step.elapsed = event.elapsed;
          if (event.line) step.lastLine = event.line;
          if (event.serviceUrl) state.serviceUrl = event.serviceUrl;
          if (event.error) state.error = event.error;
          publishStates();
        };

        // Configure docker once (with visual feedback)
        if (!dockerConfigured) {
          onEvent({ service: selected[i].key, step: "configure", status: "running" });
          try {
            const cfgStart = Date.now();
            await configureDocker();
            onEvent({ service: selected[i].key, step: "configure", status: "done", elapsed: (Date.now() - cfgStart) / 1000 });
            dockerConfigured = true;
          } catch (err) {
            onEvent({ service: selected[i].key, step: "configure", status: "failed", error: err instanceof Error ? err.message : "Docker config failed" });
            states[i].error = "Docker config failed";
            publishStates();
            setPhase("done");
            return;
          }
        } else {
          // Mark configure as done for subsequent services
          states[i].steps.configure.status = "done";
          publishStates();
        }

        const result = await deployService(
          selected[i],
          environment,
          onEvent
        );

        if (!result.success) {
          states[i].error = states[i].error ?? "Deploy failed";
          publishStates();
          // Continue with next service — don't stop on failure
        }
      }

      setPhase("done");
    },
    [environment]
  );

  const handleCancel = useCallback(() => {
    exit();
  }, [exit]);

  return (
    <Box flexDirection="column" paddingTop={1}>
      <Text bold color="cyan">
        {"  Invoice Intelligence — Deploy"}
      </Text>
      <Text> </Text>

      {phase === "select" && (
        <>
          <EnvSelector value={environment} onChange={setEnvironment} />
          <Text> </Text>
          {statusLoading ? (
            <Text dimColor>{"  Loading service statuses..."}</Text>
          ) : (
            <ServiceSelector
              services={allServices}
              statusMap={statusMap}
              environment={environment}
              onSubmit={handleSubmit}
              onCancel={handleCancel}
            />
          )}
        </>
      )}

      {phase === "deploying" && (
        <DeployProgress
          services={deployStates}
          currentIndex={currentDeployIdx}
          total={deployStates.length}
          gitSha={gitSha}
          environment={environment}
        />
      )}

      {phase === "done" && (
        <DeploySummary
          services={deployStates}
          totalElapsed={(Date.now() - deployStartTime) / 1000}
        />
      )}
    </Box>
  );
}
