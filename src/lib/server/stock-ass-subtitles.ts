import fs from "node:fs";
import {
  alignTurkishPhonetics,
  computeSafeSubtitleMarginV,
  groupTimedWords,
  resolveCaptionHighlightHex,
  type StockCaptionColor,
  type StockCaptionPosition,
  type StockCaptionStyle,
} from "../subtitle-timing.ts";

export interface StockAssSegment {
  text: string;
  startSeconds: number;
  durationSeconds: number;
}

export interface StockAssOptions {
  text: string;
  spokenDurationSeconds: number;
  delaySeconds?: number;
  segments?: StockAssSegment[];
  style: StockCaptionStyle;
  color: StockCaptionColor;
  brandColor?: string;
  position: StockCaptionPosition;
  fontSize?: number;
  wordsPerLine?: number;
  uppercase?: boolean;
  frameStyle?: string;
  logoPosition?: string;
  logoSize?: number;
  width?: number;
  height?: number;
}

export function hexToAssBgr(hex: string, alphaHex = "00"): string {
  const clean = hex.replace("#", "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = clean.slice(0, 2);
    const g = clean.slice(2, 4);
    const b = clean.slice(4, 6);
    return `&H${alphaHex}${b}${g}${r}`.toUpperCase();
  }
  return `&H${alphaHex}FFFFFF`;
}

function formatAssTime(ms: number): string {
  const safe = Math.max(0, ms / 1000);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/\r?\n/g, " ")
    .trim();
}

function roundedRectDrawing(w: number, h: number, r: number): string {
  const rad = Math.min(r, Math.floor(w / 2), Math.floor(h / 2));
  const x0 = 0;
  const y0 = 0;
  const x1 = w;
  const y1 = h;
  const k = Math.round(rad * 0.55);
  return [
    `m ${x0 + rad} ${y0}`,
    `l ${x1 - rad} ${y0}`,
    `b ${x1 - rad + k} ${y0} ${x1} ${y0 + rad - k} ${x1} ${y0 + rad}`,
    `l ${x1} ${y1 - rad}`,
    `b ${x1} ${y1 - rad + k} ${x1 - rad + k} ${y1} ${x1 - rad} ${y1}`,
    `l ${x0 + rad} ${y1}`,
    `b ${x0 + rad - k} ${y1} ${x0} ${y1 - rad + k} ${x0} ${y1 - rad}`,
    `l ${x0} ${y0 + rad}`,
    `b ${x0} ${y0 + rad - k} ${x0 + rad - k} ${y0} ${x0 + rad} ${y0}`,
  ].join(" ");
}

