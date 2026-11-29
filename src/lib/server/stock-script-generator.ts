import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { brandConceptInstruction, type BrandConcept } from "../brand-concept.ts";
import {
  cleanTextForTts,
  recommendedWordBudget,
  type StockEngagementGoal,
  type StockHookFormula,
} from "../subtitle-timing.ts";

const execFileAsync = promisify(execFile);

export type StockScriptToneStyle = "hook_info" | "problem_solution" | "story" | "punchy_cta";

export interface StockScriptPromptInput {
  brand: Record<string, string>;
  brandConcept: Partial<BrandConcept>;
  videoName: string;
  videoMeta?: {
    rawTitle?: string;
    rawDescription?: string;
    keywords?: string[];
  };
  existingHeadline?: string;
  existingSubtitle?: string;
  userHint?: string;
  visualSummary?: string;
  durationSeconds: number;
  voiceSpeed: number;
  toneStyle: StockScriptToneStyle;
  autoHookHeadline: boolean;
  autoSocialCaption: boolean;
  includeBrandCta?: boolean;
  engagementGoal?: StockEngagementGoal;
  hookFormula?: StockHookFormula;
  commentTriggerEnabled?: boolean;
  commentCtaIndex?: number;
}

export interface GeneratedStockScriptResult {
  voiceoverText: string;
  hookHeadline?: string;
  hookSubtitle?: string;
  socialDescription?: string;
  hashtags?: string[];
  visualSummary?: string;
  commentCtaType?: string;
  wordBudget: number;
}

export interface StockCommentCtaPattern {
  id: string;
  label: string;
  instruction: string;
}

export const STOCK_COMMENT_CTA_PATTERNS: readonly StockCommentCtaPattern[] = [
  {
    id: "binary_debate",
    label: "Taraf Seçtirme (A mı B mi?)",
    instruction:
      "Videodaki konu üzerinden izleyiciyi iki net seçenek arasında taraf seçmeye çağır (ör. 'Sence ilk yöntem mi yoksa ikinci yol mu daha mantıklı, yorumda tarafını yaz').",
  },
  {
    id: "unpopular_opinion",
    label: "Katılım / Karşıt Fikir",
    instruction:
      "Net ve hafif iddialı bir çıkarım bırakıp izleyicinin katılıp katılmadığını sor (ör. 'Bence en doğrusu bu, katılanlar evet desin itirazı olan nedenini yorumda paylaşsın').",
  },
  {
    id: "personal_experience",
    label: "Kendi Hikâyeni Anlat",
    instruction:
      "İzleyicinin kendi deneyiminden veya günlük hayatından kısa bir anı anlatmasını tetikle (ör. 'Senin başına buna benzer en garip olay neydi, yorumda anlat').",
  },
  {
    id: "missing_piece",
    label: "Eksik Detayı Tamamlatma",
    instruction:
      "İzleyicinin konuya kendi püf noktasını veya eksik kalan detayı eklemesini iste (ör. 'Sence burada gözden kaçan en önemli detay ne, yorumda tamamla').",
  },
  {
    id: "guess_outcome",
    label: "Sonuç / Devam Tahmini",
    instruction:
      "İzleyiciden bir sonraki adımı veya sonucu tahmin etmesini iste (ör. 'Sence bunun devamında ne olmuştur, tahminini yoruma yaz bakalım kim bilecek').",
  },
  {
    id: "tag_someone",
    label: "Tanıdığını Etiketle",
    instruction:
      "Bu durumu birebir yaşayan veya görmesi gereken bir arkadaşını yorumda anmasını iste (ör. 'Aklına ilk gelen arkadaşını yorumda etiketle veya baş harfini bırak').",
  },
  {
    id: "one_word_reaction",
    label: "Tek Kelime İlk Tepki",
    instruction:
      "Çok düşük eforlu, tek kelimelik ilk izlenimini iste (ör. 'Bunu görünce aklına gelen ilk kelimeyi tek sözcükle yoruma bırak').",
  },
  {
    id: "try_intent",
    label: "Deneme / Uygulama Niyeti",
    instruction:
      "İzleyicinin bunu ilk fırsatta nerede veya nasıl kullanacağını sor (ör. 'İlk denemende bunu tam olarak nerede kullanırdın, yorumda fikrini yaz').",
  },
  {
    id: "honest_confession",
    label: "Samimi İtiraf / Empati",
    instruction:
      "İzleyiciyi gülümseten ortak bir alışkanlığı veya küçük hatayı samimiyetle itiraf ettir (ör. 'Dürüst ol, en az bir kere aynı hatayı sen de yaptın mı, yorumda itiraf et').",
  },
  {
    id: "next_episode_vote",
    label: "Sonraki İçerik İsteği",
    instruction:
      "Bir sonraki videoda tam olarak neyin test edilmesini veya anlatılmasını istediğini sor (ör. 'Bir sonraki videoda hangisini denememizi istersin, yorumlarda sıradakini seç').",
  },
  {
    id: "effort_or_time_guess",
    label: "Süre / Emek Tahmini",
    instruction:
      "Sahnedeki işin ne kadar sürede veya kaç denemede ortaya çıktığını tahmin ettir (ör. 'Sence bunun hazırlanması kaç dakika sürmüştür, tahminini yoruma yaz').",
  },
  {
    id: "signal_keyword",
    label: "Hızlı Kelime Sinyali",
    instruction:
      "Uzun yazmak istemeyen izleyicileri de sohbete katmak için tek bir kısa sözcükle tepki istet (ör. 'Sonuna kadar izlediysen yorumlara sadece tamam yaz, sayımızı görelim').",
  },
];

