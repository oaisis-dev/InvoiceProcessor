"use client";

import { useQueryStates } from "nuqs";
import { createLoader, parseAsString, parseAsStringLiteral } from "nuqs/server";
import { startTransition } from "react";

export const inboxFilterParamsSchema = {
  q: parseAsString,
  status: parseAsStringLiteral([
    "received",
    "processing",
    "completed",
    "failed",
    "pending",
    "other",
  ]),
  tab: parseAsStringLiteral(["all", "other"]),
};

export function useInboxFilterParams() {
  const [params, setParams] = useQueryStates(inboxFilterParamsSchema, {
    startTransition,
  });

  return {
    params,
    setParams,
    hasFilter: Object.entries(params).some(
      ([key, value]) => key !== "tab" && value !== null,
    ),
  };
}

export const loadInboxFilterParams = createLoader(inboxFilterParamsSchema);
