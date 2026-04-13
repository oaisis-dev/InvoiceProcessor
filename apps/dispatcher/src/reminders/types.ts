/** Shared types for the pluggable reminder scanner system. */

import type { SupabaseClient } from "../models.ts";

/** Dependencies injected into each scanner. */
export interface ReminderScanDeps {
  db: SupabaseClient;
}

/** Stats returned by a single scanner run. */
export interface ReminderScanResult {
  scanner: string;
  scanned: number;
  created: number;
  skipped: number;
  errors: number;
}

/**
 * Interface for reminder scanners.
 *
 * Each scanner queries for a specific condition (e.g. stale invoices)
 * and creates activity events for matching records. To add a new
 * reminder type, implement this interface and register in the registry.
 */
export interface ReminderScanner {
  /** Scanner name, used for logging and stats. */
  readonly name: string;
  /** Run the scan and return stats. */
  scan(deps: ReminderScanDeps): Promise<ReminderScanResult>;
}