export function consumeNextCommentCtaIndex(
  db: DatabaseSync,
  projectId: string
): number {
  const total = STOCK_COMMENT_CTA_PATTERNS.length;
  if (!total) return 0;
  try {
    const row = db
      .prepare("SELECT comment_cta_cursor FROM stock_project_settings WHERE project_id = ?")
      .get(projectId) as { comment_cta_cursor?: number } | undefined;

    const now = new Date().toISOString();
    if (!row) {
      try {
        db.prepare(
          "INSERT OR IGNORE INTO stock_project_settings (project_id, comment_cta_cursor, updated_at) VALUES (?, ?, ?)"
        ).run(projectId, 1 % total, now);
      } catch {}
      return 0;
    }

    const current =
      typeof row.comment_cta_cursor === "number" && Number.isFinite(row.comment_cta_cursor) && row.comment_cta_cursor >= 0
        ? Math.floor(row.comment_cta_cursor) % total
        : 0;
    const next = (current + 1) % total;
    db.prepare("UPDATE stock_project_settings SET comment_cta_cursor = ? WHERE project_id = ?").run(next, projectId);
    return current;
  } catch {
    return 0;
  }
}

const TONE_DIRECTIVES: Record<StockScriptToneStyle, string> = {
  hook_info: "İlk 2 saniyede merak uyandıran kanca at, ardından somut 1 bilgi/fayda ver ve etkileyici bir kapanışla bitir.",
  problem_solution: "İzleyicinin yaşadığı net bir sorunu hatırlat, videodaki çözümü göster ve uygulanabilir bir çıkarımla bitir.",
  story: "Samimi, akıcı ve sıcak bir hikâye anlatıcısı diliyle sahneyi güçlü bir mesaja bağla.",
  punchy_cta: "Çok kısa, ritmik ve enerjik cümlelerle doğrudan dikkat çekip etkileşime yönlendir.",
};

const HOOK_FORMULA_DIRECTIVES: Record<StockHookFormula, string> = {
  auto: "İlk 1.5-2 saniyede kaydırmayı durduran keskin bir merak veya değer kancası ile başla.",
  negative_curiosity: "İlk cümlede Negatif Merak / Hata Önleme kancası kullan (ör. 'Bunu bilmeden sakın...', 'Çoğu kişi bu hatayı yapıyor...').",
  contrarian: "İlk cümlede Ters Köşe / Ezber Bozan kanca kullan (ör. 'Herkes ... sanıyor ama gerçek bambaşka').",
  result_first: "İlk 2 saniyede en şaşırtıcı sonucu/faydayı baştan söyle, ardından nedenini veya nasılını açıkla.",
};

