import React from "react";
import { Box, Text, useInput, useApp } from "ink";
import type { ServiceDeployState } from "./deploy-progress.js";

interface DeploySummaryProps {
  services: ServiceDeployState[];
  totalElapsed: number;
}

export function DeploySummary({ services, totalElapsed }: DeploySummaryProps) {
  const { exit } = useApp();

  useInput(() => {
    exit();
    // Ink's exit() unmounts the component but doesn't terminate the process.
    // Force exit after a short delay to clean up any lingering handles (pty, timers).
    setTimeout(() => process.exit(0), 100);
  });

  const failed = services.filter((s) => s.error);
  const succeeded = services.filter((s) => !s.error);
  const mins = Math.floor(totalElapsed / 60);
  const secs = Math.floor(totalElapsed % 60);
  const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

  return (
    <Box flexDirection="column">
      <Text> </Text>
      {failed.length === 0 ? (
        <Text color="green" bold>
          {`  ✓ Deploy complete! (${timeStr})`}
        </Text>
      ) : (
        <Text color="red" bold>
          {"  "}Deploy finished with {failed.length} error
          {failed.length > 1 ? "s" : ""} ({timeStr})
        </Text>
      )}
      <Text> </Text>

      {succeeded.map((svc) => (
        <Box key={svc.service}>
          <Text color="green">{"  ✓ "}</Text>
          <Text>{svc.service.padEnd(16)}</Text>
          {svc.serviceUrl ? (
            <Text color="cyan">{svc.serviceUrl}</Text>
          ) : (
            <Text dimColor>updated</Text>
          )}
        </Box>
      ))}

      {failed.map((svc) => (
        <Box key={svc.service}>
          <Text color="red">{"  ✗ "}</Text>
          <Text>{svc.service.padEnd(16)}</Text>
          <Text color="red">{svc.error}</Text>
        </Box>
      ))}

      <Text> </Text>
      <Text dimColor>{"  Press any key to exit"}</Text>
    </Box>
  );
}
