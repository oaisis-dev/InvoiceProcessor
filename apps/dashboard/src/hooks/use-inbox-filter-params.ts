"use client";

import { useQueryStates } from "nuqs";
import { createLoader, parseAsString, parseAsStringLiteral } from "nuqs/server";
import { startTransition } from "react";

export const inboxFilterParamsSchema = {
  q: parseAsString,
  tab: parseAsStringLiteral(["all", "folders"]),
  groupBy: parseAsStringLiteral(["none", "vendor", "date", "status", "sender"]),
  folder: parseAsString,
};

export function useInboxFilterParams() {
  const [params, setParams] = useQueryStates(inboxFilterParamsSchema, {
    startTransition,
  });

  return {
    params,
    setParams,
    hasFilter: !!params.q,
  };
}

export const loadInboxFilterParams = createLoader(inboxFilterParamsSchema);