const ENGAGEMENT_GOAL_DIRECTIVES: Record<StockEngagementGoal, string> = {
  balanced: "İzleyiciyi sonuna kadar tutan net değer akışı kur ve doğal bir etkileşim kapanışı yap.",
  comments: "Algoritma kuralı (1 yorum = 10 beğeni): Son cümlede izleyiciyi doğal şekilde yorum bırakmaya iten güçlü bir sohbet kancası kullan.",
  saves: "Kaydetme mıknatısı: Son cümlede değer odaklı doğal bir kaydetme nedeni ver (ör. 'Lazım olduğunda aramamak için kaydet').",
  shares: "Paylaşma mıknatısı: Son cümlede izleyiciyi bunu bilmesi gereken bir arkadaşına göndermeye teşvik et.",
};

export function buildStockScriptPrompt(input: StockScriptPromptInput): string {
  const budget = recommendedWordBudget(input.durationSeconds, input.voiceSpeed);
  const minWords = Math.max(6, Math.round(budget * 0.78));
  const includeBrand = input.includeBrandCta === true;
  const engagementGoal: StockEngagementGoal = input.engagementGoal || "comments";
  const hookFormula: StockHookFormula = input.hookFormula || "auto";
  const commentTrigger = input.commentTriggerEnabled !== false;
  const rawCtaIdx = typeof input.commentCtaIndex === "number" && Number.isFinite(input.commentCtaIndex)
    ? Math.abs(Math.floor(input.commentCtaIndex)) % STOCK_COMMENT_CTA_PATTERNS.length
    : 0;
  const commentPattern = STOCK_COMMENT_CTA_PATTERNS[rawCtaIdx] || STOCK_COMMENT_CTA_PATTERNS[0];

  const jsonShapeParts = [
    `  "voiceoverText": "Sadece okunacak temiz Türkçe konuşma metni (${minWords}-${budget} kelime arası, emoji/hashtag/markdown YOK)"`,
  ];

  const taskRules = [
    `1. "voiceoverText": Yaklaşık ${input.durationSeconds.toFixed(1)} saniyelik videoya ${input.voiceSpeed}x hızda tam sığacak şekilde ${minWords}-${budget} kelime arasında doğal Türkçe konuşma metni yaz. Emoji, #hashtag, parantez içi sahne notu, URL veya markdown (*, #, \`) KESİNLİKLE koyma.`,
  ];

  let stepIdx = 2;
  if (input.autoHookHeadline) {
    jsonShapeParts.push(
      `  "hookHeadline": "Video üstü çarpıcı Kanca Başlık (3-6 kelime, emoji yok)"`,
      `  "hookSubtitle": "Kanca alt satırı (4-8 kelime, opsiyonel kısa destek)"`
    );
    taskRules.push(
      `${stepIdx++}. "hookHeadline" & "hookSubtitle": Videonun en üstündeki kartta görünecek, ilk 1 saniyede kaydırmayı durduran kısa Kanca Başlık (3-6 kelime) ve kısa alt satır (4-8 kelime) üret.`
    );
  }

  if (input.autoSocialCaption) {
    jsonShapeParts.push(
      `  "socialDescription": "Instagram/TikTok/YouTube uyumlu akıcı Türkçe paylaşım açıklaması (2-4 cümle)"`,
      `  "hashtags": ["#Etiket1", "#Etiket2", "#Etiket3", "#Etiket4", "#Etiket5"]`
    );
    taskRules.push(
      `${stepIdx++}. "socialDescription" & "hashtags": Seslendirme metniyle uyumlu, okunabilir, kaydetmeye/yorum yapmaya yönlendiren sosyal medya açıklaması ve 4-6 alakalı Türkçe hashtag üret.`
    );
  }

  const contextLines = [
    `Video Dosyası: ${input.videoName}`,
    input.videoMeta?.rawTitle ? `Kaynak Başlık: ${input.videoMeta.rawTitle}` : "",
    input.videoMeta?.rawDescription ? `Kaynak Açıklama: ${input.videoMeta.rawDescription}` : "",
    input.videoMeta?.keywords?.length ? `Anahtar Kelimeler: ${input.videoMeta.keywords.join(", ")}` : "",
    input.existingHeadline ? `Mevcut Video Başlığı: ${input.existingHeadline}` : "",
    input.existingSubtitle ? `Mevcut Alt Başlık: ${input.existingSubtitle}` : "",
    input.visualSummary ? `Videodaki Görsel Sahne Özeti: ${input.visualSummary}` : "",
    input.userHint?.trim() ? `Kullanıcı Notu / Konusu: ${input.userHint.trim()}` : "",
  ].filter(Boolean);

  const brandOrContentSection = includeBrand
    ? `MARKA KİMLİĞİ (Marka göndermesi ve CTA eklenebilir):
Marka Adı: ${input.brand.brandName || "Belirtilmedi"}
Sektör: ${input.brand.industry || "Belirtilmedi"}
Hedef Kitle: ${input.brand.audience || "Genel kitle"}
İletişim Tonu: ${input.brand.tone || "Profesyonel ve samimi"}
Varsayılan CTA: ${input.brand.defaultCta || "Detaylı bilgi için profilimize göz atın"}
${brandConceptInstruction(input.brandConcept)}`
    : `SAF İÇERİK KURALI (MARKA GÖNDERMESİ KAPALI):
Seslendirme metninde, altyazıda, kanca başlıkta ve açıklamada marka adı, firma/program adı, ürün reklamı veya "programı keşfet / kayıt ol / bize ulaş / profilimize göz at" gibi ticari yönlendirme cümleleri KESİNLİKLE KULLANMA. Yalnızca videodaki konuya, bilgiye veya görsel hikâyeye odaklan.
Konu Alanı: ${input.brand.industry || "Genel"} · Dil Tonu: ${input.brand.tone || "Doğal, merak uyandıran ve samimi"}`;

  const engagementSection = [
    `KANCA FORMÜLÜ: ${HOOK_FORMULA_DIRECTIVES[hookFormula] || HOOK_FORMULA_DIRECTIVES.auto}`,
    `ETKİLEŞİM HEDEFİ: ${ENGAGEMENT_GOAL_DIRECTIVES[engagementGoal] || ENGAGEMENT_GOAL_DIRECTIVES.comments}`,
    engagementGoal === "comments" || commentTrigger
      ? `BU VİDEOYA ÖZEL YORUM KAPANIŞ YÖNERGESİ [${commentPattern.id} - ${commentPattern.label}]: ${commentPattern.instruction}\nÖNEMLİ ÇEŞİTLİLİK KURALI: Her videoda aynı kalıbı tekrar etme; "1'den 10'a puanla" veya "1-10 puan ver" klişesini KESİNLİKLE KULLANMA. Yukarıdaki yorum yönergesini videonun kendi konusuna doğal, samimi ve akıcı tek bir kapanış cümlesi olarak yedir.`
      : "",
  ].filter(Boolean).join("\n");

  return `${brandOrContentSection}

VİDEO VE SAHNE BAĞLAMI:
${contextLines.join("\n")}

ANLATIM YAKLAŞIMI: ${TONE_DIRECTIVES[input.toneStyle] || TONE_DIRECTIVES.hook_info}
${engagementSection}

GÖREV KURALLARI:
${taskRules.join("\n")}

Sadece geçerli JSON döndür:
{
${jsonShapeParts.join(",\n")}
}`;
}

