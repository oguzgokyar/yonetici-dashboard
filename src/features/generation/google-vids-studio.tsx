"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { WandSparkles, Sparkles, Trash2, RefreshCw, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { googleVidsFailureNotification } from "@/lib/google-vids-job-notification";

// Modüler Tipler ve Alt Bileşenler
import {
  VISUAL_MOOD_OPTIONS,
  ensureVisualAnchors,
  type VisualMoodOption,
  type NarrativeModeOption,
  type StoryboardResponse,
  type RenderedVideo,
  type PoolAccount,
  type ActiveJob,
  type CaptionStyleOption,
  type CaptionColorOption,
  type VoiceActorOption,
  type VoiceSpeedOption,
  type VoiceEmotionOption,
  type MusicDuckingOption,
  type MusicMoodOption,
  type AudioProductionSettings,
} from "./google-vids/types";
import { VidsBriefForm } from "./google-vids/components/vids-brief-form";
import { MAX_SCENES, clampSceneSeconds } from "./google-vids/scene-timing";
import { VidsStoryboardDeck } from "./google-vids/components/vids-storyboard-deck";
import { VidsActiveJobBanner } from "./google-vids/components/vids-active-job-banner";
import { VidsVideoGallery } from "./google-vids/components/vids-video-gallery";

