/**
 * 5-tier settings resolution: App defaults -> System -> Org -> Vendor -> Per-mapping.
 */

import { NORMALIZATION_DEFAULTS, type EffectiveSettings } from "./types.js";

const SETTING_KEYS = [
  "currency_code",
  "date_input_format",
  "date_display_format",
  "decimal_separator",
  "thousands_separator",
] as const;

type SettingKey = (typeof SETTING_KEYS)[number];

export class SettingsResolver {
  static resolveBase(
    systemSettings?: Record<string, string> | null,
    orgSettings?: Record<string, string> | null,
    vendorSettings?: Record<string, string> | null,
  ): EffectiveSettings {
    const merged: Record<string, string> = {};
    for (const key of SETTING_KEYS) {
      merged[key] = NORMALIZATION_DEFAULTS[key as SettingKey];
    }

    for (const tier of [systemSettings, orgSettings, vendorSettings]) {
      if (!tier) continue;
      for (const key of SETTING_KEYS) {
        const val = tier[key];
        if (val != null && val !== "") {
          merged[key] = val;
        }
      }
    }

    return merged as unknown as EffectiveSettings;
  }

  static resolveForMapping(
    base: EffectiveSettings,
    castOptions?: Record<string, string> | null,
  ): EffectiveSettings {
    if (!castOptions) return base;

    const overrides: Record<string, string> = {};
    for (const key of SETTING_KEYS) {
      const current = (base as unknown as Record<string, string>)[key]!;
      const val = castOptions[key];
      overrides[key] = val != null && val !== "" ? val : current;
    }

    return overrides as unknown as EffectiveSettings;
  }
}