export function sanitizeGeneratedStockScript(
  raw: {
    voiceoverText?: string;
    hookHeadline?: string;
    hookSubtitle?: string;
    socialDescription?: string;
    hashtags?: string[] | string;
  },
  flags: { autoHookHeadline: boolean; autoSocialCaption: boolean; wordBudget?: number; visualSummary?: string }
): GeneratedStockScriptResult {
  const voiceoverText = cleanTextForTts(String(raw.voiceoverText || ""));
  if (!voiceoverText) {
    throw new Error("AI seslendirme metni üretemedi.");
  }

  const cleanLine = (val: unknown) =>
    typeof val === "string" ? val.replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim() : "";

  let hashtags: string[] | undefined;
  if (flags.autoSocialCaption) {
    const rawList = Array.isArray(raw.hashtags)
      ? raw.hashtags
      : typeof raw.hashtags === "string"
        ? raw.hashtags.split(/[\s,]+/)
        : [];
    const seen = new Set<string>();
    const normalized: string[] = [];
    for (const item of rawList) {
      const clean = String(item || "").trim().replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
      if (!clean) continue;
      const tag = `#${clean}`;
      const lower = tag.toLocaleLowerCase("tr-TR");
      if (!seen.has(lower)) {
        seen.add(lower);
        normalized.push(tag);
      }
    }
    hashtags = normalized.slice(0, 8);
  }

  return {
    voiceoverText,
    hookHeadline: flags.autoHookHeadline ? cleanLine(raw.hookHeadline) || undefined : undefined,
    hookSubtitle: flags.autoHookHeadline ? cleanLine(raw.hookSubtitle) || undefined : undefined,
    socialDescription: flags.autoSocialCaption ? cleanLine(raw.socialDescription) || undefined : undefined,
    hashtags: flags.autoSocialCaption ? hashtags : undefined,
    visualSummary: flags.visualSummary,
    wordBudget: flags.wordBudget ?? 30,
  };
}

