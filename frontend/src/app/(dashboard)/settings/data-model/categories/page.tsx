"use client";

import { useEffect, useState, useCallback } from "react";
import { GlassCard, GlassCardContent, GlassCardHeader } from "@/components/ui/glass-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Plus } from "lucide-react";

type Category = {
  id: string;
  org_id: string;
  code: string;
  display_name: string;
  source_system_category_id?: string | null;
  description?: string | null;
  default_account?: number | null;
  default_sub_account?: number | null;
  sort_order: number;
  is_active: boolean;
};

type SystemCategory = {
  id: string;
  code: string;
  display_name: string;
  description?: string | null;
  default_account?: number | null;
  default_sub_account?: number | null;
  is_active: boolean;
};

export default function CategoriesPage() {
  const [orgCategories, setOrgCategories] = useState<Category[]>([]);
  const [systemCategories, setSystemCategories] = useState<SystemCategory[]>([]);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const [orgRes, sysRes] = await Promise.all([
        fetch("/api/settings/data-model/categories"),
        fetch("/api/settings/data-model/categories/system"),
      ]);
      if (orgRes.ok) setOrgCategories(await orgRes.json());
      if (sysRes.ok) setSystemCategories(await sysRes.json());
      if (!orgRes.ok && !sysRes.ok) {
        setError("Failed to load categories. Please try again.");
      }
    } catch {
      setError("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) {
    return <div className="text-sm text-[var(--text-secondary)]">Loading categories...</div>;
  }

  if (error) {
    return <div className="text-sm text-red-600">{error}</div>;
  }

  const orgCodes = new Set(orgCategories.map((c) => c.code));
  const inheritedCategories = systemCategories.filter((sc) => !orgCodes.has(sc.code));

  return (
    <div className="space-y-6">
      <GlassCard>
        <GlassCardHeader>
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium">Categories</h3>
            <Button variant="outline" size="sm">
              <Plus className="size-4 mr-1" /> Add Category
            </Button>
          </div>
        </GlassCardHeader>
        <GlassCardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Display Name</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Sub-Account</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {inheritedCategories.map((c) => (
                <TableRow key={c.id} className="text-[var(--text-secondary)]">
                  <TableCell className="font-mono text-xs">{c.code}</TableCell>
                  <TableCell>{c.display_name}</TableCell>
                  <TableCell className="text-xs max-w-[200px] truncate">
                    {c.description || "-"}
                  </TableCell>
                  <TableCell>{c.default_account ?? "-"}</TableCell>
                  <TableCell>{c.default_sub_account ?? "-"}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">System</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">Inherited</Badge>
                  </TableCell>
                </TableRow>
              ))}
              {orgCategories.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono text-xs">{c.code}</TableCell>
                  <TableCell>{c.display_name}</TableCell>
                  <TableCell className="text-xs max-w-[200px] truncate">
                    {c.description || "-"}
                  </TableCell>
                  <TableCell>{c.default_account ?? "-"}</TableCell>
                  <TableCell>{c.default_sub_account ?? "-"}</TableCell>
                  <TableCell>
                    <Badge variant={c.source_system_category_id ? "secondary" : "default"}>
                      {c.source_system_category_id ? "Customized" : "Custom"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={c.is_active ? "outline" : "destructive"}>
                      {c.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </GlassCardContent>
      </GlassCard>
    </div>
  );
}
