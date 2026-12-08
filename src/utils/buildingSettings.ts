// Rename the old built-in building only; preserve custom buildings and zone assignments.
export function normalizeBuildingSettings(key: string, value: string | null): string | null {
  if (!value || !['pos_v2_zone_categories', 'pos_v2_zone_category_map'].includes(key)) return value
  const rename = (name: unknown) => typeof name === 'string' && /^(основная зона|основное здание)$/i.test(name.trim()) ? '1 здание' : name
  try {
    const parsed = JSON.parse(value)
    const normalized = key === 'pos_v2_zone_categories' && Array.isArray(parsed)
      ? [...new Set(parsed.map(rename))]
      : key === 'pos_v2_zone_category_map' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? Object.fromEntries(Object.entries(parsed).map(([zone, building]) => [zone, rename(building)]))
        : parsed
    return JSON.stringify(parsed) === JSON.stringify(normalized) ? value : JSON.stringify(normalized)
  } catch { return value }
}