export interface GenerateStockScriptForVideoInput {
  projectId: string;
  stockVideoId: string;
  durationSeconds?: number;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  voiceSpeed?: number;
  toneStyle?: StockScriptToneStyle;
  userHint?: string;
  existingHeadline?: string;
  existingSubtitle?: string;
  autoHookHeadline?: boolean;
  autoSocialCaption?: boolean;
  includeBrandCta?: boolean;
  engagementGoal?: StockEngagementGoal;
  hookFormula?: StockHookFormula;
  commentTriggerEnabled?: boolean;
  commentCtaIndex?: number;
  useVisionAnalysis?: boolean;
  preloadedLocalPath?: string;
  preloadedDurationSeconds?: number;
}

export function shouldRunAutoScriptOnRender(opts: {
  autoAiScript?: boolean;
  voiceoverText?: string;
  headline?: string;
  socialCaption?: string;
  autoHookHeadline?: boolean;
  autoSocialCaption?: boolean;
}): boolean {
  if (!opts.autoAiScript) return false;
  if (!opts.voiceoverText?.trim()) return true;
  if (opts.autoHookHeadline !== false && !opts.headline?.trim()) return true;
  if (opts.autoSocialCaption !== false && !opts.socialCaption?.trim()) return true;
  return false;
}

export async function generateStockScriptForVideo(
  input: GenerateStockScriptForVideoInput
): Promise<GeneratedStockScriptResult> {
  const { DatabaseSync } = await import("node:sqlite");
  const { getDatabase } = await import("./database.ts");
  const { completeText, parseJsonResponse } = await import("./cliproxy-text.ts");
  const { ensureCachedVideo } = await import("./google-drive.ts");

  const db = getDatabase();
  const projectRow = db
    .prepare("SELECT name, brand_json, brand_concept_json FROM projects WHERE id = ?")
    .get(input.projectId) as { name?: string; brand_json?: string; brand_concept_json?: string } | undefined;

  if (!projectRow) {
    throw new Error("Proje bulunamadı.");
  }

  let brand: Record<string, string> = {};
  let brandConcept: Partial<BrandConcept> = {};
  try {
    brand = JSON.parse(projectRow.brand_json || "{}") as Record<string, string>;
    if (!brand.brandName && projectRow.name) brand.brandName = projectRow.name;
  } catch {}
  try {
    brandConcept = JSON.parse(projectRow.brand_concept_json || "{}") as Partial<BrandConcept>;
  } catch {}

  let videoName = "Stok Video";
  let durationSeconds =
    typeof input.preloadedDurationSeconds === "number" && input.preloadedDurationSeconds > 0
      ? input.preloadedDurationSeconds
      : typeof input.durationSeconds === "number" && input.durationSeconds > 0
        ? input.durationSeconds
        : 15;
  let driveFileId = "";
  let localVideoPath = input.preloadedLocalPath || "";
  let parsedMeta: Record<string, unknown> = {};

  if (input.stockVideoId.startsWith("studio_merge_")) {
    const mergeId = input.stockVideoId.replace("studio_merge_", "");
    const studioDbPath = "/opt/data/sinematik-studio/data/huobao.sqlite3";
    if (fs.existsSync(studioDbPath)) {
      const sdb = new DatabaseSync(studioDbPath, { readOnly: true });
      const mRow = sdb
        .prepare(
          `SELECT m.title, m.merged_url, m.duration, e.episode_number, d.title as drama_title
           FROM video_merges m
           JOIN episodes e ON m.episode_id = e.id
           JOIN dramas d ON m.drama_id = d.id
           WHERE m.id = ? AND m.status = 'completed'`
        )
        .get(mergeId) as { title?: string; merged_url?: string; duration?: number; episode_number?: number; drama_title?: string } | undefined;
      sdb.close();
      if (mRow) {
        videoName = `${mRow.drama_title || "Sinematik"} - Bölüm ${mRow.episode_number || 1}`;
        if (!input.preloadedDurationSeconds && !input.durationSeconds && mRow.duration) {
          durationSeconds = Number(mRow.duration);
        }
        if (!localVideoPath && mRow.merged_url) {
          const abs = path.join("/opt/data/sinematik-studio/data", mRow.merged_url);
          if (fs.existsSync(/*turbopackIgnore: true*/ abs)) localVideoPath = abs;
        }
      }
    }
  } else {
    const stockRow = db
      .prepare("SELECT name, drive_file_id, duration_seconds, local_path, metadata_json FROM stock_videos WHERE project_id = ? AND (id = ? OR drive_file_id = ?)")
      .get(input.projectId, input.stockVideoId, input.stockVideoId) as {
      name: string;
      drive_file_id: string;
      duration_seconds?: number;
      local_path?: string;
      metadata_json?: string;
    } | undefined;

    if (!stockRow) {
      throw new Error("Stok video bulunamadı.");
    }
    videoName = stockRow.name;
    driveFileId = stockRow.drive_file_id;
    if (!input.preloadedDurationSeconds && !input.durationSeconds && stockRow.duration_seconds) {
      durationSeconds = stockRow.duration_seconds;
    }
    if (!localVideoPath && stockRow.local_path && fs.existsSync(/*turbopackIgnore: true*/ stockRow.local_path)) {
      localVideoPath = stockRow.local_path;
    }
    try {
      parsedMeta = JSON.parse(stockRow.metadata_json || "{}") as Record<string, unknown>;
    } catch {}
  }

  let visualSummary = "";
  if (input.useVisionAnalysis) {
    try {
      if (!localVideoPath && driveFileId) {
        localVideoPath = (await ensureCachedVideo(driveFileId, input.projectId)).localPath;
      }
      if (localVideoPath && fs.existsSync(/*turbopackIgnore: true*/ localVideoPath)) {
        visualSummary = await analyzeStockVideoKeyframes({
          localVideoPath,
          durationSeconds,
          trimStartSeconds: input.trimStartSeconds,
          trimEndSeconds: input.trimEndSeconds,
        });
      }
    } catch {
      visualSummary = "";
    }
  }

  const voiceSpeed =
    typeof input.voiceSpeed === "number" && input.voiceSpeed >= 0.5 && input.voiceSpeed <= 2.0 ? input.voiceSpeed : 1.0;
  const autoHookHeadline = input.autoHookHeadline !== false;
  const autoSocialCaption = input.autoSocialCaption !== false;
  const includeBrandCta = input.includeBrandCta === true;
  const engagementGoal: StockEngagementGoal = ["balanced", "comments", "saves", "shares"].includes(input.engagementGoal || "")
    ? (input.engagementGoal as StockEngagementGoal)
    : "comments";
  const hookFormula: StockHookFormula = ["auto", "negative_curiosity", "contrarian", "result_first"].includes(input.hookFormula || "")
    ? (input.hookFormula as StockHookFormula)
    : "auto";
  const commentTriggerEnabled = input.commentTriggerEnabled !== false;
  const commentCtaIndex =
    typeof input.commentCtaIndex === "number" && Number.isFinite(input.commentCtaIndex)
      ? Math.abs(Math.floor(input.commentCtaIndex)) % STOCK_COMMENT_CTA_PATTERNS.length
      : engagementGoal === "comments" || commentTriggerEnabled
        ? consumeNextCommentCtaIndex(db, input.projectId)
        : 0;
  const selectedCommentPattern = STOCK_COMMENT_CTA_PATTERNS[commentCtaIndex];
  const toneStyle: StockScriptToneStyle = ["hook_info", "problem_solution", "story", "punchy_cta"].includes(input.toneStyle || "")
    ? (input.toneStyle as StockScriptToneStyle)
    : "hook_info";

  const prompt = buildStockScriptPrompt({
    brand,
    brandConcept,
    videoName,
    videoMeta: {
      rawTitle: typeof parsedMeta.title === "string" ? parsedMeta.title : typeof parsedMeta.rawTitle === "string" ? parsedMeta.rawTitle : undefined,
      rawDescription: typeof parsedMeta.description === "string" ? parsedMeta.description : typeof parsedMeta.rawDescription === "string" ? parsedMeta.rawDescription : undefined,
      keywords: Array.isArray(parsedMeta.keywords) ? (parsedMeta.keywords as string[]) : undefined,
    },
    existingHeadline: input.existingHeadline,
    existingSubtitle: input.existingSubtitle,
    userHint: input.userHint,
    visualSummary,
    durationSeconds,
    voiceSpeed,
    toneStyle,
    autoHookHeadline,
    autoSocialCaption,
    includeBrandCta,
    engagementGoal,
    hookFormula,
    commentTriggerEnabled,
    commentCtaIndex,
  });

  const { content } = await completeText(
    "Sen dikey sosyal medya videoları (Reels, TikTok, Shorts) için yüksek etkileşimli Türkçe dış ses senaryosu, kanca başlık ve paylaşım açıklaması üreten kıdemli kreatif direktörsün. Yalnızca geçerli JSON döndür.",
    prompt,
    { temperature: 0.65, maxTokens: 1200 }
  );
  const parsed = parseJsonResponse<{
    voiceoverText?: string;
    hookHeadline?: string;
    hookSubtitle?: string;
    socialDescription?: string;
    hashtags?: string[] | string;
  }>(content);

  const sanitized = sanitizeGeneratedStockScript(parsed, {
    autoHookHeadline,
    autoSocialCaption,
    wordBudget: recommendedWordBudget(durationSeconds, voiceSpeed),
    visualSummary: visualSummary || undefined,
  });

  return {
    ...sanitized,
    commentCtaType: engagementGoal === "comments" || commentTriggerEnabled ? selectedCommentPattern?.id : undefined,
  };
}

