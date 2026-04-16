import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import type { ServiceConfig } from "../services.js";

interface ServiceStatus {
  status: string;
  lastDeploy: string;
}

interface ServiceSelectorProps {
  services: ServiceConfig[];
  statusMap: Map<string, ServiceStatus>;
  environment: string;
  onSubmit: (selected: ServiceConfig[]) => void;
  onCancel: () => void;
}

export function ServiceSelector({
  services,
  statusMap,
  environment,
  onSubmit,
  onCancel,
}: ServiceSelectorProps) {
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useInput((input, key) => {
    if (key.upArrow) {
      setCursor((c) => (c > 0 ? c - 1 : services.length - 1));
    } else if (key.downArrow) {
      setCursor((c) => (c < services.length - 1 ? c + 1 : 0));
    } else if (input === " ") {
      setSelected((prev) => {
        const next = new Set(prev);
        const svcKey = services[cursor].key;
        if (next.has(svcKey)) {
          next.delete(svcKey);
        } else {
          next.add(svcKey);
        }
        return next;
      });
    } else if (input === "a") {
      setSelected(new Set(services.map((s) => s.key)));
    } else if (input === "n") {
      setSelected(new Set());
    } else if (key.return) {
      if (selected.size > 0) {
        onSubmit(services.filter((s) => selected.has(s.key)));
      }
    } else if (key.escape) {
      onCancel();
    }
  });

  return (
    <Box flexDirection="column">
      <Text dimColor>  Select services to deploy:</Text>
      <Text> </Text>
      {services.map((svc, i) => {
        const isCursor = i === cursor;
        const isSelected = selected.has(svc.key);
        const status = statusMap.get(svc.key);

        const cloudRunName =
          environment === "production"
            ? svc.cloudRunName
            : `${svc.cloudRunName}-${environment}`;

        const statusDot =
          status?.status === "True" ? (
            <Text color="green">●</Text>
          ) : status?.status === "Unknown" ? (
            <Text color="gray">?</Text>
          ) : (
            <Text color="yellow">⚠</Text>
          );

        return (
          <Box key={svc.key}>
            <Text color={isCursor ? "cyan" : undefined}>
              {isCursor ? "  ❯ " : "    "}
            </Text>
            <Text color={isSelected ? "green" : "gray"}>
              {isSelected ? "◉" : "○"}
            </Text>
            <Text color={isCursor ? "white" : "gray"}>
              {" "}
              {svc.key.padEnd(16)}
            </Text>
            <Text dimColor>{cloudRunName.padEnd(30)}</Text>
            {statusDot}
            <Text dimColor> {status?.lastDeploy ?? ""}</Text>
          </Box>
        );
      })}
      <Text> </Text>
      <Text dimColor>
        {"  ↑↓ navigate   space toggle   a all   n none   enter deploy   esc quit"}
      </Text>
      {selected.size > 0 && (
        <Text color="cyan">
          {"  "}
          {selected.size} service{selected.size > 1 ? "s" : ""} selected
        </Text>
      )}
    </Box>
  );
}
