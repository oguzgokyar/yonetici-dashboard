export function mergeImportedBrand<T extends Record<string, string>>(
  current: T,
  incoming: Record<string, unknown>,
  overwriteExisting: boolean
): { nextBrand: T; filledCount: number; updatedCount: number } {
  let filledCount = 0;
  let updatedCount = 0;
  const nextBrand = { ...current };

  for (const [key, value] of Object.entries(incoming)) {
    if (!(key in nextBrand) || typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    const existing = (nextBrand[key] || "").trim();
    if (!existing) {
      (nextBrand as Record<string, string>)[key] = trimmed;
      filledCount++;
    } else if (overwriteExisting && existing !== trimmed) {
      (nextBrand as Record<string, string>)[key] = trimmed;
      updatedCount++;
    }
  }

  return { nextBrand, filledCount, updatedCount };
}
