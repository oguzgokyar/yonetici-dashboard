/**
 * Logo Zemini (koyu / açık) — saf mantık. Sunucu tarafı piksel analizi
 * `@/lib/server/logo-surface` içindedir; bu modül istemci ve testlerde de kullanılır.
 */

export type LogoSurface = "auto" | "dark" | "light";
export type EffectiveSurface = "dark" | "light";
export type LogoStudioSurface = "brand" | "dark" | "light" | "both";

export type LogoSurfaceSample = {
  surface: EffectiveSurface;
  backgroundHex?: string;
  foregroundHex?: string;
  edgeLuminance?: number;
  confident?: boolean;
  /** Ölçülen logonun kimliği (URL/asset id veya data: özeti). Logo değişince ölçüm yenilenir. */
  logoKey?: string;
};

export type SurfaceColors = {
  surface: EffectiveSurface;
  background: string;
  foreground?: string;
  /** Paletteki zemin rengi seçilen zemin tonuyla çelişiyor. */
  paletteMismatch?: boolean;
};

export const LOGO_SURFACES: LogoSurface[] = ["auto", "dark", "light"];
export const DEFAULT_LOGO_SURFACE: LogoSurface = "auto";
export const DEFAULT_LIGHT_GROUND = "#FDFBF7";
export const DEFAULT_DARK_GROUND = "#1C2126";
export const DEFAULT_LIGHT_FOREGROUND = "#F4F4F2";

/** Kenar parlaklığı eşikleri (0–255). */
export const DARK_EDGE_MAX = 110;
export const LIGHT_EDGE_MIN = 160;

export const LOGO_SURFACE_OPTIONS: { id: LogoSurface; label: string; description: string }[] = [
  { id: "auto", label: "Otomatik", description: "Resmî logodan ölçülür." },
  { id: "dark", label: "Koyu zemin", description: "Koyu zemin üzerinde açık renkli logo (negatif)." },
  { id: "light", label: "Açık zemin", description: "Açık zemin üzerinde koyu renkli logo (pozitif)." },
];

export const LOGO_STUDIO_SURFACE_OPTIONS: { id: LogoStudioSurface; label: string }[] = [
  { id: "brand", label: "Marka ayarı" },
  { id: "dark", label: "Koyu" },
  { id: "light", label: "Açık" },
  { id: "both", label: "İkisi de" },
];

export function normalizeLogoSurface(value: unknown): LogoSurface {
  return typeof value === "string" && (LOGO_SURFACES as string[]).includes(value)
    ? (value as LogoSurface)
    : DEFAULT_LOGO_SURFACE;
}

export function normalizeLogoStudioSurface(value: unknown): LogoStudioSurface {
  return value === "dark" || value === "light" || value === "both" || value === "brand" ? value : "brand";
}

function cleanHex(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : undefined;
}

export function normalizeLogoSurfaceSample(value: unknown): LogoSurfaceSample | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (v.surface !== "dark" && v.surface !== "light") return undefined;
  const out: LogoSurfaceSample = { surface: v.surface };
  const bg = cleanHex(v.backgroundHex);
  const fg = cleanHex(v.foregroundHex);
  if (bg) out.backgroundHex = bg;
  if (fg) out.foregroundHex = fg;
  if (typeof v.edgeLuminance === "number" && Number.isFinite(v.edgeLuminance)) out.edgeLuminance = v.edgeLuminance;
  if (typeof v.confident === "boolean") out.confident = v.confident;
  if (typeof v.logoKey === "string") out.logoKey = v.logoKey;
  return out;
}

export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function hexLuminance(hex: string): number {
  const v = cleanHex(hex);
  if (!v) return NaN;
  return luminance(parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16));
}

export function isDarkHex(hex: string | undefined): boolean {
  if (!hex) return false;
  const l = hexLuminance(hex);
  return Number.isFinite(l) && l < 128;
}

export function surfaceFromLuminance(edgeLuminance: number): { surface: EffectiveSurface; confident: boolean } {
  if (edgeLuminance < DARK_EDGE_MAX) return { surface: "dark", confident: true };
  if (edgeLuminance > LIGHT_EDGE_MIN) return { surface: "light", confident: true };
  return { surface: "light", confident: false };
}

export function resolveEffectiveSurface(setting: unknown, sample: LogoSurfaceSample | undefined | null): EffectiveSurface {
  const s = normalizeLogoSurface(setting);
  if (s === "dark" || s === "light") return s;
  return sample?.surface ?? "light";
}

/**
 * Görsellerde kullanılacak zemin/ön plan rengi. Tek kaynak: prompt'lar ve sharp dolgusu bunu kullanır.
 * Koyu zeminde palet zemini açıksa logonun kendi zemini (yoksa nötr koyu) kullanılır.
 */
