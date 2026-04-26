"use client";

import { useState } from "react";
import { Search, Upload, X } from "lucide-react";
import { toast } from "@/lib/toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface ConnectDataModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface DataSource {
  id: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  available: boolean;
  badge?: string;
}

/* eslint-disable @next/next/no-img-element */
function Logo({ src, alt }: { src: string; alt: string }) {
  return (
    <img
      src={src}
      alt={alt}
      className="size-7 rounded object-contain"
      onError={(e) => {
        (e.target as HTMLImageElement).style.display = "none";
      }}
    />
  );
}

const DATA_SOURCES: DataSource[] = [
  {
    id: "upload",
    name: "Upload Excel File",
    description: "Upload an existing .xlsx file from your desktop to connect its data columns.",
    icon: <Upload className="size-6 text-emerald-600" />,
    available: true,
  },
  {
    id: "google-sheets",
    name: "Google Sheets",
    description: "Connect to your Google Sheets account to pull in tabular data.",
    icon: <Logo src="https://upload.wikimedia.org/wikipedia/commons/3/30/Google_Sheets_logo_%282014-2020%29.svg" alt="Google Sheets" />,
    available: false,
    badge: "Coming Soon",
  },
  {
    id: "quickbooks",
    name: "QuickBooks",
    description: "Connect to QuickBooks to sync your accounting data.",
    icon: <Logo src="/logos/quickbooks.png" alt="QuickBooks" />,
    available: false,
    badge: "Coming Soon",
  },
  {
    id: "adp",
    name: "ADP",
    description: "Connect to ADP to pull in payroll and workforce data.",
    icon: <Logo src="/logos/adp.png" alt="ADP" />,
    available: false,
    badge: "Coming Soon",
  },
  {
    id: "salesforce",
    name: "Salesforce",
    description: "Connect to your Salesforce account to pull in CRM data.",
    icon: <Logo src="https://upload.wikimedia.org/wikipedia/commons/f/f9/Salesforce.com_logo.svg" alt="Salesforce" />,
    available: false,
    badge: "Coming Soon",
  },
  {
    id: "onedrive",
    name: "OneDrive",
    description: "Connect to your Microsoft account to access OneDrive files.",
    icon: <Logo src="/logos/onedrive.png" alt="OneDrive" />,
    available: false,
    badge: "Coming Soon",
  },
];

export function ConnectDataModal({
  open,
  onOpenChange,
}: ConnectDataModalProps) {
  const [search, setSearch] = useState("");

  const filtered = search.trim()
    ? DATA_SOURCES.filter(
        (ds) =>
          ds.name.toLowerCase().includes(search.toLowerCase()) ||
          ds.description.toLowerCase().includes(search.toLowerCase()),
      )
    : DATA_SOURCES;

  const handleSelect = (source: DataSource) => {
    if (!source.available) {
      toast.info(`${source.name} integration coming soon`);
      return;
    }

    if (source.id === "upload") {
      // Trigger file upload
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".xlsx,.xls,.csv";
      input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;

        const formData = new FormData();
        formData.append("file", file);

        try {
          const res = await fetch("/api/settings/import-template", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (res.ok) {
            toast.success(
              `Connected: ${data.total} columns imported (${data.matched} auto-matched)`,
            );
            onOpenChange(false);
          } else {
            toast.error(data.error ?? "Failed to import");
          }
        } catch {
          toast.error("Upload failed");
        }
      };
      input.click();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-lg font-semibold">
            Add Data
          </DialogTitle>
        </DialogHeader>

        {/* Search */}
        <div className="px-6 pb-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search data sources..."
              className="pl-10 h-10"
            />
          </div>
        </div>

        {/* Data source grid */}
        <div className="px-6 pb-6 grid grid-cols-3 gap-3 max-h-[400px] overflow-y-auto">
          {filtered.map((source) => (
            <button
              key={source.id}
              onClick={() => handleSelect(source)}
              className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-all ${
                source.available
                  ? "border-border hover:border-foreground/30 hover:shadow-md bg-background"
                  : "border-border/50 bg-muted/30 opacity-70"
              }`}
            >
              <div className="flex w-full items-start justify-between">
                <div className="flex size-10 items-center justify-center rounded-lg bg-muted/50">
                  {source.icon}
                </div>
                {source.badge && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {source.badge}
                  </span>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {source.name}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                  {source.description}
                </p>
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
