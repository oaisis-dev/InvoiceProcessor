"use client";

import { useCallback, useState, useTransition } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Mail,
  Save,
  X,
  Loader2,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import {
  createVendorRule,
  updateVendorRule,
  deleteVendorRule,
} from "@/lib/api-client";
import type { VendorRule } from "@/types/database";

// ---------------------------------------------------------------------------
// Types for the rule form
// ---------------------------------------------------------------------------

type RuleFormData = {
  vendor_name: string;
  category: string;
  default_account: string;
  default_sub_account: string;
  approved_emails: string[];
  field_mappings: Array<{ key: string; value: string }>;
};

const EMPTY_FORM: RuleFormData = {
  vendor_name: "",
  category: "",
  default_account: "",
  default_sub_account: "",
  approved_emails: [],
  field_mappings: [],
};

function ruleToFormData(rule: VendorRule): RuleFormData {
  const catOverrides = rule.category_overrides as Record<string, unknown>;
  const fMappings = rule.field_mappings as Record<string, unknown>;

  return {
    vendor_name: rule.vendor_name,
    category:
      typeof catOverrides?.default_category === "string"
        ? catOverrides.default_category
        : "",
    default_account:
      typeof catOverrides?.default_account === "number"
        ? String(catOverrides.default_account)
        : "",
    default_sub_account:
      typeof catOverrides?.default_sub_account === "number"
        ? String(catOverrides.default_sub_account)
        : "",
    approved_emails: rule.approved_emails ?? [],
    field_mappings: Object.entries(fMappings ?? {}).map(([key, value]) => ({
      key,
      value: String(value),
    })),
  };
}

function formDataToPayload(form: RuleFormData) {
  const field_mappings: Record<string, string> = {};
  for (const mapping of form.field_mappings) {
    const k = mapping.key.trim();
    if (k) {
      field_mappings[k] = mapping.value;
    }
  }

  const category_overrides: Record<string, unknown> = {};
  if (form.category.trim()) {
    category_overrides.default_category = form.category.trim();
  }
  if (form.default_account.trim()) {
    category_overrides.default_account = Number(form.default_account);
  }
  if (form.default_sub_account.trim()) {
    category_overrides.default_sub_account = Number(form.default_sub_account);
  }

  return {
    vendor_name: form.vendor_name.trim(),
    is_active: true,
    field_mappings,
    category_overrides,
    approved_emails: form.approved_emails,
  };
}

// ---------------------------------------------------------------------------
// Email tag input component
// ---------------------------------------------------------------------------

