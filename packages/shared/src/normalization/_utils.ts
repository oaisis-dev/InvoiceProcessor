/**
 * Shared helpers for normalization modules (vendor matching, text normalization).
 */

export function vendorMatches(vendorName: string, pattern: string): boolean {
  const placeholder = "\x00";
  const patternSafe = pattern.replace(/%/g, placeholder);
  // Escape regex special chars, then replace placeholder with .*
  const escaped = patternSafe.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = "^" + escaped.replace(new RegExp(placeholder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), ".*") + "$";
  return new RegExp(regex, "i").test(vendorName);
}

export function normalizeText(s: string): string {
  // Lowercase, strip accents (NFD decompose + remove combining chars), collapse whitespace
  const decomposed = s.normalize("NFKD");
  // Remove combining diacritical marks (Unicode category Mn, range 0x0300-0x036F)
  const stripped = decomposed.replace(/[\u0300-\u036f]/g, "");
  return stripped.trim().toLowerCase().replace(/\s+/g, " ");
}
