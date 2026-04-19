"use client";

import { useEffect, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Plus, Eye, EyeOff, FileOutput } from "lucide-react";
import { toast } from "sonner";

type Field = {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  source_system_field_id?: string | null;
  is_required: boolean;
  show_in_review: boolean;
  show_in_export: boolean;
  sort_order: number;
  is_active: boolean;
};

type SystemField = {
  id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  is_active: boolean;
};

export default function FieldsPage() {
  const [orgFields, setOrgFields] = useState<Field[]>([]);
  const [systemFields, setSystemFields] = useState<SystemField[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [addSection, setAddSection] = useState("header");
  const [addFieldKey, setAddFieldKey] = useState("");
  const [addDisplayName, setAddDisplayName] = useState("");
  const [addValueType, setAddValueType] = useState("string");
  const [addPending, setAddPending] = useState(false);

  const fetchFields = useCallback(async () => {
    try {
      setError(null);
      const [orgRes, sysRes] = await Promise.all([
        fetch("/api/settings/data-model/fields"),
        fetch("/api/settings/data-model/fields/system"),
      ]);
      if (orgRes.ok) setOrgFields(await orgRes.json());
      if (sysRes.ok) setSystemFields(await sysRes.json());
      if (!orgRes.ok && !sysRes.ok) {
        setError("Failed to load fields. Please try again.");
      }
    } catch {
      setError("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFields();
  }, [fetchFields]);

  const handleAddField = useCallback(async () => {
    if (!addFieldKey.trim() || !addDisplayName.trim()) {
      toast.error("Field key and display name are required");
      return;
    }
    setAddPending(true);
    try {
      const res = await fetch("/api/settings/data-model/fields", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          field_key: addFieldKey.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"),
          display_name: addDisplayName.trim(),
          section_type: addSection,
          value_type_code: addValueType,
        }),
      });
      if (res.ok) {
        toast.success("Field added");
        setAddDialogOpen(false);
        setAddFieldKey("");
        setAddDisplayName("");
        void fetchFields();
      } else {
        const data = await res.json().catch(() => null);
        toast.error(data?.error?.message ?? "Failed to add field");
      }
    } catch {
      toast.error("Failed to add field");
    } finally {
      setAddPending(false);
    }
  }, [addFieldKey, addDisplayName, addSection, addValueType, fetchFields]);

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-10 rounded-md bg-muted/50 animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return <div className="text-sm text-red-600">{error}</div>;
  }

  // Fields that have been customized at org level
  const orgFieldKeys = new Set(orgFields.map((f) => f.field_key));
  // System fields not yet customized by this org
  const inheritedFields = systemFields.filter(
    (sf) => !orgFieldKeys.has(sf.field_key) || orgFields.some((of) => of.source_system_field_id === sf.id)
  );

  const groupedOrgFields = groupBySection(orgFields);
  const sections = ["header", "line_item", "summary"];

  return (
    <div className="space-y-6">
      {sections.map((section) => {
        const sectionOrgFields = groupedOrgFields[section] || [];
        const sectionSysFields = inheritedFields.filter((f) => f.section_type === section);

        if (sectionOrgFields.length === 0 && sectionSysFields.length === 0) return null;

        return (
          <div key={section}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold capitalize text-foreground">{section.replace("_", " ")} Fields</h3>
              <Button variant="outline" size="xs" onClick={() => { setAddSection(section); setAddDialogOpen(true); }}>
                <Plus className="size-3 mr-1" /> Add
              </Button>
            </div>
            <div className="rounded-lg border border-border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Field Key</TableHead>
                    <TableHead>Display Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-center">Review</TableHead>
                    <TableHead className="text-center">Export</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sectionSysFields
                    .filter((sf) => !orgFieldKeys.has(sf.field_key))
                    .map((f) => (
                      <TableRow key={f.id} className="text-[var(--text-secondary)]">
                        <TableCell className="font-mono text-xs">{f.field_key}</TableCell>
                        <TableCell>{f.display_name}</TableCell>
                        <TableCell className="text-xs">{f.value_type_id}</TableCell>
                        <TableCell className="text-center">
                          <Eye className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                        </TableCell>
                        <TableCell className="text-center">
                          <FileOutput className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">System</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">Inherited</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  {sectionOrgFields.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell className="font-mono text-xs">{f.field_key}</TableCell>
                      <TableCell>{f.display_name}</TableCell>
                      <TableCell className="text-xs">{f.value_type_id}</TableCell>
                      <TableCell className="text-center">
                        {f.show_in_review ? (
                          <Eye className="size-4 mx-auto text-green-600" />
                        ) : (
                          <EyeOff className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        {f.show_in_export ? (
                          <FileOutput className="size-4 mx-auto text-green-600" />
                        ) : (
                          <FileOutput className="size-4 mx-auto text-[var(--text-secondary)]/50" />
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={f.source_system_field_id ? "secondary" : "default"}>
                          {f.source_system_field_id ? "Customized" : "Custom"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={f.is_active ? "outline" : "destructive"}>
                          {f.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        );
      })}

      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Add {addSection.replace("_", " ")} field</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div>
              <Label>Display Name</Label>
              <Input
                value={addDisplayName}
                onChange={(e) => {
                  setAddDisplayName(e.target.value);
                  if (!addFieldKey || addFieldKey === addDisplayName.toLowerCase().replace(/[^a-z0-9]+/g, "_")) {
                    setAddFieldKey(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
                  }
                }}
                placeholder="e.g. GL Code"
                className="mt-1"
              />
            </div>
            <div>
              <Label>Field Key</Label>
              <Input
                value={addFieldKey}
                onChange={(e) => setAddFieldKey(e.target.value)}
                placeholder="e.g. gl_code"
                className="mt-1 font-mono text-xs"
              />
            </div>
            <div>
              <Label>Type</Label>
              <Select value={addValueType} onValueChange={setAddValueType}>
                <SelectTrigger className="mt-1 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="string">Text</SelectItem>
                  <SelectItem value="number">Number</SelectItem>
                  <SelectItem value="currency_amount">Currency</SelectItem>
                  <SelectItem value="date">Date</SelectItem>
                  <SelectItem value="boolean">Boolean</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button onClick={handleAddField} disabled={addPending} className="w-full mt-1">
              {addPending ? "Adding..." : "Add Field"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function groupBySection<T extends { section_type: string }>(items: T[]): Record<string, T[]> {
  return items.reduce(
    (acc, item) => {
      const key = item.section_type;
      if (!acc[key]) acc[key] = [];
      acc[key].push(item);
      return acc;
    },
    {} as Record<string, T[]>
  );
}