function EmailTagInput({
  emails,
  onChange,
}: {
  emails: string[];
  onChange: (emails: string[]) => void;
}) {
  const [inputValue, setInputValue] = useState("");

  function addEmail() {
    const email = inputValue.trim().toLowerCase();
    if (!email) return;

    // Basic email validation
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Please enter a valid email address");
      return;
    }

    if (emails.includes(email)) {
      toast.error("This email is already added");
      return;
    }

    onChange([...emails, email]);
    setInputValue("");
  }

  function removeEmail(emailToRemove: string) {
    onChange(emails.filter((e) => e !== emailToRemove));
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      addEmail();
    }
    // Allow backspace to remove last email when input is empty
    if (e.key === "Backspace" && !inputValue && emails.length > 0) {
      removeEmail(emails[emails.length - 1]);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="vendor@example.com"
          type="email"
          className="h-9 flex-1 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addEmail}
          className="h-9 px-3 shrink-0"
        >
          <Mail className="size-4" />
          Add
        </Button>
      </div>
      {emails.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {emails.map((email) => (
            <Badge
              key={email}
              variant="secondary"
              className="gap-1 pl-2 pr-1 py-0.5 text-xs"
            >
              {email}
              <button
                type="button"
                onClick={() => removeEmail(email)}
                className="ml-0.5 rounded-full p-0.5 hover:bg-black/10 transition-colors"
                aria-label={`Remove ${email}`}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Field mapping editor (key-value pairs)
// ---------------------------------------------------------------------------

function FieldMappingsEditor({
  mappings,
  onChange,
}: {
  mappings: Array<{ key: string; value: string }>;
  onChange: (mappings: Array<{ key: string; value: string }>) => void;
}) {
  function addMapping() {
    onChange([...mappings, { key: "", value: "" }]);
  }

  function removeMapping(index: number) {
    onChange(mappings.filter((_, i) => i !== index));
  }

  function updateMapping(
    index: number,
    field: "key" | "value",
    val: string
  ) {
    onChange(
      mappings.map((m, i) => (i === index ? { ...m, [field]: val } : m))
    );
  }

  return (
    <div className="space-y-2">
      {mappings.map((mapping, index) => (
        <div key={index} className="flex gap-2 items-center">
          <Input
            value={mapping.key}
            onChange={(e) => updateMapping(index, "key", e.target.value)}
            placeholder="Field name"
            className="h-9 flex-1 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
          />
          <span className="text-xs text-[var(--text-secondary)] shrink-0">
            maps to
          </span>
          <Input
            value={mapping.value}
            onChange={(e) => updateMapping(index, "value", e.target.value)}
            placeholder="Override value"
            className="h-9 flex-1 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => removeMapping(index)}
            className="size-9 shrink-0 text-[var(--error)] hover:text-[var(--error)] hover:bg-[var(--error-10)]"
            aria-label="Remove mapping"
          >
            <X className="size-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={addMapping}
        className="h-8 text-xs"
      >
        <Plus className="size-3" />
        Add Field Mapping
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vendor rule form (slide-over panel)
// ---------------------------------------------------------------------------

function VendorRuleForm({
  form,
  onChange,
  onSave,
  onCancel,
  isSaving,
  isEditing,
}: {
  form: RuleFormData;
  onChange: (form: RuleFormData) => void;
  onSave: () => void;
  onCancel: () => void;
  isSaving: boolean;
  isEditing: boolean;
}) {
  function updateField<K extends keyof RuleFormData>(
    key: K,
    value: RuleFormData[K]
  ) {
    onChange({ ...form, [key]: value });
  }

  return (
    <GlassCard className="p-[25px] space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight">
          {isEditing ? "Edit Vendor Rule" : "Add Vendor Rule"}
        </h3>
        <Button
          variant="ghost"
          size="icon"
          onClick={onCancel}
          className="size-8"
          aria-label="Close form"
        >
          <X className="size-4" />
        </Button>
      </div>

      <Separator />

      <div className="space-y-4">
        {/* Vendor Name Pattern */}
        <div className="flex flex-col gap-1.5">
          <Label
            htmlFor="rule-vendor-name"
            className="text-sm font-medium text-[var(--text-primary)]"
          >
            Vendor Name Pattern <span className="text-[var(--error)]">*</span>
          </Label>
          <p className="text-xs text-[var(--text-secondary)]">
            Text pattern to match against vendor names on invoices
          </p>
          <Input
            id="rule-vendor-name"
            value={form.vendor_name}
            onChange={(e) => updateField("vendor_name", e.target.value)}
            placeholder="e.g., Sysco*, US Foods"
            className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
          />
        </div>

        {/* Category */}
        <div className="flex flex-col gap-1.5">
          <Label
            htmlFor="rule-category"
            className="text-sm font-medium text-[var(--text-primary)]"
          >
            Category <span className="text-[var(--error)]">*</span>
          </Label>
          <p className="text-xs text-[var(--text-secondary)]">
            Default category assignment for matched invoices
          </p>
          <Input
            id="rule-category"
            value={form.category}
            onChange={(e) => updateField("category", e.target.value)}
            placeholder="e.g., Food & Beverage"
            className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
          />
        </div>

        {/* Account numbers */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="rule-account"
              className="text-sm font-medium text-[var(--text-primary)]"
            >
              Default Account
            </Label>
            <Input
              id="rule-account"
              type="number"
              value={form.default_account}
              onChange={(e) => updateField("default_account", e.target.value)}
              placeholder="e.g., 5000"
              className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="rule-sub-account"
              className="text-sm font-medium text-[var(--text-primary)]"
            >
              Default Sub-Account
            </Label>
            <Input
              id="rule-sub-account"
              type="number"
              value={form.default_sub_account}
              onChange={(e) =>
                updateField("default_sub_account", e.target.value)
              }
              placeholder="e.g., 100"
              className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
            />
          </div>
        </div>

        {/* Approved Emails */}
        <div className="flex flex-col gap-1.5">
          <Label className="text-sm font-medium text-[var(--text-primary)]">
            Approved Emails
          </Label>
          <p className="text-xs text-[var(--text-secondary)]">
            Email addresses authorized to send invoices for this vendor. Press
            Enter to add.
          </p>
          <EmailTagInput
            emails={form.approved_emails}
            onChange={(emails) => updateField("approved_emails", emails)}
          />
        </div>

        {/* Field Mappings */}
        <div className="flex flex-col gap-1.5">
          <Label className="text-sm font-medium text-[var(--text-primary)]">
            Field Mappings
          </Label>
          <p className="text-xs text-[var(--text-secondary)]">
            Override field names for this vendor (e.g., map &quot;PO #&quot; to
            &quot;invoice_number&quot;)
          </p>
          <FieldMappingsEditor
            mappings={form.field_mappings}
            onChange={(mappings) => updateField("field_mappings", mappings)}
          />
        </div>
      </div>

      <Separator />

      {/* Actions */}
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          onClick={onCancel}
          disabled={isSaving}
          className="h-9 px-4"
        >
          Cancel
        </Button>
        <Button
          onClick={onSave}
          disabled={isSaving}
          className="h-9 px-4 bg-[var(--primary)] text-white hover:bg-[var(--primary)]/90"
        >
          {isSaving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {isSaving
            ? "Saving..."
            : isEditing
              ? "Update Rule"
              : "Create Rule"}
        </Button>
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Delete confirmation dialog
// ---------------------------------------------------------------------------

function DeleteConfirmation({
  vendorName,
  onConfirm,
  onCancel,
  isDeleting,
}: {
  vendorName: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDeleting: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onCancel}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
        role="button"
        tabIndex={0}
        aria-label="Close dialog"
      />
      <div className="relative bg-white rounded-2xl shadow-xl p-6 max-w-md w-full mx-4 space-y-4">
        <h3 className="text-lg font-semibold text-[var(--text-primary)]">
          Delete Vendor Rule
        </h3>
        <p className="text-sm text-[var(--text-secondary)]">
          Are you sure you want to delete the rule for{" "}
          <span className="font-medium text-[var(--text-primary)]">
            {vendorName}
          </span>
          ? This action cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={onCancel}
            disabled={isDeleting}
            className="h-9 px-4"
          >
            Cancel
          </Button>
          <Button
            onClick={onConfirm}
            disabled={isDeleting}
            className="h-9 px-4 bg-[var(--error)] text-white hover:bg-[var(--error)]/90"
          >
            {isDeleting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Trash2 className="size-4" />
            )}
            {isDeleting ? "Deleting..." : "Delete Rule"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helper: extract display values from a rule
// ---------------------------------------------------------------------------

function getCategoryDisplay(rule: VendorRule): string {
  const overrides = rule.category_overrides as Record<string, unknown>;
  return typeof overrides?.default_category === "string"
    ? overrides.default_category
    : "\u2014";
}

function getAccountDisplay(rule: VendorRule): string {
  const overrides = rule.category_overrides as Record<string, unknown>;
  if (typeof overrides?.default_account === "number") {
    const sub =
      typeof overrides?.default_sub_account === "number"
        ? `.${overrides.default_sub_account}`
        : "";
    return `${overrides.default_account}${sub}`;
  }
  return "\u2014";
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface VendorRulesClientProps {
  initialRules: VendorRule[];
}

export function VendorRulesClient({ initialRules }: VendorRulesClientProps) {
  const [rules, setRules] = useState<VendorRule[]>(initialRules);
  const [formState, setFormState] = useState<{
    open: boolean;
    editingId: string | null;
    data: RuleFormData;
  }>({ open: false, editingId: null, data: EMPTY_FORM });
  const [deleteState, setDeleteState] = useState<{
    open: boolean;
    rule: VendorRule | null;
  }>({ open: false, rule: null });

  const [isSaving, startSave] = useTransition();
  const [isDeleting, startDelete] = useTransition();

  // Open form for creating a new rule
  const openCreateForm = useCallback(() => {
    setFormState({ open: true, editingId: null, data: EMPTY_FORM });
  }, []);

  // Open form for editing an existing rule
  const openEditForm = useCallback((rule: VendorRule) => {
    setFormState({
      open: true,
      editingId: rule.id,
      data: ruleToFormData(rule),
    });
  }, []);

  // Close form
  const closeForm = useCallback(() => {
    setFormState({ open: false, editingId: null, data: EMPTY_FORM });
  }, []);

  // Save (create or update)
  const handleSave = useCallback(() => {
    const { data, editingId } = formState;

    if (!data.vendor_name.trim()) {
      toast.error("Vendor name pattern is required");
      return;
    }
    if (!data.category.trim()) {
      toast.error("Category is required");
      return;
    }

    const payload = formDataToPayload(data);

    startSave(async () => {
      try {
        if (editingId) {
          const updated = await updateVendorRule(editingId, payload);
          setRules((prev) =>
            prev.map((r) => (r.id === editingId ? updated : r))
          );
          toast.success("Vendor rule updated");
        } else {
          // org_id is set server-side by RLS/API, so pass a placeholder
          const created = await createVendorRule({
            ...payload,
            org_id: "",
          });
          setRules((prev) =>
            [...prev, created].sort((a, b) =>
              a.vendor_name.localeCompare(b.vendor_name)
            )
          );
          toast.success("Vendor rule created");
        }
        closeForm();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to save vendor rule";
        toast.error(message);
      }
    });
  }, [formState, closeForm]);

  // Delete
  const handleDelete = useCallback(() => {
    const rule = deleteState.rule;
    if (!rule) return;

    startDelete(async () => {
      try {
        await deleteVendorRule(rule.id);
        setRules((prev) => prev.filter((r) => r.id !== rule.id));
        setDeleteState({ open: false, rule: null });
        toast.success("Vendor rule deleted");
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to delete vendor rule";
        toast.error(message);
      }
    });
  }, [deleteState.rule]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--text-primary)] tracking-[0.07px]">
            Vendor Rules
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Configure automatic categorization and account mapping for vendors
          </p>
        </div>
        {!formState.open && (
          <Button
            onClick={openCreateForm}
            className="h-9 px-4 rounded-[var(--radius-sm)] bg-[var(--primary)] text-white font-medium text-sm cursor-pointer hover:bg-[var(--primary)]/90"
          >
            <Plus className="size-4" />
            Add Rule
          </Button>
        )}
      </div>

      {/* Form panel (shown when creating/editing) */}
      {formState.open && (
        <VendorRuleForm
          form={formState.data}
          onChange={(data) =>
            setFormState((prev) => ({ ...prev, data }))
          }
          onSave={handleSave}
          onCancel={closeForm}
          isSaving={isSaving}
          isEditing={!!formState.editingId}
        />
      )}

      {/* Rules table */}
      {rules.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-6 text-muted-foreground" />}
          title="No vendor rules yet"
          description="Add vendor rules to automatically categorize and assign accounts to invoices from specific vendors."
          action={{
            label: "Add First Rule",
            onClick: openCreateForm,
          }}
        />
      ) : (
        <GlassCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Vendor Pattern</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Approved Emails</TableHead>
                <TableHead className="text-right pr-6">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((rule) => (
                <TableRow key={rule.id}>
                  <TableCell className="pl-6 font-medium text-[var(--text-primary)]">
                    {rule.vendor_name}
                  </TableCell>
                  <TableCell className="text-[var(--text-secondary)]">
                    {getCategoryDisplay(rule)}
                  </TableCell>
                  <TableCell className="text-[var(--text-secondary)]">
                    {getAccountDisplay(rule)}
                  </TableCell>
                  <TableCell>
                    {rule.approved_emails.length > 0 ? (
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {rule.approved_emails.slice(0, 2).map((email) => (
                          <Badge
                            key={email}
                            variant="secondary"
                            className="text-xs"
                          >
                            {email}
                          </Badge>
                        ))}
                        {rule.approved_emails.length > 2 && (
                          <Badge variant="outline" className="text-xs">
                            +{rule.approved_emails.length - 2} more
                          </Badge>
                        )}
                      </div>
                    ) : (
                      <span className="text-[var(--text-secondary)]">
                        {"\u2014"}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right pr-6">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openEditForm(rule)}
                        className="size-8 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        aria-label={`Edit ${rule.vendor_name}`}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setDeleteState({ open: true, rule })
                        }
                        className="size-8 text-[var(--error)] hover:text-[var(--error)] hover:bg-[var(--error-10)]"
                        aria-label={`Delete ${rule.vendor_name}`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </GlassCard>
      )}

      {/* Delete confirmation dialog */}
      {deleteState.open && deleteState.rule && (
        <DeleteConfirmation
          vendorName={deleteState.rule.vendor_name}
          onConfirm={handleDelete}
          onCancel={() => setDeleteState({ open: false, rule: null })}
          isDeleting={isDeleting}
        />
      )}
    </div>
  );
}
