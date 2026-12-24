/**
 * Sahne zamanlaması: süreleri ve sahne sayısını KOD belirler, LLM yalnızca içerik yazar.
 * İstemci ve sunucuda ortak (saf fonksiyonlar, yan etki yok).
 */

export type VideoEngine = "vids" | "flow";

/** Motor başına tek sahne sınırı (sn).
 *  Flow: süre kaydırıcısı 0–12 → 3–15 sn. Vids: 3–10 sn (google_vids_automation.py). */
export const SCENE_LIMITS: Record<VideoEngine, { min: number; max: number }> = {
  flow: { min: 3, max: 15 },
  vids: { min: 3, max: 10 },
};

export const MAX_TOTAL_SECONDS = 120;
export const MAX_SCENES = 20;

/** Flow kredi tahmini: 8 sn / 720p / x1 = 24 kredi ölçüldü. Diğer süreler orantılı TAHMİN (doğrulanmadı). */
export const FLOW_CREDITS_PER_SECOND_ESTIMATE = 3;

export function clampSceneSeconds(engine: VideoEngine, sec: number): number {
  const { min, max } = SCENE_LIMITS[engine];
  return Math.max(min, Math.min(max, Math.round(sec)));
}

/** Toplam süreyi sahnelere tam saniye olarak böler; artan saniyeler baştaki sahnelere verilir.
 *  ör. 12 sn / 3 → [4,4,4]; 14 sn / 3 → [5,5,4]. */
export function splitEvenly(totalSeconds: number, sceneCount: number): number[] {
  const n = Math.max(1, Math.floor(sceneCount));
  const total = Math.max(n, Math.round(totalSeconds));
  const base = Math.floor(total / n);
  const extra = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

/** Toplam süre için motora uygun en az sahne sayısı. */
export function minScenesFor(engine: VideoEngine, totalSeconds: number): number {
  return Math.max(1, Math.ceil(totalSeconds / SCENE_LIMITS[engine].max));
}

/** Toplam süre için motora uygun en çok sahne sayısı. */
export function maxScenesFor(engine: VideoEngine, totalSeconds: number): number {
  return Math.max(1, Math.min(MAX_SCENES, Math.floor(totalSeconds / SCENE_LIMITS[engine].min)));
}

/** Sahne planı geçerli değilse Türkçe hata mesajı, geçerliyse null döner. Sessiz düzeltme yapılmaz. */
export function validateScenePlan(engine: VideoEngine, durations: number[]): string | null {
  const { min, max } = SCENE_LIMITS[engine];
  const label = engine === "flow" ? "Flow" : "Vids";
  if (!Array.isArray(durations) || durations.length === 0) return "En az 1 sahne gerekli.";
  if (durations.length > MAX_SCENES) return `En fazla ${MAX_SCENES} sahne olabilir (istenen ${durations.length}).`;
  for (let i = 0; i < durations.length; i++) {
    const d = durations[i];
    if (!Number.isInteger(d)) return `Sahne ${i + 1} süresi tam saniye olmalı (${d}).`;
    if (d < min || d > max) return `${label} sahne süresi ${min}–${max} sn olmalı; Sahne ${i + 1}: ${d} sn.`;
  }
  const total = durations.reduce((a, b) => a + b, 0);
  if (total > MAX_TOTAL_SECONDS) return `Toplam süre en fazla ${MAX_TOTAL_SECONDS} sn olabilir (${total} sn).`;
  return null;
}

/** Eski hazır seçenekleri ("10s" vb.) saniyeye çevirir. */
export function legacyTargetToSeconds(target: string | undefined): number {
  const n = Number(String(target || "").replace(/[^\d]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 30;
}

/** Eski hazır seçenekler için kullanılan sahne dağılımı (geri uyumluluk). */
export function defaultSceneCount(engine: VideoEngine, totalSeconds: number): number {
  const ideal = Math.round(totalSeconds / (engine === "flow" ? 8 : 6));
  return Math.max(minScenesFor(engine, totalSeconds), Math.min(maxScenesFor(engine, totalSeconds), Math.max(1, ideal)));
}