export function GoogleVidsStudio({ projectId }: { projectId: string }) {
  // Form Durumları
  const [topic, setTopic] = useState("");
  const [visualMood, setVisualMood] = useState<VisualMoodOption["key"]>("cinematic_photoreal");
  // Kesin sahne planı (sn). Varsayılan 12 sn = 3 × 4 sn
  const [sceneDurations, setSceneDurations] = useState<number[]>([4, 4, 4]);
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "16:9" | "1:1">("9:16");
  const [narrativeMode, setNarrativeMode] = useState<NarrativeModeOption>("diy_asmr");
  const [includeMusic, setIncludeMusic] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState("auto");

  // Senaryo & İş Akışı
  const [storyboard, setStoryboard] = useState<StoryboardResponse | null>(null);
  const [engine, setEngine] = useState<"vids" | "flow">("flow");
  const [isControlsCollapsed, setIsControlsCollapsed] = useState(false);
  const [revisionNote, setRevisionNote] = useState("");
  const [message, setMessage] = useState("");

  // Ses, Müzik & Altyazı Ayarları
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleOption>("tiktok");
  const [captionColor, setCaptionColor] = useState<CaptionColorOption>("yellow");
  const [voiceActor, setVoiceActor] = useState<VoiceActorOption>("gemini_actor");
  const [voiceSpeed, setVoiceSpeed] = useState<VoiceSpeedOption>(1.0);
  const [voiceEmotion, setVoiceEmotion] = useState<VoiceEmotionOption>("auto");
  const [musicDucking, setMusicDucking] = useState<MusicDuckingOption>("-18dB");
  const [musicMood, setMusicMood] = useState<MusicMoodOption>("dynamic_maker");

  // Yükleme & İşlem Durumları
  const [planning, setPlanning] = useState(false);
  const [revising, setRevising] = useState(false);
  const [enqueueing, setEnqueueing] = useState(false);
  const [activeAnchorGenerations, setActiveAnchorGenerations] = useState<Record<string, boolean>>({});
  const [rerollingIndex, setRerollingIndex] = useState<number | null>(null);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Havuz & Kuyruk
  const [accountsPool, setAccountsPool] = useState<PoolAccount[]>([]);
  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null);
  const [dismissedErrorId, setDismissedErrorId] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem(`google_vids_dismissed_err_${projectId}`);
      } catch {}
    }
    return null;
  });
  const dismissedErrorIdRef = useRef<string | null>(dismissedErrorId);

  const [lastErrorJob, setLastErrorJob] = useState<{
    id?: string;
    error?: string;
    title: string;
    message?: string;
  } | null>(null);
  const [videos, setVideos] = useState<RenderedVideo[]>([]);

  // LocalStorage Kalıcılığı & Sinematik Stüdyo Çakışma Filtresi
  useEffect(() => {
    try {
      const savedState = localStorage.getItem(`google_vids_form_${projectId}`);
      if (savedState) {
        const parsed = JSON.parse(savedState);
        if (parsed.topic && !topic) setTopic(parsed.topic);
        if (parsed.visualMood) setVisualMood(parsed.visualMood);
        if (Array.isArray(parsed.sceneDurations) && parsed.sceneDurations.length) {
          setSceneDurations(parsed.sceneDurations.map((d: unknown) => Math.round(Number(d)) || 4));
        }
        if (parsed.aspectRatio) setAspectRatio(parsed.aspectRatio);
        if (parsed.narrativeMode) setNarrativeMode(parsed.narrativeMode);
        if (typeof parsed.includeMusic === "boolean") setIncludeMusic(parsed.includeMusic);

        // Sinematik Stüdyo'dan kalan eski taslakları tespit et ve otomatik temizle
        if (parsed.storyboard) {
          const isSinematik = Boolean(
            parsed.storyboard.origin === "sinematik_studio" ||
            parsed.storyboard.isSceneClip ||
            (parsed.storyboard.title &&
              (parsed.storyboard.title.includes("Klip:") ||
                parsed.storyboard.title.includes("Bölüm") ||
                parsed.storyboard.title.includes("Dizi") ||
                parsed.storyboard.title.includes("Karamurat")))
          );
          if (isSinematik) {
            localStorage.removeItem(`google_vids_form_${projectId}`);
          } else if (!storyboard) {
            setStoryboard(ensureVisualAnchors(parsed.storyboard, parsed.topic));
          }
        }
      }
    } catch {}

    function handlePrefill(e: Event) {
      const customEvent = e as CustomEvent<{ topic?: string }>;
      if (customEvent.detail?.topic) {
        setTopic(customEvent.detail.topic);
        setMessage("Seçilen içerik fikri video konusu olarak yüklendi.");
        try { window.scrollTo({ top: 100, behavior: "smooth" }); } catch {}
      }
    }
    window.addEventListener("google-vids-prefill", handlePrefill);
    return () => window.removeEventListener("google-vids-prefill", handlePrefill);
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Form Değişikliklerini LocalStorage'a Kaydet
  useEffect(() => {
    try {
      if (topic || storyboard) {
        const cleanStoryboard = storyboard?.isSceneClip ? undefined : storyboard;
        localStorage.setItem(
          `google_vids_form_${projectId}`,
          JSON.stringify({
            topic,
            visualMood,
            sceneDurations,
            aspectRatio,
            narrativeMode,
            includeMusic,
            storyboard: cleanStoryboard,
          })
        );
      }
    } catch {}
  }, [projectId, topic, visualMood, sceneDurations, aspectRatio, narrativeMode, includeMusic, storyboard]);

  // Video Galerisini Yükle
  const loadVideos = useCallback(async () => {
    setLoadingVideos(true);
    try {
      const res = await fetch(`/api/videos?projectId=${encodeURIComponent(projectId)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as { ok: boolean; videos?: RenderedVideo[] };
      if (data.ok && data.videos) {
        setVideos(data.videos.filter((v) => v.isGoogleVids));
      }
    } catch {
      // ignore
    } finally {
      setLoadingVideos(false);
    }
  }, [projectId]);

  // Aktif Google Vids İşlerini Sorgula (İzole Edilmiş & Hafifletilmiş Sorgu)
  const prevActiveJobIdRef = useRef<string | null>(null);
  const pollActiveJobs = useCallback(async () => {
    try {
      // origin=marka_motoru parametresi ile Sinematik Stüdyo dizi işleri filtrelenir
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/google-vids?origin=marka_motoru`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (data.accounts && Array.isArray(data.accounts)) {
          setAccountsPool(data.accounts as PoolAccount[]);
        }
        if (data.activeJob) {
          prevActiveJobIdRef.current = data.activeJob.id;
          setActiveJob(data.activeJob);
          setLastErrorJob(null);
          // Yalnızca Marka Motoru'na ait aktif iş varsa ve ekranda senaryo boşsa geri yükle
          if (
            data.activeJob.request?.scenes &&
            !storyboard &&
            data.activeJob.request?.origin !== "sinematik_studio"
          ) {
            setStoryboard({
              title: data.activeJob.request.title || data.activeJob.prompt,
              narrativeTr: data.activeJob.request.narrativeTr || "",
              totalDurationSeconds: data.activeJob.request.durationSeconds || 30,
              visualMood: data.activeJob.request.visualMood || "cinematic_photoreal",
              aspectRatio: data.activeJob.request.aspectRatio || "9:16",
              characterAnchor: data.activeJob.request.characterAnchor,
              visualAnchors: data.activeJob.request.visualAnchors,
              scenes: data.activeJob.request.scenes || [],
            });
            if (data.activeJob.request.topic) setTopic(data.activeJob.request.topic);
          }
        } else {
          if (prevActiveJobIdRef.current) {
            prevActiveJobIdRef.current = null;
            void loadVideos();
          }
          setActiveJob(null);
          const failed = googleVidsFailureNotification(data.jobs || []);
          if (failed && failed.id !== dismissedErrorIdRef.current) {
            setLastErrorJob(failed);
          } else {
            setLastErrorJob(null);
          }
        }
      }
    } catch {}
  }, [projectId, storyboard, loadVideos]);

  useEffect(() => {
    void pollActiveJobs();
    const interval = setInterval(() => {
      void pollActiveJobs();
    }, 4000);
    return () => clearInterval(interval);
  }, [pollActiveJobs]);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  // Form & Sahne Planını Temizle
  function handleClearStoryboard() {
    setStoryboard(null);
    setActiveJob(null);
    setTopic("");
    setRevisionNote("");
    setMessage("Senaryo taslağı ve tuval başarıyla temizlendi.");
    try {
      localStorage.removeItem(`google_vids_form_${projectId}`);
    } catch {}
  }

  // Senaryo & Sahne Planı Oluştur / Revize Et
  async function handleGenerateStoryboard(isRevision = false) {
    if (!topic.trim() && !isRevision) {
      setMessage("Lütfen oluşturmak istediğiniz video için bir konu veya hikaye girin.");
      return;
    }
    if (isRevision && !revisionNote.trim()) {
      setMessage("Lütfen güncellemek istediğiniz sahne/kurgu notunu yazın.");
      return;
    }

    if (!isRevision) {
      // Yeni senaryo istendiğinde önceki işin videolarını ekrandan temizle
      setActiveJob(null);
    }

    if (isRevision) setRevising(true);
    else setPlanning(true);

    setMessage(
      isRevision
        ? "visual-skills yönetmeni geri bildiriminize göre sahneleri revize ediyor..."
        : "visual-skills yönetmeni sahne sayısını, süreyi ve sinematik promptları kurguluyor..."
    );

    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/google-vids/storyboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: topic.trim(),
          visualMood,
          // Revizyonda senaryodaki (kullanıcının düzenlediği) sahne planı korunur
          sceneDurations:
            isRevision && storyboard?.scenes?.length
              ? storyboard.scenes.map((s) => s.durationSeconds)
              : sceneDurations,
          engine,
          aspectRatio,
          narrativeMode,
          includeMusic,
          revisionFeedback: isRevision ? revisionNote.trim() : undefined,
          currentStoryboard: isRevision ? storyboard : undefined,
        }),
      });
      const body = (await res.json()) as {
        ok: boolean;
        message?: string;
        storyboard?: StoryboardResponse;
      };
      if (!res.ok || !body.ok || !body.storyboard) {
        throw new Error(body.message || "Senaryo oluşturulamadı.");
      }

      const enriched = ensureVisualAnchors(body.storyboard, topic);
      setStoryboard(enriched);
      if (isRevision) setRevisionNote("");
      setMessage(
        `Senaryo hazır: ${body.storyboard.scenes.length} sahne, toplam ${body.storyboard.totalDurationSeconds} sn. İnceleyip onaylayabilirsiniz.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Senaryo planlanırken hata oluştu.");
    } finally {
      setPlanning(false);
      setRevising(false);
    }
  }

  // 3 Boyutlu Referans Görsel Üretimi (Kişi • Mekan • Obje)
  async function handleGenerateVisualAnchor(type: "person" | "location" | "object") {
    if (!storyboard) return;
    if (activeAnchorGenerations[type]) return;

    const currentSb = ensureVisualAnchors(storyboard, topic);
    const targetAnchor = currentSb.visualAnchors![type]!;
    const label = type === "person" ? "Kişi" : type === "location" ? "Mekan" : "Maket/Obje";

    setActiveAnchorGenerations((prev) => ({ ...prev, [type]: true }));
    setMessage(`${label} referans görseli üretiliyor...`);

    const targetMoodKey = currentSb.visualMood || visualMood;
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/google-vids/generate-anchor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          anchorType: type,
          name: targetAnchor.name,
          descriptionTr: targetAnchor.descriptionTr,
          visualPromptEn: targetAnchor.visualPromptEn,
          visualMood: targetMoodKey,
          aspectRatio: type === "location" ? "16:9" : "1:1",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || `${label} görseli üretilemedi.`);

      // Functional state update: Preserves all concurrent and existing anchor images!
      setStoryboard((prevStoryboard) => {
        if (!prevStoryboard) return prevStoryboard;
        const base = ensureVisualAnchors(prevStoryboard, topic);
        const existingAnchors = base.visualAnchors || {};
        const updatedAnchor = {
          ...(existingAnchors[type] || targetAnchor),
          imageUrl: data.imageUrl,
        };

        return {
          ...base,
          visualAnchors: {
            ...existingAnchors,
            [type]: updatedAnchor,
          },
          characterAnchor:
            type === "person"
              ? {
                  name: updatedAnchor.name || "Karakter",
                  archetypeTr: updatedAnchor.descriptionTr || "",
                  masterVisualPromptEn: updatedAnchor.visualPromptEn || "",
                  fixedTraitsEn: updatedAnchor.visualPromptEn || "",
                  referenceImageUrl: data.imageUrl,
                }
              : base.characterAnchor,
        };
      });

      setMessage(`${label} referans görseli başarıyla oluşturuldu!`);
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : `${label} görseli üretilemedi.`);
    } finally {
      setActiveAnchorGenerations((prev) => {
        const next = { ...prev };
        delete next[type];
        return next;
      });
    }
  }

  // 3 Referansı da Aynı Anda Paralel Üret
  async function handleGenerateAllVisualAnchors() {
    if (!storyboard) return;
    setMessage("3 referans görseli (Kişi, Mekan, Maket) aynı anda üretiliyor...");
    await Promise.allSettled([
      handleGenerateVisualAnchor("person"),
      handleGenerateVisualAnchor("location"),
      handleGenerateVisualAnchor("object"),
    ]);
  }

  // Kendi Fotoğrafını Yükleme (Upload)
  async function handleUploadVisualAnchor(type: "person" | "location" | "object", file: File) {
    if (!storyboard) return;
    const currentSb = ensureVisualAnchors(storyboard, topic);
    const targetAnchor = currentSb.visualAnchors![type]!;
    const label = type === "person" ? "Kişi" : type === "location" ? "Mekan" : "Maket/Obje";

    setActiveAnchorGenerations((prev) => ({ ...prev, [type]: true }));
    setMessage(`${label} görseli yükleniyor...`);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("anchorType", type);
      formData.append("name", targetAnchor.name || `${label} Referansı`);

      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/google-vids/generate-anchor`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || `${label} görseli yüklenemedi.`);

      // Functional state update: Preserves all other anchor images!
      setStoryboard((prevStoryboard) => {
        if (!prevStoryboard) return prevStoryboard;
        const base = ensureVisualAnchors(prevStoryboard, topic);
        const existingAnchors = base.visualAnchors || {};
        const updatedAnchor = {
          ...(existingAnchors[type] || targetAnchor),
          imageUrl: data.imageUrl,
        };

        return {
          ...base,
          visualAnchors: {
            ...existingAnchors,
            [type]: updatedAnchor,
          },
          characterAnchor:
            type === "person"
              ? {
                  name: updatedAnchor.name || "Karakter",
                  archetypeTr: updatedAnchor.descriptionTr || "",
                  masterVisualPromptEn: updatedAnchor.visualPromptEn || "",
                  fixedTraitsEn: updatedAnchor.visualPromptEn || "",
                  referenceImageUrl: data.imageUrl,
                }
              : base.characterAnchor,
        };
      });

      setMessage(`${label} görseli başarıyla yüklendi!`);
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : `${label} görseli yüklenirken hata oluştu.`);
    } finally {
      setActiveAnchorGenerations((prev) => {
        const next = { ...prev };
        delete next[type];
        return next;
      });
    }
  }

  // Tekil Sahne Yenileme (Re-roll)
  async function handleRerollScene(sceneIndex: number) {
    if (!storyboard) return;
    setRerollingIndex(sceneIndex);
    setMessage(`Sahne ${sceneIndex} visual-skills dramaturji kurallarıyla yeniden kurgulanıyor...`);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/google-vids/reroll-scene`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic,
          sceneIndex,
          currentStoryboard: storyboard,
          visualMood,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Sahne yenilenemedi.");

      const updatedScenes = storyboard.scenes.map((s) =>
        s.sceneIndex === sceneIndex ? data.scene : s
      );
      setStoryboard({ ...storyboard, scenes: updatedScenes });
      setMessage(`Sahne ${sceneIndex} başarıyla yenilendi!`);
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : "Sahne yenilenirken hata oluştu.");
    } finally {
      setRerollingIndex(null);
    }
  }

  // Sahne Promptu Güncelleme
  function handleUpdateScenePrompt(
    index: number,
    field: "promptEn" | "summaryTr" | "voiceoverTr" | "dialogueTr" | "onScreenTextTr",
    value: string
  ) {
    if (!storyboard) return;
    const nextScenes = storyboard.scenes.map((s, idx) =>
      idx === index ? { ...s, [field]: value } : s
    );
    setStoryboard({ ...storyboard, scenes: nextScenes });
  }

  // Sahne Süresi Güncelleme (motor sınırı: Flow 3–15, Vids 3–10)
  function applyScenes(nextScenes: StoryboardResponse["scenes"]) {
    if (!storyboard) return;
    const renumbered = nextScenes.map((s, i) => ({ ...s, sceneIndex: i + 1 }));
    setStoryboard({
      ...storyboard,
      scenes: renumbered,
      totalDurationSeconds: renumbered.reduce((sum, s) => sum + s.durationSeconds, 0),
    });
    setSceneDurations(renumbered.map((s) => s.durationSeconds));
  }

  function handleUpdateSceneDuration(index: number, duration: number) {
    if (!storyboard) return;
    const dur = clampSceneSeconds(engine, duration);
    applyScenes(storyboard.scenes.map((s, idx) => (idx === index ? { ...s, durationSeconds: dur } : s)));
  }

  // Sahne ekle: seçili sahnenin kopyası hemen arkasına (içerik "yeniden kurgula" ile değiştirilebilir)
  function handleAddScene(afterIndex: number) {
    if (!storyboard || storyboard.scenes.length >= MAX_SCENES) return;
    const src = storyboard.scenes[afterIndex] ?? storyboard.scenes[storyboard.scenes.length - 1];
    const copy = { ...src, durationSeconds: clampSceneSeconds(engine, src.durationSeconds) };
    const next = [...storyboard.scenes];
    next.splice(afterIndex + 1, 0, copy);
    applyScenes(next);
  }

  function handleRemoveScene(index: number) {
    if (!storyboard || storyboard.scenes.length <= 1) return;
    applyScenes(storyboard.scenes.filter((_, i) => i !== index));
  }

  // Müzik Promptu Güncelleme
  function handleUpdateMusicPrompt(value: string) {
    if (!storyboard?.musicSpec) return;
    setStoryboard({
      ...storyboard,
      musicSpec: {
        ...storyboard.musicSpec,
        musicPromptEn: value,
      },
    });
  }

  // Üretimi Onayla ve Kuyruğa Ekle
  async function handleConfirmAndEnqueue() {
    if (!storyboard || !storyboard.scenes.length) {
      setMessage("Önce senaryo ve sahne planını oluşturun.");
      return;
    }

    setEnqueueing(true);
    setMessage(
      engine === "flow"
        ? "Google Flow (Veo/Omni) video üretimi merkezi FIFO sırasına ekleniyor..."
        : "Google Vids video üretimi merkezi FIFO sırasına ekleniyor..."
    );

    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/google-vids`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: "marka_motoru",
          topic: topic.trim(),
          engine,
          storyboard,
          audioSettings: {
            captionStyle,
            captionColor,
            voiceActor,
            voiceSpeed,
            voiceEmotion,
            musicDucking,
            musicMood,
          },
          preferredAccountId: selectedAccountId === "auto" ? undefined : selectedAccountId,
        }),
      });
      const body = (await res.json()) as { ok: boolean; jobId?: string; message?: string };
      if (!res.ok || !body.ok) {
        throw new Error(body.message || "Kuyruğa eklenemedi.");
      }

      setMessage("Video üretim sırasına eklendi! Sağ üstteki Üretim Kuyruğu çekmecesinden canlı takip edebilirsiniz.");
      window.dispatchEvent(
        new CustomEvent("production-queue-updated", { detail: { openDrawer: true } })
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Sıraya eklenirken hata oluştu.");
    } finally {
      setEnqueueing(false);
    }
  }

  // Videodan Senaryoyu Düzenleme Paneline Çağır
  function handleEditVideo(video: RenderedVideo) {
    if (!video.storyboard) {
      setMessage("Bu videonun senaryo detayları bulunamadı.");
      return;
    }
    const topicText = video.topic || video.sourceTopic || video.storyboard.title || "";
    const sb = ensureVisualAnchors(video.storyboard, topicText);
    setStoryboard(sb);
    if (topicText) {
      setTopic(topicText);
    }
    if (sb.visualMood) setVisualMood(sb.visualMood);
    if (sb.aspectRatio) setAspectRatio(sb.aspectRatio);
    if (sb.narrativeMode) setNarrativeMode(sb.narrativeMode);
    if (sb.scenes?.length) setSceneDurations(sb.scenes.map((s) => Math.round(Number(s.durationSeconds)) || 4));
    setIncludeMusic(Boolean(sb.musicSpec));
    setMessage(`"${video.title || "Video"}" senaryosu düzenleme paneline yüklendi.`);
    try { window.scrollTo({ top: 120, behavior: "smooth" }); } catch {}
  }

  // Video Silme
  async function handleDeleteVideo(id: string) {
    if (!window.confirm("Bu videoyu kalıcı olarak silmek istediğinize emin misiniz?")) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/videos/${id}`, { method: "DELETE" });
      if (res.ok) {
        setVideos((prev) => prev.filter((v) => v.id !== id));
      }
    } catch {
      // ignore
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="generation-studio" style={{ display: "grid", gridTemplateColumns: isControlsCollapsed ? "48px 1fr" : "380px 1fr", gap: "20px", transition: "grid-template-columns 0.2s ease" }}>
      {/* Sol Kontrol Paneli */}
      {isControlsCollapsed ? (
        <aside style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "12px", padding: "12px 6px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px" }}>
          <button
            type="button"
            onClick={() => setIsControlsCollapsed(false)}
            style={{ background: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "8px", cursor: "pointer", color: "#334155" }}
            title="Form ve Ayarlar Panelini Aç"
          >
            <PanelLeftOpen size={18} />
          </button>
          <span style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", fontSize: "11px", fontWeight: 700, color: "#64748b", letterSpacing: "1px" }}>
            AYARLAR
          </span>
        </aside>
      ) : (
        <section className="generation-controls">
          <div className="generation-control-header">
            <div>
              <span>YAPAY ZEKÂ VİDEO STÜDYOSU</span>
              <h2>AI Sinematik Video</h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              {storyboard && (
                <button
                  type="button"
                  onClick={() => setIsControlsCollapsed(true)}
                  style={{ background: "transparent", border: "none", color: "#64748b", cursor: "pointer", padding: "4px" }}
                  title="Panelı Daralt (Geniş Ekran Modu)"
                >
                  <PanelLeftClose size={18} />
                </button>
              )}
              <WandSparkles size={20} color="#6366f1" />
            </div>
          </div>

          {/* Sinematik Yönetmen Rozeti & Havuz Bilgisi */}
          <div className="brand-concept-status">
            <span style={{ background: "#612bd3" }}>
              <Sparkles size={13} />
            </span>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>Sinematik Yönetmen &amp; Hesaplar</strong>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    color: accountsPool.some((a) => a.quota_status === "available" && a.is_active !== 0)
                      ? "#15803d"
                      : "#b91c1c",
                    background: "#f8fafc",
                    padding: "2px 8px",
                    borderRadius: "99px",
                    border: "1px solid #e2e8f0",
                  }}
                >
                  {accountsPool.filter((a) => a.quota_status === "available" && a.is_active !== 0).length}/
                  {accountsPool.filter((a) => a.is_active !== 0).length || accountsPool.length || 2} Hesap Aktif
                </span>
              </div>
              <small>
                Sahne sayısı ve kurgu ritmi visual-skills motoruyla belirlenir.
              </small>
            </div>
          </div>

        {/* Aktif İş & Hata Bannerı */}
        <VidsActiveJobBanner
          activeJob={activeJob}
          lastErrorJob={lastErrorJob}
          onClearError={() => {
            if (lastErrorJob?.id) {
              setDismissedErrorId(lastErrorJob.id);
              dismissedErrorIdRef.current = lastErrorJob.id;
              try {
                localStorage.setItem(`google_vids_dismissed_err_${projectId}`, lastErrorJob.id);
              } catch {}
            }
            setLastErrorJob(null);
          }}
        />

        {/* Brief & Parametre Formu */}
        <VidsBriefForm
          topic={topic}
          setTopic={setTopic}
          visualMood={visualMood}
          setVisualMood={setVisualMood}
          sceneDurations={sceneDurations}
          setSceneDurations={setSceneDurations}
          aspectRatio={aspectRatio}
          setAspectRatio={setAspectRatio}
          narrativeMode={narrativeMode}
          setNarrativeMode={setNarrativeMode}
          engine={engine}
          setEngine={setEngine}
          includeMusic={includeMusic}
          setIncludeMusic={setIncludeMusic}
          selectedAccountId={selectedAccountId}
          setSelectedAccountId={setSelectedAccountId}
          accountsPool={accountsPool}
          planning={planning}
          revising={revising}
          enqueueing={enqueueing}
          message={message}
          setMessage={setMessage}
          hasStoryboard={Boolean(storyboard)}
          onGenerateStoryboard={() => void handleGenerateStoryboard(false)}
          onClearStoryboard={handleClearStoryboard}
          captionStyle={captionStyle}
          setCaptionStyle={setCaptionStyle}
          captionColor={captionColor}
          setCaptionColor={setCaptionColor}
          voiceActor={voiceActor}
          setVoiceActor={setVoiceActor}
          voiceSpeed={voiceSpeed}
          setVoiceSpeed={setVoiceSpeed}
          voiceEmotion={voiceEmotion}
          setVoiceEmotion={setVoiceEmotion}
          musicDucking={musicDucking}
          setMusicDucking={setMusicDucking}
          musicMood={musicMood}
          setMusicMood={setMusicMood}
        />
      </section>
      )}

      {/* Sağ Panel: Senaryo & Sahne Planı */}
      <VidsStoryboardDeck
        storyboard={storyboard}
        visualMood={visualMood}
        narrativeMode={narrativeMode}
        message={message}
        activeAnchorGenerations={activeAnchorGenerations}
        onGenerateAllVisualAnchors={() => void handleGenerateAllVisualAnchors()}
        rerollingIndex={rerollingIndex}
        revising={revising}
        enqueueing={enqueueing}
        planning={planning}
        revisionNote={revisionNote}
        setRevisionNote={setRevisionNote}
        onGenerateCharacterImage={() => void handleGenerateVisualAnchor("person")}
        onGenerateVisualAnchor={(type) => void handleGenerateVisualAnchor(type)}
        onUploadVisualAnchor={(type, file) => void handleUploadVisualAnchor(type, file)}
        onRerollScene={(idx) => void handleRerollScene(idx)}
        onUpdateScenePrompt={handleUpdateScenePrompt}
        onUpdateSceneDuration={handleUpdateSceneDuration}
        onAddScene={handleAddScene}
        onRemoveScene={handleRemoveScene}
        engine={engine}
        onUpdateMusicPrompt={handleUpdateMusicPrompt}
        onGenerateRevision={() => void handleGenerateStoryboard(true)}
        onConfirmAndEnqueue={() => void handleConfirmAndEnqueue()}
        onClearStoryboard={handleClearStoryboard}
        projectId={projectId}
        activeJob={activeJob}
      />

      {/* Alt Bölüm: Tamamlanan Videolar Galerisi */}
      <VidsVideoGallery
        projectId={projectId}
        videos={videos}
        loadingVideos={loadingVideos}
        deletingId={deletingId}
        onRefresh={() => void loadVideos()}
        onEditVideo={handleEditVideo}
        onDeleteVideo={(id) => void handleDeleteVideo(id)}
      />
    </div>
  );
}
