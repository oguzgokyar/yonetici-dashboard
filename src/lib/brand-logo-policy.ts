import type { VisualCategory } from "@/lib/brand-visuals";
import { isDarkHex } from "@/lib/brand-logo-surface";

export type LogoPolicy = "keep" | "interpret" | "regenerate";
export type LogoPolicyReferenceMode = "keep" | "evolve" | "none";
export type PaletteKey = "groundColor" | "primaryColor" | "secondaryColor" | "accentColor";

export const LOGO_POLICIES: LogoPolicy[] = ["keep", "interpret", "regenerate"];
export const DEFAULT_LOGO_POLICY: LogoPolicy = "keep";
const PALETTE_KEYS: PaletteKey[] = ["groundColor", "primaryColor", "secondaryColor", "accentColor"];

export const LOGO_POLICY_OPTIONS: { id: LogoPolicy; label: string; description: string }[] = [
  {
    id: "keep",
    label: "Eski logoyu kullan",
    description: "Resmî logo birebir korunur; görseller ve logo varyasyonları bu logoya bağlı üretilir.",
  },
  {
    id: "interpret",
    label: "Logoyu yorumla",
    description: "Logonun temel biçimi ve harfleri korunur; modernleştirilmiş varyasyonlar üretilir.",
  },
  {
    id: "regenerate",
    label: "Yeniden logo üret",
    description: "Logo üretiminde eski logo verilmez; sıfırdan yeni logo konseptleri üretilir.",
  },
];

export function normalizeLogoPolicy(value: unknown): LogoPolicy {
  return typeof value === "string" && (LOGO_POLICIES as string[]).includes(value)
    ? (value as LogoPolicy)
    : DEFAULT_LOGO_POLICY;
}

export function referenceModeFromLogoPolicy(policy: unknown): LogoPolicyReferenceMode {
  const normalized = normalizeLogoPolicy(policy);
  if (normalized === "keep") return "keep";
  if (normalized === "interpret") return "evolve";
  return "none";
}

export function logoPolicyFromReferenceMode(mode: unknown): LogoPolicy {
  if (mode === "keep") return "keep";
  if (mode === "evolve") return "interpret";
  return "regenerate";
}

/** Logo kategorisinde yalnızca "Yeniden logo üret" modu eski logoyu dışarıda bırakır (Decoupling Rule). */
export function shouldAttachOfficialLogo(policy: LogoPolicy, category: VisualCategory): boolean {
  if (category !== "logos") return true;
  return policy !== "regenerate";
}

export function logoPromptLines(policy: LogoPolicy, category: VisualCategory, logoAttached: boolean): string[] {
  if (!logoAttached) return [];
  if (category !== "logos") {
    return [
      `[OFFICIAL LOGO LOCK]`,
      `The FIRST attached reference image is the brand's official logo. Place it in the composition exactly as provided.`,
      `Do NOT redraw, redesign, restyle, simplify, recolor, re-letter or translate the logo. Keep its exact shapes, letterforms, spelling, proportions and colors.`,
      `Any "brand emblem", "brand mark" or "identity motif" mentioned in this brief refers to this exact attached logo — never invent a new one.`,
      `Show the logo once, fully visible and uncropped, inside the safe zone, on a calm area with strong contrast. Do not add a second logo, monogram or emblem.`,
      `Build everything else (background, light, shapes, icons) around the logo using the brand palette.`,
    ];
  }
  if (policy === "keep") {
    return [
      `[OFFICIAL LOGO LOCK — LOGO VARIANT]`,
      `The FIRST attached reference image is the brand's official logo. Reproduce the SAME logo: identical symbol, letterforms, spelling and proportions.`,
      `Only change what this format requires: arrangement of symbol and wordmark and padding. Keep the logo's original colors and polarity (a light-on-dark logo stays light-on-dark, a dark-on-light logo stays dark-on-light) unless the surface contract below explicitly asks for the opposite surface.`,
      `If this layout needs a wordmark that the logo does not contain, set the brand name in typography that matches the logo's own lettering.`,
      `Do NOT create a new symbol, do NOT reinterpret the shapes, do NOT add decorative elements to the mark.`,
    ];
  }
  if (policy === "interpret") {
    return [
      `[LOGO INTERPRETATION]`,
      `The FIRST attached reference image is the brand's current logo. Create a refined, modernized interpretation of it.`,
      `Keep its core symbol idea, recognisable silhouette, brand name spelling and color identity; you may clean up geometry, line weight and typography.`,
      `The result must still be instantly recognisable as the same brand.`,
    ];
  }
  return [];
}

export function variationLine(seed: number, logoLocked: boolean): string {
  return logoLocked
    ? `Composition Variation #${seed}: vary background, lighting and layout only — never the logo.`
    : `Creative Concept Variation #${seed}: Fresh original composition with dynamic visual interest.`;
}

function hexOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : undefined;
}

/**
 * keep/interpret modlarında mevcut paleti kilitler.
 * Konsept hiç oluşturulmadıysa (updatedAt boş) varsayılan konsept renkleri yerine marka renkleri kilitlenir.
 * Logo zemini (koyu/açık) verilirse, zemin rengi bu tonla çelişiyorsa zemin kilitlenmez.
 */
export function lockedPaletteOverrides(
  policy: LogoPolicy,
  current: Partial<Record<PaletteKey | "updatedAt", unknown>> | null | undefined,
  brand: Partial<Record<string, unknown>> | null | undefined,
  surface?: "dark" | "light",
): Partial<Record<PaletteKey, string>> {
  if (policy === "regenerate") return {};
  const conceptSet = Boolean(current?.updatedAt);
  const out: Partial<Record<PaletteKey, string>> = {};
  for (const key of PALETTE_KEYS) {
    const value = (conceptSet ? hexOrUndefined(current?.[key]) : undefined) ?? hexOrUndefined(brand?.[key]);
    if (value) out[key] = value;
  }
  if (surface && out.groundColor && isDarkHex(out.groundColor) !== (surface === "dark")) {
    delete out.groundColor;
  }
  return out;
}

export function lockedPaletteInstruction(locked: Partial<Record<PaletteKey, string>>): string {
  const labels: Record<PaletteKey, string> = {
    groundColor: "zemin",
    primaryColor: "ana",
    secondaryColor: "yapı/metin",
    accentColor: "vurgu",
  };
  const parts = PALETTE_KEYS.filter((key) => locked[key]).map((key) => `${labels[key]} ${locked[key]}`);
  if (!parts.length) return "";
  return `KİLİTLİ MARKA RENKLERİ (resmî logo/site renkleri): ${parts.join(", ")}. Bu HEX değerlerini değiştirme, JSON'a aynen yaz; yalnızca kilitli olmayan renkleri bunlarla uyumlu seç.`;
}