export function buildStockAssContent(options: StockAssOptions): string {
  const hasSegments = Array.isArray(options.segments) && options.segments.some((s) => s.text.trim().length > 0);
  if (options.style === "off" || (!hasSegments && !options.text.trim())) return "";
  const width = options.width ?? 1080;
  const height = options.height ?? 1920;
  const fontSize = Math.max(28, Math.min(84, Math.round(options.fontSize ?? 56)));
  const marginV = computeSafeSubtitleMarginV({
    position: options.position,
    frameStyle: options.frameStyle,
    logoPosition: options.logoPosition,
    logoSize: options.logoSize,
    height,
  });

  const highlightHex = resolveCaptionHighlightHex(options.color, options.brandColor);
  const highlightBgr = hexToAssBgr(highlightHex, "00");
  const whiteBgr = "&H00FFFFFF";
  const mutedWhiteBgr = "&H66FFFFFF";

  const uppercase = options.uppercase ?? (options.style === "reels_pop" || options.style === "bold_headline_bar");
  const wordsPerLine = options.wordsPerLine ?? 3;
  const chunks = hasSegments
    ? options.segments!.flatMap((seg) => {
        if (!seg.text.trim()) return [];
        const segWords = alignTurkishPhonetics(seg.text, seg.durationSeconds, {
          delaySeconds: (options.delaySeconds ?? 0) + Math.max(0, seg.startSeconds),
          uppercase,
        });
        return groupTimedWords(segWords, wordsPerLine);
      })
    : groupTimedWords(
        alignTurkishPhonetics(options.text, options.spokenDurationSeconds, {
          delaySeconds: options.delaySeconds ?? 0,
          uppercase,
        }),
        wordsPerLine
      );

  if (!chunks.length) return "";

  const outline = options.style === "editorial_clean" ? 2.5 : options.style === "glass_pill" ? 1.5 : 5;
  const shadow = options.style === "glass_pill" ? 0 : options.style === "editorial_clean" ? 3 : 3.5;
  const borderStyle = options.style === "bold_headline_bar" ? 3 : 1;
  const backColour = options.style === "bold_headline_bar" ? "&HBB0A0C14" : "&H99000000";
  const spacing = options.style === "editorial_clean" ? 1.5 : 0.4;
  const boldFlag = options.style === "editorial_clean" ? 0 : -1;

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: MainCap,Montserrat,${fontSize},${whiteBgr},${highlightBgr},&H00080A10,${backColour},${boldFlag},0,0,0,100,100,${spacing},0,${borderStyle},${outline},${shadow},2,64,64,${marginV},1`,
    `Style: PillShape,Montserrat,${fontSize},${highlightBgr},${highlightBgr},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,0,0,0,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];

  for (const chunk of chunks) {
    if (options.style === "reels_pop") {
      for (let activeIdx = 0; activeIdx < chunk.words.length; activeIdx++) {
        const active = chunk.words[activeIdx];
        const parts = chunk.words.map((w, idx) => {
          const esc = escapeAssText(w.word);
          if (idx === activeIdx) {
            return `{\\c${highlightBgr}\\fscx114\\fscy114\\t(0,65,\\fscx110\\fscy110)}${esc}{\\rMainCap}`;
          }
          return esc;
        });
        const entryPop = activeIdx === 0 ? "{\\fad(40,30)\\fscx92\\fscy92\\t(0,70,\\fscx100\\fscy100)}" : "";
        events.push(`Dialogue: 1,${formatAssTime(active.startMs)},${formatAssTime(active.endMs)},MainCap,,0,0,0,,${entryPop}${parts.join(" ")}`);
      }
    } else if (options.style === "karaoke_glow") {
      const kParts = chunk.words.map((w) => {
        const cs = Math.max(5, Math.round((w.endMs - w.startMs) / 10));
        return `{\\kf${cs}}${escapeAssText(w.word)}`;
      });
      events.push(
        `Dialogue: 1,${formatAssTime(chunk.startMs)},${formatAssTime(chunk.endMs)},MainCap,,0,0,0,,{\\c${highlightBgr}\\2c${mutedWhiteBgr}\\fad(70,60)}${kParts.join(" ")}`
      );
    } else if (options.style === "glass_pill") {
      const lineText = chunk.words.map((w) => escapeAssText(w.word)).join(" ");
      const pillW = Math.min(width - 120, Math.max(240, Math.round(lineText.length * fontSize * 0.56) + 76));
      const pillH = Math.round(fontSize * 1.48);
      const cx = Math.round(width / 2);
      const cy = height - marginV - Math.round(fontSize * 0.42);
      const pillBgBgr = hexToAssBgr(options.color === "white" ? "#111827" : highlightHex, "24");
      const drawing = roundedRectDrawing(pillW, pillH, Math.round(pillH / 2));
      events.push(
        `Dialogue: 0,${formatAssTime(chunk.startMs)},${formatAssTime(chunk.endMs)},PillShape,,0,0,0,,{\\an5\\pos(${cx},${cy})\\1c${pillBgBgr}\\bord0\\shad0\\fad(60,50)\\p1}${drawing}{\\p0}`
      );
      const textColor = options.color === "yellow" || options.color === "green" || options.color === "cyan" ? "&H000A0C14" : whiteBgr;
      events.push(
        `Dialogue: 1,${formatAssTime(chunk.startMs)},${formatAssTime(chunk.endMs)},MainCap,,0,0,0,,{\\c${textColor}\\bord0\\shad0\\fad(60,50)}${lineText}`
      );
    } else if (options.style === "editorial_clean") {
      const lineText = chunk.words.map((w) => escapeAssText(w.word)).join(" ");
      events.push(
        `Dialogue: 1,${formatAssTime(chunk.startMs)},${formatAssTime(chunk.endMs)},MainCap,,0,0,0,,{\\fad(120,100)}${lineText}`
      );
    } else {
      const parts = chunk.words.map((w, idx) => {
        const esc = escapeAssText(w.word);
        return idx === chunk.words.length - 1 ? `{\\c${highlightBgr}}${esc}{\\c${whiteBgr}}` : esc;
      });
      events.push(
        `Dialogue: 1,${formatAssTime(chunk.startMs)},${formatAssTime(chunk.endMs)},MainCap,,0,0,0,,{\\fad(50,50)}${parts.join(" ")}`
      );
    }
  }

  return `${header.join("\n")}\n${events.join("\n")}\n`;
}

export function writeStockAssFile(outputPath: string, options: StockAssOptions): boolean {
  const content = buildStockAssContent(options);
  if (!content) return false;
  fs.writeFileSync(outputPath, content, "utf-8");
  return true;
}
