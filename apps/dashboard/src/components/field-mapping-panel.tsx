"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { X, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  buildFieldEntries,
  type FieldEntry,
  type FieldStatus,
  type OrgField,
  type OrgMapping,
  type NormalizationSetting,
  type SectionType,
} from "@/lib/field-mapping-utils";
import { FieldSection } from "./field-mapping/field-section";
import { FieldRow } from "./field-mapping/field-row";
import { ParsingSettingsSection } from "./field-mapping/parsing-settings-section";

type ParseFailureRec = {
  id: string;
  raw_label: string;
  suggested_field_key: string | null;
  vendor_name: string | null;
};

interface FieldMappingPanelProps {
  invoiceId: string;
  vendorName: string | null;
  rawExtraction: Record<string, unknown> | null;
  detectedSettings: Record<string, string> | null;
  onUnmappedCount: (count: number) => void;
  onClose: () => void;
  /** When false the panel is hidden (CSS) but stays mounted to preserve state. */
  visible?: boolean;
}

type FilterMode = "all" | "unmapped" | "excluded";

export function FieldMappingPanel({
  invoiceId,
  vendorName,
  rawExtraction,
  detectedSettings,
  onUnmappedCount,
  onClose,
  visible = true,
}: FieldMappingPanelProps) {
  const [orgFields, setOrgFields] = useState<OrgField[]>([]);
  const [orgMappings, setOrgMappings] = useState<OrgMapping[]>([]);
  const [normSettings, setNormSettings] = useState<NormalizationSetting[]>([]);
  const [systemDefaults, setSystemDefaults] = useState<Record<string, string>>({});
  const [formatOptions, setFormatOptions] = useState<Record<string, { option_value: string; display_label: string; is_default: boolean }[]>>({});
  const [parseFailures, setParseFailures] = useState<ParseFailureRec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [search, setSearch] = useState("");
  const [hasFetched, setHasFetched] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/invoices/${invoiceId}/field-mapping`);
      if (!res.ok) {
        setError("Failed to load field mapping data.");
        return;
      }
      const data = await res.json();
      setOrgFields(data.org_fields ?? []);
      setOrgMappings(data.org_mappings ?? []);
      setNormSettings(data.normalization_settings ?? []);
      const sd = data.system_defaults;
      setSystemDefaults(
        sd && typeof sd === "object" && !Array.isArray(sd) ? sd : {}
      );
      setFormatOptions(data.format_options ?? {});
      setParseFailures(data.parse_failure_recommendations ?? []);
      setHasFetched(true);
    } catch {
      setError("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  // Only fetch when first made visible (lazy load)
  useEffect(() => {
    if (visible && !hasFetched) {
      fetchData();
    }
  }, [visible, hasFetched, fetchData]);

  // Compute field entries (memoized to avoid recomputation on every render)
  const allEntries = useMemo(
    () => rawExtraction ? buildFieldEntries(rawExtraction, orgFields, orgMappings) : [],
    [rawExtraction, orgFields, orgMappings]
  );

  // Report unmapped count to parent
  const unmappedCount = allEntries.filter((e) => e.status === "unmapped").length;
  useEffect(() => {
    onUnmappedCount(unmappedCount);
  }, [unmappedCount, onUnmappedCount]);

  // Apply filter + search
  const filteredEntries = allEntries.filter((e) => {
    if (filter !== "all" && e.status !== (filter as FieldStatus)) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        e.rawLabel.toLowerCase().includes(q) ||
        (e.canonicalFieldKey?.toLowerCase().includes(q) ?? false) ||
        (e.canonicalDisplayName?.toLowerCase().includes(q) ?? false)
      );
    }
    return true;
  });

  // Group by section
  const sections: SectionType[] = ["header", "line_item", "summary"];
  const grouped = sections.map((s) => ({
    sectionType: s,
    entries: filteredEntries.filter((e) => e.sectionType === s),
  }));

  if (!rawExtraction) {
    return (
      <div className="flex h-full flex-col bg-background">
        <PanelHeader onClose={onClose} onRefresh={fetchData} />
        <div className="flex flex-1 items-center justify-center p-6">
          <p className="text-sm text-muted-foreground text-center">
            Field mapping data is not available for this invoice.
            <br />
            It was processed before the normalization pipeline was active.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex h-full flex-col bg-background">
        <PanelHeader onClose={onClose} onRefresh={fetchData} />
        <div className="flex flex-1 items-center justify-center">
          <p className="text-xs text-muted-foreground animate-pulse">Loading field mappings...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col bg-background">
        <PanelHeader onClose={onClose} onRefresh={fetchData} />
        <div className="flex flex-1 items-center justify-center p-6">
          <p className="text-sm text-red-600">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <PanelHeader onClose={onClose} onRefresh={fetchData} />

      {/* Scrollable content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Parsing Settings */}
        <ParsingSettingsSection
          vendorName={vendorName}
          allSettings={normSettings}
          systemDefaults={systemDefaults}
          detectedSettings={detectedSettings}
          formatOptions={formatOptions}
          parseFailures={parseFailures}
          onSettingCreated={fetchData}
        />

        {/* Filter bar */}
        <div className="sticky top-0 z-10 flex items-center gap-1.5 border-b border-border bg-background px-3 py-1.5">
          {(["all", "unmapped", "excluded"] as const).map((mode) => (
            <Button
              key={mode}
              variant={filter === mode ? "default" : "outline"}
              size="sm"
              className="h-6 px-2 text-[10px]"
              onClick={() => setFilter(mode)}
            >
              {mode.charAt(0).toUpperCase() + mode.slice(1)}
              {mode === "unmapped" && unmappedCount > 0 && (
                <span className="ml-1 text-amber-200">{unmappedCount}</span>
              )}
            </Button>
          ))}
          <Input
            className="ml-auto h-6 w-28 text-[10px] px-2"
            placeholder="Search fields..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Field sections */}
        {grouped.map(({ sectionType, entries }) => (
          <FieldSection key={sectionType} sectionType={sectionType} entries={entries}>
            {(entry: FieldEntry) => (
              <FieldRow
                key={`${entry.sectionType}-${entry.rawLabel}`}
                entry={entry}
                orgFields={orgFields}
                vendorName={vendorName}
                onMappingCreated={fetchData}
              />
            )}
          </FieldSection>
        ))}

        {filteredEntries.length === 0 && (
          <div className="py-8 text-center text-xs text-muted-foreground">
            {search ? "No fields match your search." : "No fields to display."}
          </div>
        )}
      </div>
    </div>
  );
}

function PanelHeader({
  onClose,
  onRefresh,
}: {
  onClose: () => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex items-center justify-between border-b border-border px-3 py-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide">Field Mapping</h3>
      <div className="flex gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
          title="Refresh"
          onClick={onRefresh}
        >
          <RefreshCw className="size-3" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
          title="Close"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
