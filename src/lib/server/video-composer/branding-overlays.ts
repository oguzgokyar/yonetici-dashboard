import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { VideoBrandNameLayout, VideoLogoPosition } from "../../video-editing/types.ts";

function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      case '"':
        return "&quot;";
      default:
        return c;
    }
  });
}

function wrapText(str: string, maxChars: number): string[] {
  const words = str.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxChars) {
      if (current) lines.push(current);
      current = w;
    } else {
      current = current ? current + " " + w : w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface HeadlineCardRenderOptions {
  outputPath: string;
  width: number;
  height: number;
  headline?: string;
  subtitle?: string;
  headlineColor?: string;
  subtitleColor?: string;
  headlineFontSize?: number;
  subtitleFontSize?: number;
  headlineBgColor?: string;
  accentColor?: string;
  frameStyle?: string;
  hasTopBrand?: boolean;
  topYOverride?: number;
}

export async function renderHeadlineCardPng(options: HeadlineCardRenderOptions): Promise<boolean> {
  const titleText = (options.headline || "").trim();
  const subText = (options.subtitle || "").trim();
  if (!titleText && !subText) return false;

  const width = Math.max(320, Math.round(options.width));
  const height = Math.max(320, Math.round(options.height));
  const headlineColor = options.headlineColor || "#ffffff";
  const subtitleColor = options.subtitleColor || "#cbd5e1";
  const headlineFontSize =
    typeof options.headlineFontSize === "number"
      ? Math.max(16, Math.min(64, options.headlineFontSize))
      : 34;
  const subtitleFontSize =
    typeof options.subtitleFontSize === "number"
      ? Math.max(12, Math.min(40, options.subtitleFontSize))
      : 20;
  const headlineBgColor = options.headlineBgColor || "rgba(10, 12, 20, 0.82)";
  const accentColor = options.accentColor || "#6d5dfc";

  const cardW = Math.min(width === 1080 && height === 1920 ? 920 : 1200, Math.round(width * 0.85));
  const availableWidth = cardW - 64;
  const maxHeadlineChars = Math.max(14, Math.floor(availableWidth / (headlineFontSize * 0.58)));
  const maxSubChars = Math.max(18, Math.floor(availableWidth / (subtitleFontSize * 0.52)));

  const titleLines = titleText ? wrapText(titleText, maxHeadlineChars) : [];
  const subLines = subText ? wrapText(subText, maxSubChars) : [];

  const headlineLineHeight = Math.round(headlineFontSize * 1.25);
  const subtitleLineHeight = Math.round(subtitleFontSize * 1.35);

  const titleTotalH = titleLines.length ? titleLines.length * headlineLineHeight : 0;
  const subTotalH = subLines.length ? subLines.length * subtitleLineHeight : 0;
  const gap = titleLines.length && subLines.length ? 14 : 0;
  const totalContentH = titleTotalH + gap + subTotalH;

  const padY = height < 1200 ? 18 : 24;
  const cardH = totalContentH + padY * 2;
  const cardX = Math.round((width - cardW) / 2);

  let textCardY: number;
  if (typeof options.topYOverride === "number") {
    textCardY = options.topYOverride;
  } else if (height >= 1600) {
    const baseCardY = options.frameStyle === "split_screen" ? 70 : 120;
    textCardY = options.hasTopBrand ? Math.max(baseCardY, 250) : baseCardY;
  } else {
    const baseCardY = Math.round(height * 0.055);
    textCardY = options.hasTopBrand ? Math.max(baseCardY, Math.round(height * 0.14)) : baseCardY;
  }

  const centerX = Math.round(width / 2);
  const titleBaseOffset = Math.round(headlineFontSize * 0.82);
  const titleFirstY = textCardY + padY + titleBaseOffset;

  const subBaseOffset = Math.round(subtitleFontSize * 0.82);
  const subFirstY = textCardY + padY + (titleTotalH ? titleTotalH + gap : 0) + subBaseOffset;

  const titleTspans = titleLines
    .map(
      (line, idx) =>
        `<tspan x="${centerX}" dy="${idx === 0 ? 0 : headlineLineHeight}">${escapeXml(line)}</tspan>`
    )
    .join("");

  const subTspans = subLines
    .map(
      (line, idx) =>
        `<tspan x="${centerX}" dy="${idx === 0 ? 0 : subtitleLineHeight}">${escapeXml(line)}</tspan>`
    )
    .join("");

  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="text_card_shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="16" stdDeviation="22" flood-color="#000000" flood-opacity="0.6"/>
          <feDropShadow dx="0" dy="0" stdDeviation="10" flood-color="${escapeXml(accentColor)}" flood-opacity="0.2"/>
        </filter>
      </defs>
      <g filter="url(#text_card_shadow)">
        <rect x="${cardX}" y="${textCardY}" width="${cardW}" height="${cardH}" rx="22" fill="${escapeXml(headlineBgColor)}" stroke="${escapeXml(accentColor)}" stroke-width="2" stroke-opacity="0.5" />
        ${
          titleLines.length
            ? `<text x="${centerX}" y="${titleFirstY}" font-family="DejaVu Sans" font-size="${headlineFontSize}" font-weight="bold" fill="${escapeXml(headlineColor)}" text-anchor="middle">${titleTspans}</text>`
            : ""
        }
        ${
          subLines.length
            ? `<text x="${centerX}" y="${subFirstY}" font-family="DejaVu Sans" font-size="${subtitleFontSize}" font-weight="normal" fill="${escapeXml(subtitleColor)}" text-anchor="middle">${subTspans}</text>`
            : ""
        }
      </g>
    </svg>
  `;

  await sharp(Buffer.from(svg)).png().toFile(options.outputPath);
  return true;
}

async function loadLogoBuffer(rawLogo: string): Promise<Buffer | null> {
  if (!rawLogo) return null;
  if (rawLogo.startsWith("data:")) {
    const parts = rawLogo.split(",");
    return parts[1] ? Buffer.from(parts[1], "base64") : null;
  }
  const localAssetMatch = rawLogo.match(/^\/api\/assets\/([a-f0-9-]{36})/i);
  if (localAssetMatch?.[1]) {
    const assetsDir = path.join(process.cwd(), ".data", "assets");
    for (const ext of [".png", ".webp", ".jpg", ".jpeg", ".svg"]) {
      const candidate = path.join(/*turbopackIgnore: true*/ assetsDir, `${localAssetMatch[1]}${ext}`);
      if (fs.existsSync(/*turbopackIgnore: true*/ candidate)) {
        return fs.readFileSync(/*turbopackIgnore: true*/ candidate);
      }
    }
  }
  if (rawLogo.startsWith("http://") || rawLogo.startsWith("https://")) {
    const r = await fetch(rawLogo, { signal: AbortSignal.timeout(15_000) });
    if (r.ok) return Buffer.from(await r.arrayBuffer());
    return null;
  }
  if (fs.existsSync(/*turbopackIgnore: true*/ rawLogo)) {
    return fs.readFileSync(/*turbopackIgnore: true*/ rawLogo);
  }
  return null;
}

export interface BrandLogoBadgeOptions {
  outputPath: string;
  logoUrl?: string;
  logoPosition: VideoLogoPosition;
  logoSize?: number;
  showBrandName?: boolean;
  brandNameText?: string;
  brandNameLayout?: VideoBrandNameLayout;
  brandNameColor?: string;
}

export async function renderBrandLogoBadgePng(options: BrandLogoBadgeOptions): Promise<boolean> {
  const rawLogo = (options.logoUrl || "").trim();
  const showBrandName = Boolean(options.showBrandName);
  const brandName = (options.brandNameText || "").trim();

  if (options.logoPosition === "none" || (!rawLogo && !(showBrandName && brandName))) {
    return false;
  }

  const logoSize = Math.max(60, Math.min(options.logoSize || 130, 260));
  const brandLayout = options.brandNameLayout === "stack" ? "stack" : "row";
  const brandColor = options.brandNameColor || "#ffffff";

  try {
    const logoBuf = rawLogo ? await loadLogoBuffer(rawLogo) : null;
    const logoMaxH = Math.round(logoSize * 0.75);
    let logoResizedBuf: Buffer | null = null;
    let logoW = 0;
    let logoH = 0;

    if (logoBuf) {
      const res = await sharp(logoBuf)
        .resize({ width: logoSize, height: logoMaxH, fit: "inside" })
        .png()
        .toBuffer({ resolveWithObject: true });
      logoResizedBuf = res.data;
      logoW = res.info.width;
      logoH = res.info.height;
    }

    if (showBrandName && brandName) {
      const fontSize = Math.max(16, Math.min(Math.round(logoSize * 0.22), 30));
      const estimatedTextW = Math.round(brandName.length * fontSize * 0.72) + 24;
      const textH = fontSize + 12;

      let totalBadgeW = 0;
      let totalBadgeH = 0;
      let logoX = 0;
      let logoY = 0;
      let textX = 0;
      let textY = 0;

      const isRightSide =
        options.logoPosition === "top_right" || options.logoPosition === "bottom_right";

      if (brandLayout === "stack") {
        totalBadgeW = Math.max(logoW, estimatedTextW) + 24;
        totalBadgeH = (logoH ? logoH + 8 : 0) + textH + 12;
        logoX = Math.round((totalBadgeW - logoW) / 2);
        logoY = 6;
        textX = Math.round(totalBadgeW / 2);
        textY = (logoH ? logoH + 8 : 0) + Math.round(fontSize * 0.82) + 4;
      } else {
        totalBadgeW = (logoW ? logoW + 16 : 0) + estimatedTextW + 16;
        totalBadgeH = Math.max(logoH, textH) + 12;
        const centerY = Math.round(totalBadgeH / 2);

        if (isRightSide && logoW > 0) {
          textX = 8;
          textY = centerY + Math.round(fontSize * 0.35);
          logoX = estimatedTextW + 16;
          logoY = Math.round((totalBadgeH - logoH) / 2);
        } else {
          logoX = 8;
          logoY = Math.round((totalBadgeH - logoH) / 2);
          textX = logoW ? logoW + 16 : 8;
          textY = centerY + Math.round(fontSize * 0.35);
        }
      }

      const compositeList: Array<{ input: Buffer; top: number; left: number }> = [];
      if (logoResizedBuf) {
        compositeList.push({ input: logoResizedBuf, top: logoY, left: logoX });
      }

      const textSvg = `
        <svg width="${totalBadgeW}" height="${totalBadgeH}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <filter id="badge_text_shadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#000000" flood-opacity="0.85"/>
            </filter>
          </defs>
          <text x="${textX}" y="${textY}" font-family="DejaVu Sans" font-size="${fontSize}" font-weight="bold" fill="${escapeXml(brandColor)}" ${brandLayout === "stack" ? 'text-anchor="middle"' : 'text-anchor="start"'} filter="url(#badge_text_shadow)">
            ${escapeXml(brandName)}
          </text>
        </svg>
      `;
      compositeList.push({ input: Buffer.from(textSvg), top: 0, left: 0 });

      await sharp({
        create: {
          width: totalBadgeW,
          height: totalBadgeH,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite(compositeList)
        .png()
        .toFile(options.outputPath);

      return true;
    }

    if (logoResizedBuf) {
      await sharp(logoResizedBuf).png().toFile(options.outputPath);
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function resolveLogoOverlayExpr(logoPosition: VideoLogoPosition): { x: string; y: string } {
  switch (logoPosition) {
    case "top_left":
      return { x: "40", y: "40" };
    case "bottom_left":
      return { x: "40", y: "H-h-50" };
    case "bottom_right":
      return { x: "W-w-40", y: "H-h-50" };
    case "bottom_center":
      return { x: "(W-w)/2", y: "H-h-50" };
    case "top_right":
    default:
      return { x: "W-w-40", y: "40" };
  }
}