export async function analyzeStockVideoKeyframes(options: {
  localVideoPath: string;
  durationSeconds: number;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
}): Promise<string> {
  const { getDatabase } = await import("./database.ts");
  const { decryptSecret } = await import("./secrets.ts");

  const db = getDatabase();
  const provider = db
    .prepare("SELECT base_url, encrypted_api_key, text_model FROM ai_provider_configs WHERE provider = 'cliproxy' AND enabled = 1")
    .get() as { base_url?: string; encrypted_api_key?: string; text_model?: string } | undefined;

  if (!provider?.base_url || !provider.encrypted_api_key || !provider.text_model) {
    return "";
  }

  const apiKey = decryptSecret(provider.encrypted_api_key);
  const baseUrl = provider.base_url.replace(/\/+$/, "");
  const start = Math.max(0, options.trimStartSeconds || 0);
  const usableDur = Math.max(1, options.durationSeconds - start - Math.max(0, options.trimEndSeconds || 0));
  const stamps = [0.15, 0.5, 0.85].map((r) => Number((start + usableDur * r).toFixed(2)));

  const tempDir = path.join(process.cwd(), ".data", "temp-renders", `vis-${crypto.randomUUID()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const ffmpegBin = ["/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"].find((p) => fs.existsSync(p)) || "ffmpeg";
    const imageParts: Array<{ type: "image_url"; image_url: { url: string } }> = [];
    for (let i = 0; i < stamps.length; i++) {
      const framePath = path.join(tempDir, `f_${i}.jpg`);
      await execFileAsync(
        ffmpegBin,
        ["-y", "-ss", String(stamps[i]), "-i", options.localVideoPath, "-vframes", "1", "-vf", "scale=480:-1", "-q:v", "5", framePath],
        { timeout: 15_000 }
      ).catch(() => null);
      if (fs.existsSync(framePath)) {
        const b64 = fs.readFileSync(framePath).toString("base64");
        imageParts.push({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } });
      }
    }
    if (!imageParts.length) return "";

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: provider.text_model,
        temperature: 0.2,
        max_tokens: 220,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Bu 3 video karesinde ne görünüyor? Ortam, nesneler ve eylemi Türkçe olarak en fazla 2 kısa cümleyle özetle.",
              },
              ...imageParts,
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });

    if (!response.ok) return "";
    const json = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return (json.choices?.[0]?.message?.content || "").replace(/\s+/g, " ").trim();
  } catch {
    return "";
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
