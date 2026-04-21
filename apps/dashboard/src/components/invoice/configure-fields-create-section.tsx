"use client";

/**
 * Phase 7 — inline "+ Create new section" flow.
 *
 * Unlike field creation (which stages locally until Phase 9's atomic Approve
 * fires), sections hit POST /api/org/sections immediately. Rationale: a
 * section is a thin container that must exist before a field can reference
 * it, and the POST is cheap + idempotent (409 on duplicate key returns the
 * existing row). Keeps the field-edit flow simple (fields always reference
 * a real org_sections.key, never a pending tempId).
 *
 * On 201: invalidates the field-mapping cache so the sheet re-fetches the
 * updated section list.
 */

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { slugifyLabel } from "./configure-fields-utils";

interface CreateSectionInlineProps {
  existingKeys: ReadonlySet<string>;
  /** Fires after the new row lands in the DB — lets the sheet auto-focus it. */
  onCreated?: (row: { id: string; key: string; display_name: string }) => void;
  invoiceId: string | null;
}

interface CreateSectionResponse {
  id: string;
  key: string;
  display_name: string;
  is_system?: boolean;
  is_active?: boolean;
}

interface CreateSectionConflict {
  error: "section_key_conflict";
  existing_id: string;
  existing_display_name: string;
  key: string;
}

export function CreateSectionInline({
  existingKeys,
  onCreated,
  invoiceId,
}: CreateSectionInlineProps) {
  const [expanded, setExpanded] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async (input: { key: string; display_name: string }) => {
      const res = await fetch("/api/settings/data-model/sections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (res.status === 409) {
        const body = (await res.json()) as CreateSectionConflict;
        return {
          id: body.existing_id,
          key: body.key,
          display_name: body.existing_display_name,
          is_system: false,
          is_active: true,
        } satisfies CreateSectionResponse;
      }
      if (!res.ok) {
        const msg = (await res.text().catch(() => "")) || "Failed to create section";
        throw new Error(msg);
      }
      return (await res.json()) as CreateSectionResponse;
    },
    onSuccess: (row) => {
      toast.success(`Section "${row.display_name}" ready`);
      void queryClient.invalidateQueries({
        queryKey: ["field-mapping", invoiceId],
      });
      onCreated?.({ id: row.id, key: row.key, display_name: row.display_name });
      setExpanded(false);
      setDisplayName("");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to create section");
    },
  });

  if (!expanded) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="mt-2 w-full justify-start text-xs text-muted-foreground"
        onClick={() => setExpanded(true)}
      >
        <Plus className="size-3" />
        Create new section
      </Button>
    );
  }

  const slug = slugifyLabel(displayName, existingKeys);
  const canSubmit = displayName.trim().length > 0 && !mutation.isPending;

  return (
    <div className="mt-2 rounded border border-dashed border-border px-3 py-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label className="text-xs" htmlFor="cf-section-name">Display name</Label>
          <Input
            id="cf-section-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Delivery"
            className="h-8"
            autoFocus
          />
        </div>
        <div>
          <Label className="text-xs">Key</Label>
          <Input
            value={slug}
            readOnly
            className="h-8 font-mono text-xs bg-muted/30"
          />
        </div>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setExpanded(false);
            setDisplayName("");
          }}
          disabled={mutation.isPending}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={!canSubmit}
          onClick={() =>
            mutation.mutate({ key: slug, display_name: displayName.trim() })
          }
        >
          {mutation.isPending ? (
            <Loader2 className="mr-1 size-3 animate-spin" />
          ) : null}
          Create section
        </Button>
      </div>
    </div>
  );
}
