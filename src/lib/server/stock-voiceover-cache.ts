import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cleanTextForTts } from "../subtitle-timing.ts";
import { probeAudioDurationSeconds, synthesizeGeminiTtsSegment } from "@/lib/server/rss-tts-service";
import type { GeminiTtsVoice, RssVoiceEmotion, RssVoiceSpeed } from "@/features/generation/rss-video/types";

export interface StockVoiceoverInput {
  projectId: string;
  text: string;
  voice: GeminiTtsVoice;
  emotion: RssVoiceEmotion;
  speed: RssVoiceSpeed;
}

export interface StockVoiceoverResult {
  voiceoverId: string;
  audioPath: string;
  audioUrl: string;
  durationSeconds: number;
  modelUsed: string;
  cleanedText: string;
  cached: boolean;
}

export function getVoiceoverDir(): string {
  const dir = path.join(process.cwd(), ".data", "stock-voiceovers");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolveVoiceoverFilePath(voiceoverId: string): string | null {
  if (!/^[a-f0-9]{16,64}$/i.test(voiceoverId)) return null;
  const candidate = path.join(getVoiceoverDir(), `${voiceoverId}.mp3`);
  return fs.existsSync(candidate) ? candidate : null;
}

export async function getOrCreateStockVoiceover(input: StockVoiceoverInput): Promise<StockVoiceoverResult> {
  const cleanedText = cleanTextForTts(input.text);
  if (!cleanedText) {
    throw new Error("Seslendirilecek metin boş olamaz.");
  }

  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ t: cleanedText, v: input.voice, e: input.emotion, s: input.speed }))
    .digest("hex")
    .slice(0, 32);

  const audioPath = path.join(getVoiceoverDir(), `${hash}.mp3`);
  const metaPath = path.join(getVoiceoverDir(), `${hash}.json`);
  const audioUrl = `/api/projects/${encodeURIComponent(input.projectId)}/stock-videos/voiceover/${hash}`;

  if (fs.existsSync(audioPath) && fs.statSync(audioPath).size > 256) {
    let modelUsed = "gemini-tts-cache";
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8")) as { modelUsed?: string };
      if (meta.modelUsed) modelUsed = meta.modelUsed;
    } catch {}
    const durationSeconds = await probeAudioDurationSeconds(audioPath);
    return { voiceoverId: hash, audioPath, audioUrl, durationSeconds, modelUsed, cleanedText, cached: true };
  }

  const res = await synthesizeGeminiTtsSegment({
    text: cleanedText,
    outputPath: audioPath,
    voice: input.voice,
    emotion: input.emotion,
    speed: input.speed,
  });

  fs.writeFileSync(
    metaPath,
    JSON.stringify({
      projectId: input.projectId,
      modelUsed: res.modelUsed,
      durationSeconds: res.durationSeconds,
      createdAt: new Date().toISOString(),
    }),
    "utf-8"
  );

  return {
    voiceoverId: hash,
    audioPath,
    audioUrl,
    durationSeconds: res.durationSeconds,
    modelUsed: res.modelUsed,
    cleanedText,
    cached: false,
  };
}
