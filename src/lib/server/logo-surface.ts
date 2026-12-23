import "server-only";
import crypto from "node:crypto";
import sharp from "sharp";
import {
  luminance,
  surfaceFromLuminance,
  type EffectiveSurface,
  type LogoSurfaceSample,
} from "@/lib/brand-logo-surface";

const SIZE = 96;
const EDGE = 4;

function toHex(r: number, g: number, b: number): string {
  return "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

/** Görsel kenar şeridinin ortalama parlaklığı (0–255). Şeffaf pikseller beyaz kabul edilir. */
export async function edgeLuminance(bytes: Buffer): Promise<number> {
  const { data, info } = await sharp(bytes)
    .flatten({ background: "#FFFFFF" })
    .resize(SIZE, SIZE, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  let sum = 0;
  let n = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (x >= EDGE && x < SIZE - EDGE && y >= EDGE && y < SIZE - EDGE) continue;
      const i = (y * SIZE + x) * ch;
      sum += luminance(data[i], data[i + 1], data[i + 2]);
      n++;
    }
  }
  return n ? sum / n : 255;
}

/**
 * Resmî logonun zeminini ve ön plan rengini ölçer.
 * Şeffaf PNG/SVG: zemin yok → ön planın parlaklığına göre karar (açık ön plan = koyu zemin gerekir).
 */
export async function analyzeLogoSurface(bytes: Buffer, logoKey?: string): Promise<LogoSurfaceSample> {
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .resize(SIZE, SIZE, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;

  const edgeR: number[] = [];
  const edgeG: number[] = [];
  const edgeB: number[] = [];
  let edgeLum = 0;
  let edgeOpaque = 0;
  let edgeCount = 0;
  const pixels: { r: number; g: number; b: number; a: number }[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * ch;
      const px = { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
      pixels.push(px);
      const isEdge = x < EDGE || x >= SIZE - EDGE || y < EDGE || y >= SIZE - EDGE;
      if (!isEdge) continue;
      edgeCount++;
      if (px.a > 200) {
        edgeOpaque++;
        edgeR.push(px.r);
        edgeG.push(px.g);
        edgeB.push(px.b);
        edgeLum += luminance(px.r, px.g, px.b);
      }
    }
  }

  const transparentEdge = edgeOpaque < edgeCount * 0.5;
  if (transparentEdge) {
    // Zemin yok: opak piksellerin parlaklığına bak.
    const opaque = pixels.filter((p) => p.a > 200);
    const lums = opaque.map((p) => luminance(p.r, p.g, p.b));
    const fgLum = lums.length ? median(lums) : 0;
    const surface: EffectiveSurface = fgLum > 170 ? "dark" : "light";
    const fg = opaque.length
      ? toHex(median(opaque.map((p) => p.r)), median(opaque.map((p) => p.g)), median(opaque.map((p) => p.b)))
      : undefined;
    return {
      surface,
      foregroundHex: fg,
      edgeLuminance: Math.round(surface === "dark" ? 255 - fgLum : fgLum),
      confident: fgLum > 190 || fgLum < 110,
      logoKey,
    };
  }

  const bg = { r: median(edgeR), g: median(edgeG), b: median(edgeB) };
  const avgEdge = edgeLum / Math.max(1, edgeOpaque);
  const { surface, confident } = surfaceFromLuminance(avgEdge);
  const bgLum = luminance(bg.r, bg.g, bg.b);

  // Ön plan: zeminden parlaklıkça belirgin şekilde ayrılan piksellerin medyanı.
  const fgPixels = pixels.filter((p) => p.a > 200 && Math.abs(luminance(p.r, p.g, p.b) - bgLum) > 60);
  const fg = fgPixels.length >= 8
    ? toHex(median(fgPixels.map((p) => p.r)), median(fgPixels.map((p) => p.g)), median(fgPixels.map((p) => p.b)))
    : undefined;

  return {
    surface,
    backgroundHex: toHex(bg.r, bg.g, bg.b),
    foregroundHex: fg,
    edgeLuminance: Math.round(avgEdge),
    confident,
    logoKey,
  };
}

/** Logo değerinin (URL veya data: URI) kısa kimliği; ölçüm önbelleğini geçersiz kılmak için. */
export function logoKeyOf(logo: string): string {
  if (!logo.startsWith("data:")) return logo.slice(0, 200);
  return "sha1:" + crypto.createHash("sha1").update(logo).digest("hex").slice(0, 16);
}
