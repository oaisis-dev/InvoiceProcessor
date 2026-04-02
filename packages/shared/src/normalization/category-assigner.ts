/**
 * CategoryAssigner -- assign categories to line items via priority-ordered rules.
 * Supports runtime fallback: checks org rules first, then system rules.
 */

import { normalizeText, vendorMatches } from "./_utils.js";
import type { CategoryResult } from "./types.js";

interface RuleLike {
  id: string;
  category_id: string;
  match_mode: string;
  match_source: string;
  match_value: string;
  vendor_name_pattern: string | null;
  priority: number;
  is_active: boolean;
}

interface CategoryLike {
  id: string;
  code: string;
  default_account?: number | null;
  default_sub_account?: number | null;
}

export class CategoryAssigner {
  private readonly orgRules: RuleLike[];
  private readonly systemRules: RuleLike[];
  private readonly categoryMap: Map<string, CategoryLike>;

  constructor(
    orgRules: RuleLike[],
    orgCategories: CategoryLike[],
    systemRules?: RuleLike[] | null,
    systemCategories?: CategoryLike[] | null,
  ) {
    this.orgRules = [...orgRules].sort((a, b) => b.priority - a.priority);
    this.systemRules = [...(systemRules ?? [])].sort(
      (a, b) => b.priority - a.priority,
    );

    this.categoryMap = new Map();
    for (const c of systemCategories ?? []) {
      this.categoryMap.set(c.id, c);
    }
    for (const c of orgCategories) {
      this.categoryMap.set(c.id, c);
    }
  }

  assign(
    lineItemNormalized: Record<string, unknown>,
    vendorName?: string | null,
  ): CategoryResult {
    const orgResult = this.matchIn(
      this.orgRules,
      lineItemNormalized,
      vendorName ?? null,
      "org",
    );
    if (orgResult) return orgResult;

    const sysResult = this.matchIn(
      this.systemRules,
      lineItemNormalized,
      vendorName ?? null,
      "system_fallback",
    );
    if (sysResult) return sysResult;

    return { status: "unresolved", source: "", cast_options: {} } as unknown as CategoryResult;
  }

  private matchIn(
    rules: RuleLike[],
    lineItemNormalized: Record<string, unknown>,
    vendorName: string | null,
    source: string,
  ): CategoryResult | null {
    const description = String(lineItemNormalized.description ?? "");
    const itemCode = String(lineItemNormalized.item_code ?? "");

    for (const rule of rules) {
      if (!rule.is_active) continue;

      if (rule.vendor_name_pattern) {
        if (!vendorName) continue;
        if (!vendorMatches(vendorName, rule.vendor_name_pattern)) continue;
      }

      let target: string;
      if (rule.match_source === "item_code") {
        target = itemCode;
      } else if (
        rule.match_source === "description" ||
        rule.match_source === "section"
      ) {
        target = description;
      } else {
        continue;
      }

      if (this.matchesValue(target, rule.match_value, rule.match_mode)) {
        const cat = this.categoryMap.get(rule.category_id);
        return {
          status: "matched",
          category_id: rule.category_id,
          category_code: cat?.code ?? null,
          rule_id: rule.id,
          source,
          default_account: cat?.default_account ?? null,
          default_sub_account: cat?.default_sub_account ?? null,
        };
      }
    }
    return null;
  }

  lookupAccountByCode(categoryCode: string): CategoryResult {
    for (const cat of this.categoryMap.values()) {
      if (cat.code && cat.code.toLowerCase() === categoryCode.toLowerCase()) {
        return {
          status: "matched",
          category_id: cat.id,
          category_code: cat.code,
          source: "category_lookup",
          default_account: cat.default_account ?? null,
          default_sub_account: cat.default_sub_account ?? null,
        };
      }
    }
    return { status: "unresolved", source: "" } as CategoryResult;
  }

  private matchesValue(
    target: string,
    matchValue: string,
    matchMode: string,
  ): boolean {
    if (!target) return false;
    if (matchMode === "exact") {
      return target.toLowerCase() === matchValue.toLowerCase();
    } else if (matchMode === "contains") {
      return target.toLowerCase().includes(matchValue.toLowerCase());
    } else if (matchMode === "regex") {
      try {
        return new RegExp(matchValue, "i").test(target);
      } catch {
        return false;
      }
    } else if (matchMode === "normalized_exact") {
      return normalizeText(target) === normalizeText(matchValue);
    }
    return false;
  }
}
