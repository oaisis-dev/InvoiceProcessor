"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateOrgSettings } from "@/lib/api/api-client";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "./settings-card";

const MAX_LENGTH = 64;

export function OrgNameCard({ initialName }: { initialName: string }) {
  const [name, setName] = useState(initialName);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      toast.error("Organization name must be at least 2 characters.");
      return;
    }
    startTransition(async () => {
      try {
        await updateOrgSettings({ name: trimmed });
        toast.success("Organization name updated.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to update name.",
        );
      }
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <SettingsCard>
        <SettingsCardHeader>
          <SettingsCardTitle>Organization name</SettingsCardTitle>
          <SettingsCardDescription>
            This is your organization&rsquo;s visible name across the platform.
            For example, the legal name of your company.
          </SettingsCardDescription>
        </SettingsCardHeader>

        <SettingsCardContent>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={MAX_LENGTH}
            autoComplete="organization"
            autoCapitalize="words"
            spellCheck="false"
            className="max-w-[300px]"
          />
        </SettingsCardContent>

        <SettingsCardFooter>
          <span>Please use {MAX_LENGTH} characters at maximum.</span>
          <Button
            type="submit"
            disabled={isPending || name.trim() === initialName.trim()}
            className="h-8 bg-[var(--primary)] text-white hover:bg-[var(--primary)]/90"
          >
            {isPending && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </SettingsCardFooter>
      </SettingsCard>
    </form>
  );
}
