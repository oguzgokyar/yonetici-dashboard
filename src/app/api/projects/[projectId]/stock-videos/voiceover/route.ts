import { getOrCreateStockVoiceover } from "@/lib/server/stock-voiceover-cache";
import type { GeminiTtsVoice, RssVoiceEmotion, RssVoiceSpeed } from "@/features/generation/rss-video/types";

export const runtime = "nodejs";
export const maxDuration = 90;

const VALID_VOICES = new Set<GeminiTtsVoice>(["Kore", "Aoede", "Puck", "Charon", "Fenrir"]);
const VALID_EMOTIONS = new Set<RssVoiceEmotion>([
  "urgent",
  "serious",
  "calm",
  "warm_storyteller",
  "dramatic",
  "mysterious",
  "excited",
]);
const VALID_SPEEDS = new Set<RssVoiceSpeed>([0.9, 1.0, 1.15]);

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await context.params;
  const body = (await request.json().catch(() => null)) as {
    text?: string;
    voice?: GeminiTtsVoice;
    emotion?: RssVoiceEmotion;
    speed?: number;
  } | null;

  if (!body?.text?.trim()) {
    return Response.json({ ok: false, message: "Seslendirme metni boş olamaz." }, { status: 400 });
  }

  const voice = VALID_VOICES.has(body.voice as GeminiTtsVoice) ? (body.voice as GeminiTtsVoice) : "Kore";
  const emotion = VALID_EMOTIONS.has(body.emotion as RssVoiceEmotion) ? (body.emotion as RssVoiceEmotion) : "calm";
  const speedNum = Number(body.speed);
  const speed = VALID_SPEEDS.has(speedNum as RssVoiceSpeed) ? (speedNum as RssVoiceSpeed) : 1.0;

  try {
    const result = await getOrCreateStockVoiceover({
      projectId,
      text: body.text,
      voice,
      emotion,
      speed,
    });
    return Response.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ ok: false, message }, { status: 500 });
  }
}
