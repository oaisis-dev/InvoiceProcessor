import React from "react";
import { Box, Text, useInput } from "ink";

interface EnvSelectorProps {
  value: string;
  onChange: (env: string) => void;
}

const environments = ["staging", "production"];

export function EnvSelector({ value, onChange }: EnvSelectorProps) {
  useInput((_input, key) => {
    if (key.leftArrow || key.rightArrow) {
      const idx = environments.indexOf(value);
      const next = key.rightArrow
        ? (idx + 1) % environments.length
        : (idx - 1 + environments.length) % environments.length;
      onChange(environments[next]);
    }
  });

  return (
    <Box>
      <Text dimColor>  Environment:  </Text>
      {environments.map((env) => (
        <React.Fragment key={env}>
          <Text color={env === value ? "cyan" : "gray"}>
            {env === value ? "●" : "○"} {env}
          </Text>
          <Text>   </Text>
        </React.Fragment>
      ))}
      <Text dimColor>← → to switch</Text>
    </Box>
  );
}
