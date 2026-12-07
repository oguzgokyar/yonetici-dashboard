export type StockCaptionStyle =
  | "off"
  | "reels_pop"
  | "glass_pill"
  | "karaoke_glow"
  | "editorial_clean"
  | "bold_headline_bar";

export type StockCaptionColor = "yellow" | "green" | "cyan" | "white" | "brand";

export type StockCaptionPosition = "bottom" | "mid_low" | "center" | "top_mid";

export type StockVoiceDurationPolicy = "fit_voice" | "fit_video";

export interface StockSubtitleConfig {
  enabled: boolean;
  text?: string;
  style: StockCaptionStyle;
  color: StockCaptionColor;
  position: StockCaptionPosition;
  fontSize: number;
  wordsPerLine: number;
  uppercase: boolean;
}

export interface TimedWord {
  word: string;
  startMs: number;
  endMs: number;
}

export interface TimedWordChunk {
  words: TimedWord[];
  startMs: number;
  endMs: number;
}

const TR_VOWELS = new Set(["a", "e", "ı", "i", "o", "ö", "u", "ü", "A", "E", "I", "İ", "O", "Ö", "U", "Ü"]);

export function estimateSpeechSeconds(text: string, speed = 1.0): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const safeSpeed = Number.isFinite(speed) && speed >= 0.5 && speed <= 2.0 ? speed : 1.0;
  const baseWordsPerSecond = 2.35 * safeSpeed;
  return Number((words.length / baseWordsPerSecond).toFixed(2));
}

export function recommendedWordBudget(durationSeconds: number, speed = 1.0): number {
  const safeDur = Math.max(3, Number.isFinite(durationSeconds) ? durationSeconds : 15);
  const safeSpeed = Number.isFinite(speed) && speed >= 0.5 && speed <= 2.0 ? speed : 1.0;
  return Math.max(8, Math.round(safeDur * 2.25 * safeSpeed * 0.9));
}

export function cleanTextForTts(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/#[\p{L}\p{N}_-]+/gu, "")
    .replace(/[*_`~]/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function alignTurkishPhonetics(
  text: string,
  spokenDurationSeconds: number,
  options?: { delaySeconds?: number; uppercase?: boolean }
): TimedWord[] {
  const rawWords = text.trim().split(/\s+/).filter(Boolean);
  if (!rawWords.length) return [];

  const safeDur = Math.max(0.6, Number.isFinite(spokenDurationSeconds) ? spokenDurationSeconds : 1.5);
  const delaySec = Math.max(0, options?.delaySeconds ?? 0);
  const uppercase = options?.uppercase ?? false;

  const weights: number[] = [];
  for (const w of rawWords) {
    let syl = 0;
    for (const ch of w) {
      if (TR_VOWELS.has(ch)) syl++;
    }
    syl = Math.max(1, syl);
    const pauseBonus = /[.!?]$/.test(w) ? 0.55 : /[,;:]$/.test(w) ? 0.25 : 0;
    weights.push(syl + pauseBonus * 1.5);
  }

  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const leadIn = Math.min(0.08, safeDur * 0.05);
  const effectiveDur = Math.max(0.4, safeDur - leadIn * 1.5);
  let cursor = delaySec + leadIn;

  const result: TimedWord[] = [];
  for (let i = 0; i < rawWords.length; i++) {
    const dur = (weights[i] / totalWeight) * effectiveDur;
    const cleaned = rawWords[i].replace(/[^\p{L}\p{N},.!?;:'"%-]/gu, "");
    const display = uppercase ? cleaned.toLocaleUpperCase("tr-TR") : cleaned;
    if (display) {
      result.push({
        word: display,
        startMs: Math.round(cursor * 1000),
        endMs: Math.round((cursor + dur) * 1000),
      });
    }
    cursor += dur;
  }

  return result;
}

export function groupTimedWords(words: TimedWord[], wordsPerLine = 3): TimedWordChunk[] {
  if (!words.length) return [];
  const size = Math.max(1, Math.min(6, Math.round(wordsPerLine)));
  const chunks: TimedWordChunk[] = [];
  for (let i = 0; i < words.length; i += size) {
    const slice = words.slice(i, i + size);
    chunks.push({
      words: slice,
      startMs: slice[0].startMs,
      endMs: slice[slice.length - 1].endMs,
    });
  }
  return chunks;
}

export function resolveCaptionHighlightHex(color: StockCaptionColor, brandPrimaryColor = "#6d5dfc"): string {
  switch (color) {
    case "yellow":
      return "#FFE600";
    case "green":
      return "#00FF88";
    case "cyan":
      return "#00E5FF";
    case "brand":
      return /^#[0-9a-fA-F]{6}$/.test(brandPrimaryColor) ? brandPrimaryColor : "#6d5dfc";
    case "white":
    default:
      return "#FFFFFF";
  }
}

export function computeSafeSubtitleMarginV(options: {
  position: StockCaptionPosition;
  frameStyle?: string;
  logoPosition?: string;
  logoSize?: number;
  height?: number;
}): number {
  const H = options.height ?? 1920;
  const isCompactHeight = H < 1400;
  let baseMarginV = isCompactHeight ? Math.round(H * 0.09) : 350;
  if (options.position === "mid_low") baseMarginV = Math.round(H * 0.28);
  else if (options.position === "center") baseMarginV = Math.round(H * 0.48);
  else if (options.position === "top_mid") baseMarginV = Math.round(H * 0.68);
  else if (!isCompactHeight) baseMarginV = options.frameStyle === "split_screen" ? 390 : 350;

  if (options.position === "bottom" && options.logoPosition === "bottom_center") {
    const logoHeight = Math.round((options.logoSize || 130) * 0.75);
    baseMarginV = isCompactHeight
      ? Math.max(baseMarginV + 20, logoHeight + 90)
      : Math.max(baseMarginV + 30, logoHeight + 260);
  }
  return baseMarginV;
}

export const GEMINI_VOICE_POOL = ["Kore", "Aoede", "Puck", "Charon", "Fenrir"] as const;
export type StockGeminiFixedVoice = (typeof GEMINI_VOICE_POOL)[number];
export type StockTtsVoice = StockGeminiFixedVoice | "random";

export type StockEngagementGoal = "balanced" | "comments" | "saves" | "shares";
export type StockHookFormula = "auto" | "negative_curiosity" | "contrarian" | "result_first";

export function resolveEffectiveGeminiVoice(
  voice: string | undefined,
  excludeVoice?: string
): StockGeminiFixedVoice {
  if (voice && voice !== "random" && (GEMINI_VOICE_POOL as readonly string[]).includes(voice)) {
    return voice as StockGeminiFixedVoice;
  }
  const candidates = excludeVoice
    ? GEMINI_VOICE_POOL.filter((v) => v !== excludeVoice)
    : [...GEMINI_VOICE_POOL];
  const pool = candidates.length ? candidates : [...GEMINI_VOICE_POOL];
  return pool[Math.floor(Math.random() * pool.length)];
}