export function resolveSurfaceColors(
  surface: EffectiveSurface,
  groundColor: string | undefined,
  sample: LogoSurfaceSample | undefined | null,
): SurfaceColors {
  const ground = cleanHex(groundColor);
  const sampleMatches = sample && sample.surface === surface;
  if (surface === "dark") {
    if (ground && isDarkHex(ground)) {
      return { surface, background: ground, foreground: (sampleMatches && sample.foregroundHex) || DEFAULT_LIGHT_FOREGROUND, paletteMismatch: false };
    }
    const bg = sampleMatches && sample.backgroundHex && isDarkHex(sample.backgroundHex) ? sample.backgroundHex : DEFAULT_DARK_GROUND;
    return { surface, background: bg, foreground: (sampleMatches && sample.foregroundHex) || DEFAULT_LIGHT_FOREGROUND, paletteMismatch: Boolean(ground) };
  }
  if (ground && !isDarkHex(ground)) {
    return { surface, background: ground, foreground: sampleMatches ? sample.foregroundHex : undefined, paletteMismatch: false };
  }
  const bg = sampleMatches && sample.backgroundHex && !isDarkHex(sample.backgroundHex) ? sample.backgroundHex : DEFAULT_LIGHT_GROUND;
  return { surface, background: bg, foreground: sampleMatches ? sample.foregroundHex : undefined, paletteMismatch: Boolean(ground) };
}

export function surfacePromptLines(colors: SurfaceColors): string[] {
  if (colors.surface === "dark") {
    return [
      `[SURFACE CONTRACT — DARK]`,
      `The whole canvas sits on a DARK surface in hex ${colors.background}. This is a negative (light-on-dark) brand identity.`,
      `Render the logo, wordmark and all typography in light tones${colors.foreground ? ` (${colors.foreground})` : ""}; keep accent colors as they appear in the logo.`,
      `Never render a dark-on-light version, never place the logo on a white, cream or pale panel, never invert the logo to dark ink.`,
    ];
  }
  return [
    `[SURFACE CONTRACT — LIGHT]`,
    `The whole canvas sits on a LIGHT surface in hex ${colors.background}. This is a positive (dark-on-light) brand identity.`,
    `Render the logo, wordmark and typography in dark tones${colors.foreground ? ` (${colors.foreground})` : ""} with strong contrast; do not place the logo on a dark panel.`,
  ];
}

export function lightingLine(surface: EffectiveSurface): string {
  return surface === "dark"
    ? `Lighting Specification: Low-key studio lighting on a dark matte surface, subtle rim light separating light-toned elements, deep controlled shadows, no bright backdrop.`
    : `Lighting Specification: Softbox diffused studio lighting, gentle rim light defining edges, matte tactile texture, professional lighting.`;
}

export function surfaceMatches(surface: EffectiveSurface, edgeLuminance: number): boolean {
  return surface === "dark" ? edgeLuminance < DARK_EDGE_MAX + 20 : edgeLuminance > LIGHT_EDGE_MIN - 20;
}

export function studioSurfaces(choice: LogoStudioSurface, brandSurface: EffectiveSurface): EffectiveSurface[] {
  if (choice === "both") return [brandSurface, brandSurface === "dark" ? "light" : "dark"];
  if (choice === "dark" || choice === "light") return [choice];
  return [brandSurface];
}

export function surfaceLabel(surface: EffectiveSurface): string {
  return surface === "dark" ? "Koyu zemin" : "Açık zemin";
}

/** Marka Stili (konsept) üretimine eklenen zemin talimatı (Türkçe). */
export function conceptSurfaceInstruction(surface: EffectiveSurface, sample: LogoSurfaceSample | undefined | null): string {
  if (surface === "dark") {
    const bg = sample?.surface === "dark" && sample.backgroundHex ? sample.backgroundHex : DEFAULT_DARK_GROUND;
    return `LOGO ZEMİNİ: KOYU ZEMİN. Resmî logo koyu zemin üzerinde açık renkli (negatif). groundColor koyu olmalı (logonun zemini ${bg} veya ona yakın bir koyu ton); yapı ve metinler açık tonlu olmalı. Açık/krem zemin önerme.`;
  }
  return `LOGO ZEMİNİ: AÇIK ZEMİN. Resmî logo açık zemin üzerinde koyu renkli (pozitif). groundColor açık ve ferah olmalı; metinler koyu tonlu.`;
}

/**
 * Konsept kaydı/üretiminde zemin alanlarını korur: logoSurface yalnız açıkça gönderilirse değişir,
 * logoSurfaceSample sunucuya aittir ve istemciden gelen değerle ezilmez.
 */
export function preserveSurfaceFields<T extends Record<string, unknown>>(
  next: T,
  existing: { logoSurface?: unknown; logoSurfaceSample?: unknown } | null | undefined,
): T & { logoSurface?: unknown; logoSurfaceSample?: unknown } {
  const out: Record<string, unknown> = { ...next };
  if (next.logoSurface === undefined && existing?.logoSurface !== undefined) out.logoSurface = existing.logoSurface;
  if (existing?.logoSurfaceSample !== undefined) out.logoSurfaceSample = existing.logoSurfaceSample;
  else delete out.logoSurfaceSample;
  return out as T & { logoSurface?: unknown; logoSurfaceSample?: unknown };
}

/** 60-30-10 renk sözleşmesi; koyu zeminde yapı/tipografi rengi açık ön plana çekilir. */
export function colorContractLine(
  colors: SurfaceColors,
  palette: { primary: string; secondary: string; accent: string },
): string {
  if (colors.surface === "dark") {
    return `Color Contract: 60% Ground ${colors.background} (dark), 30% Structure & typography in light tone ${colors.foreground || DEFAULT_LIGHT_FOREGROUND}, 10% Primary Action ${palette.primary} (use only where it stays legible on dark), Accent Highlight ${palette.accent}.`;
  }
  return `Color Contract: 60% Ground ${colors.background}, 30% Structure ${palette.secondary}, 10% Primary Action ${palette.primary}, Accent Highlight ${palette.accent}.`;
}
