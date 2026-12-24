"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { Player, type PlayerRef } from "@remotion/player";
import {
  BookmarkCheck,
  Check,
  Clapperboard,
  Download,
  Film,
  FolderSync,
  KeyRound,
  Layers,
  LoaderCircle,
  Mic,
  Music,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Send,
  Sparkles,
  Subtitles,
  Trash2,
  Type,
  Video,
  Volume2,
  Wand2,
  X,
} from "lucide-react";
import { TelegramSendButton } from "@/components/ui/telegram-send-button";
import { useProjects } from "@/features/projects/projects-context";
import {
  GEMINI_TTS_VOICE_OPTIONS,
  type GeminiTtsVoice,
  type RssVoiceEmotion,
  type RssVoiceSpeed,
} from "@/features/generation/rss-video/types";
import {
  estimateSpeechSeconds,
  recommendedWordBudget,
  type StockCaptionColor,
  type StockCaptionPosition,
  type StockCaptionStyle,
  type StockEngagementGoal,
  type StockHookFormula,
  type StockTtsVoice,
  type StockVoiceDurationPolicy,
} from "@/lib/subtitle-timing";
import type { StockScriptToneStyle } from "@/lib/server/stock-script-generator";
import { StockFramedVideo, type StockFrameStyle } from "@/remotion/StockFramedVideo";
import { DriveSettingsModal } from "./drive-settings-modal";
import { OutroLibraryModal } from "./outro-library-modal";
import { OverlayLibraryModal } from "./overlay-library-modal";
import { StockAccordionSection } from "./stock-accordion-section";
import { MusicDiscoveryModal } from "./music-discovery-modal";
import { getStockTimeline } from "@/lib/stock-timeline";
import {
  buildStockCardAiProducePayload,
  type StockPinnedSettingsSnapshot,
} from "@/lib/stock-card-produce";
import type { MusicSelection } from "@/lib/music-discovery";
import type { DriveConfig, OutroItem, OverlayItem } from "./types";

type StockVideoItem = {
  id: string;
  driveFileId: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  thumbnailUrl?: string;
  durationSeconds: number;
  width: number;
  height: number;
  hasCache: boolean;
  streamUrl: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
};


type RenderedItem = {
  id: string;
  url: string;
  title?: string;
  durationSeconds?: number;
  metadata?: Record<string, unknown>;
  createdAt: string;
  isGoogleVids?: boolean;
  googleVidsUrl?: string;
  isStockRender?: boolean;
};

const frameStyles: { id: StockFrameStyle; name: string; desc: string }[] = [
  {
    id: "none",
    name: "Çerçevesiz",
    desc: "Tam Ekran Video",
  },
  {
    id: "blur_padding",
    name: "Modern Blur",
    desc: "Bulanık Zemin",
  },
  {
    id: "modern_card",
    name: "Şık Kart",
    desc: "Kavisli Kenarlık",
  },
  {
    id: "split_screen",
    name: "Bölünmüş",
    desc: "Üst/Alt Başlık",
  },
  {
    id: "minimal_glow",
    name: "Minimal Işıltı",
    desc: "İnce Parlak",
  },
];

const captionStyleOptions: { id: StockCaptionStyle; name: string; desc: string }[] = [
  { id: "reels_pop", name: "Reels Pop", desc: "Kelime büyüme & vurgu" },
  { id: "glass_pill", name: "Cam Rozet (Pill)", desc: "Yuvarlatılmış renkli kutu" },
  { id: "karaoke_glow", name: "Karaoke Akış", desc: "Soldan sağa renk dolumu" },
  { id: "editorial_clean", name: "Sinematik Sade", desc: "Zarif & minimalist" },
  { id: "bold_headline_bar", name: "Haber Şeridi", desc: "Koyu kutu yüksek kontrast" },
  { id: "off", name: "Altyazı Kapalı", desc: "Ekrana altyazı basılmaz" },
];

const captionColorOptions: { id: StockCaptionColor; label: string; hex: string }[] = [
  { id: "yellow", label: "Sarı", hex: "#FFE600" },
  { id: "green", label: "Neon Yeşil", hex: "#00FF88" },
  { id: "cyan", label: "Turkuaz", hex: "#00E5FF" },
  { id: "white", label: "Beyaz", hex: "#FFFFFF" },
  { id: "brand", label: "Marka Rengi", hex: "" },
];


// Native metadata probe; a detached element never starts playback or paints a frame.
function useMediaDuration(src: string | undefined, knownDuration: number | undefined) {
  const [measurement, setMeasurement] = useState<{ src: string; duration?: number; failed?: boolean } | null>(null);
  const known = typeof knownDuration === "number" && Number.isFinite(knownDuration) && knownDuration > 0 ? knownDuration : undefined;
  useEffect(() => {
    if (!src || known) return;
    let active = true;
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    const finish = () => {
      if (!active) return;
      const duration = video.duration;
      setMeasurement({ src, duration: Number.isFinite(duration) && duration > 0 ? duration : undefined, failed: !Number.isFinite(duration) || duration <= 0 });
    };
    video.addEventListener("loadedmetadata", finish);
    const fail = () => { if (active) setMeasurement({ src, failed: true }); };
    video.addEventListener("error", fail);
    video.src = src;
    video.load();
    return () => {
      active = false;
      video.removeEventListener("loadedmetadata", finish);
      video.removeEventListener("error", fail);
      video.removeAttribute("src");
      video.load();
    };
  }, [src, known]);
  return { duration: known ?? (measurement?.src === src ? measurement?.duration : undefined), failed: !known && measurement?.src === src && measurement?.failed };
}

export function StockVideosStudio({ projectId }: { projectId: string }) {
  const { getProject } = useProjects();
  const project = getProject(projectId);
  const searchParams = useSearchParams();

  const [videos, setVideos] = useState<StockVideoItem[]>([]);
  const [renderedVideos, setRenderedVideos] = useState<RenderedItem[]>([]);
  const [config, setConfig] = useState<DriveConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<"library" | "rendered" | "studio">("library");
  const [studioVideos, setStudioVideos] = useState<StockVideoItem[]>([]);
  const [studioPage, setStudioPage] = useState<number>(1);

  // Selected video for customizer
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");

  // Pagination for stock videos
  const PAGE_SIZE = 15;
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [renderedPage, setRenderedPage] = useState<number>(1);

  // Editor states
  const [frameStyle, setFrameStyle] = useState<StockFrameStyle>("none");
  const [flipState, setFlipState] = useState({ projectId, value: false });
  const flipHorizontal = flipState.projectId === projectId && flipState.value;
  const pinnedFlipRef = useRef({ projectId, value: false });
  const [trimStartSeconds, setTrimStartSeconds] = useState<number>(0);
  const [trimEndSeconds, setTrimEndSeconds] = useState<number>(0);
  const [headline, setHeadline] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [headlineColor, setHeadlineColor] = useState("#ffffff");
  const [subtitleColor, setSubtitleColor] = useState("#cbd5e1");
  const [headlineFontSize, setHeadlineFontSize] = useState<number>(34);
  const [subtitleFontSize, setSubtitleFontSize] = useState<number>(20);
  const [headlineBgColor, setHeadlineBgColor] = useState("rgba(10, 12, 20, 0.82)");
  const [logoPosition, setLogoPosition] = useState<
    "top_left" | "top_right" | "bottom_left" | "bottom_right" | "bottom_center" | "none"
  >("top_right");
  const [logoSize, setLogoSize] = useState<number>(130);
  const [musicTrack, setMusicTrack] = useState<string>("none");
  const [musicSelection, setMusicSelection] = useState<MusicSelection | null>(null);
  const [musicModalOpen, setMusicModalOpen] = useState(false);
  const [originalVolume, setOriginalVolume] = useState<number>(1);
  const [musicVolume, setMusicVolume] = useState<number>(0.4);

  // Voiceover (Gemini TTS), Subtitle & Auto Hook/Caption states
  const [voiceoverText, setVoiceoverText] = useState<string>("");
  const [ttsVoice, setTtsVoice] = useState<StockTtsVoice>("Kore");
  const [ttsEmotion, setTtsEmotion] = useState<RssVoiceEmotion>("calm");
  const [ttsSpeed, setTtsSpeed] = useState<RssVoiceSpeed>(1.0);
  const [voiceVolume, setVoiceVolume] = useState<number>(1.0);
  const [voiceDelaySeconds, setVoiceDelaySeconds] = useState<number>(0);
  const [voiceDurationPolicy, setVoiceDurationPolicy] = useState<StockVoiceDurationPolicy>("fit_voice");
  const [autoDucking, setAutoDucking] = useState<boolean>(true);
  const [patternInterruptZoom, setPatternInterruptZoom] = useState<boolean>(false);
  const [generatingVoiceover, setGeneratingVoiceover] = useState<boolean>(false);
  const [generatedVoiceover, setGeneratedVoiceover] = useState<{
    id: string;
    url: string;
    durationSeconds: number;
    sourceText: string;
    voice: StockTtsVoice;
    voiceUsed?: GeminiTtsVoice;
    emotion: RssVoiceEmotion;
    speed: RssVoiceSpeed;
  } | null>(null);

  const [captionStyle, setCaptionStyle] = useState<StockCaptionStyle>("reels_pop");
  const [captionColor, setCaptionColor] = useState<StockCaptionColor>("yellow");
  const [captionPosition, setCaptionPosition] = useState<StockCaptionPosition>("bottom");
  const [captionFontSize, setCaptionFontSize] = useState<number>(56);
  const [captionWordsPerLine, setCaptionWordsPerLine] = useState<number>(3);
  const [captionUppercase, setCaptionUppercase] = useState<boolean>(true);
  const [customSubtitleText, setCustomSubtitleText] = useState<string>("");

  const [autoAiScript, setAutoAiScript] = useState<boolean>(true);
  const [autoHookHeadline, setAutoHookHeadline] = useState<boolean>(true);
  const [autoSocialCaption, setAutoSocialCaption] = useState<boolean>(true);
  const [includeBrandCta, setIncludeBrandCta] = useState<boolean>(false);
  const [engagementGoal, setEngagementGoal] = useState<StockEngagementGoal>("comments");
  const [hookFormula, setHookFormula] = useState<StockHookFormula>("auto");
  const [commentTriggerEnabled, setCommentTriggerEnabled] = useState<boolean>(true);
  const [aiTopicHint, setAiTopicHint] = useState<string>("");
  const [aiToneStyle, setAiToneStyle] = useState<StockScriptToneStyle>("hook_info");
  const [useVisionAnalysis, setUseVisionAnalysis] = useState<boolean>(false);
  const [generatingScript, setGeneratingScript] = useState<boolean>(false);
  const [aiPreviewPhase, setAiPreviewPhase] = useState<"idle" | "scripting" | "voicing" | "ready" | "error">("idle");
  const [aiPreviewDetail, setAiPreviewDetail] = useState<string>("");
  const [socialCaption, setSocialCaption] = useState<string>("");
  const [socialHashtagsText, setSocialHashtagsText] = useState<string>("");

  // Outro states
  const [outros, setOutros] = useState<OutroItem[]>([]);
  const [selectedOutroId, setSelectedOutroId] = useState<string>("");
  const [uploadingOutro, setUploadingOutro] = useState(false);

  // Overlay states
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string>("");
  const [uploadingOverlay, setUploadingOverlay] = useState(false);

  // Brand Name states
  const [showBrandName, setShowBrandName] = useState(false);
  const [brandNameText, setBrandNameText] = useState("");
  const [brandNameLayout, setBrandNameLayout] = useState<"row" | "stack">("row");
  const [brandNameColor, setBrandNameColor] = useState("#ffffff");

  // Settings persistence
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedNotice, setSettingsSavedNotice] = useState(false);
  const [pinnedSettings, setPinnedSettings] = useState<StockPinnedSettingsSnapshot | null>(null);

  // Render & action states
  const [rendering, setRendering] = useState(false);
  const [lastRendered, setLastRendered] = useState<RenderedItem | null>(null);
  const [stockQueueJobs, setStockQueueJobs] = useState<
    Array<{
      id: string;
      sourceStockVideoId?: string;
      status: string;
      progressPercent: number;
      progressDetail: string;
      phase: string;
    }>
  >([]);
  const [submittingCardIds, setSubmittingCardIds] = useState<Record<string, boolean>>({});
  const [optimisticQueuedMap, setOptimisticQueuedMap] = useState<Record<string, string>>({});

  // Drive and editor dialogs
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveModalTab, setDriveModalTab] = useState<"accounts" | "folders">("folders");
  const [driveAccountLabel, setDriveAccountLabel] = useState("Drive hesabı");
  const [outroModalOpen, setOutroModalOpen] = useState(false);
  const [overlayModalOpen, setOverlayModalOpen] = useState(false);
  const [openCustomizerSection, setOpenCustomizerSection] = useState("");

  const brandColor = project?.brand.primaryColor || "#6d5dfc";
  const brandLogo = project?.brand.logo || "";

  const loadRequestRef = useRef(0);
  const hydratedProjectRef = useRef<string | null>(null);
  const selectedVideoRef = useRef("");
  const playerRef = useRef<PlayerRef | null>(null);
  const isAutoFilledHeadlineRef = useRef<boolean>(false);
  const selectVideo = useCallback((id: string) => {
    if (selectedVideoRef.current === id) return;
    selectedVideoRef.current = id;
    setSelectedVideoId(id);
    setFlipState({ ...pinnedFlipRef.current });
    setTrimStartSeconds(0);
    setTrimEndSeconds(0);
    setMusicSelection(null);
    setVoiceoverText("");
    setGeneratedVoiceover(null);
    setCustomSubtitleText("");
    setSocialCaption("");
    setSocialHashtagsText("");
    setAiPreviewPhase("idle");
    setAiPreviewDetail("");
    if (isAutoFilledHeadlineRef.current) {
      setHeadline("");
      setSubtitle("");
      isAutoFilledHeadlineRef.current = false;
    }
    setOpenCustomizerSection("");
  }, []);
  const [failedThumbnails, setFailedThumbnails] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    const request = ++loadRequestRef.current;
    const hydrateSettings = hydratedProjectRef.current !== projectId;
    if (pinnedFlipRef.current.projectId !== projectId) {
      pinnedFlipRef.current = { projectId, value: false };
      setPinnedSettings(null);
    }
    try {
      const [stockRes, vidRes, settingsRes, driveRes, studioRes] = await Promise.all([
        fetch(`/api/projects/${projectId}/stock-videos`, { cache: "no-store" }),
        fetch(`/api/videos?projectId=${projectId}`, { cache: "no-store" }),
        fetch(`/api/projects/${projectId}/stock-videos/settings`, { cache: "no-store" }),
        fetch(`/api/projects/${projectId}/stock-videos/drive-accounts`, { cache: "no-store" }),
        fetch(`/api/projects/${projectId}/studio-videos`, { cache: "no-store" }).catch(() => null),
      ]);

      if (request !== loadRequestRef.current) return;
      if (studioRes && studioRes.ok) {
        const sData = await studioRes.json();
        if (request === loadRequestRef.current && sData.videos) {
          const mappedStudio: StockVideoItem[] = sData.videos.map((sv: any) => ({
            id: sv.id,
            driveFileId: sv.drive_file_id || sv.id,
            name: sv.name || sv.title,
            sizeBytes: sv.size_bytes || 0,
            mimeType: "video/mp4",
            thumbnailUrl: sv.thumbnail_url,
            durationSeconds: sv.duration_seconds || 0,
            width: sv.width || 720,
            height: sv.height || 1280,
            hasCache: true,
            streamUrl: sv.stream_url,
            metadata: { isStudioMerge: true, ...sv },
            createdAt: sv.created_at || new Date().toISOString(),
          }));
          setStudioVideos(mappedStudio);
        }
      }

      if (request !== loadRequestRef.current) return;
      if (stockRes.ok) {
        const stockData = await stockRes.json();
        if (request !== loadRequestRef.current) return;
        setVideos(stockData.videos || []);
        setConfig(stockData.config);
        if (!stockData.videos?.some((video: StockVideoItem) => video.id === selectedVideoRef.current)) {
          selectVideo(stockData.videos?.[0]?.id || "");
        }
      }

      if (vidRes.ok) {
        const vidData = await vidRes.json();
        if (request !== loadRequestRef.current) return;
        const stockRenders = (vidData.videos || []).filter(
          (v: RenderedItem) => !v.isGoogleVids && !v.googleVidsUrl && v.isStockRender !== false
        );
        setRenderedVideos(stockRenders);
      }

      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        if (request !== loadRequestRef.current) return;
        if (sData.outros) setOutros(sData.outros);
        if (sData.overlays) setOverlays(sData.overlays);
        if (sData.settings) {
          setPinnedSettings(sData.settings as StockPinnedSettingsSnapshot);
        }
        if (hydrateSettings && !sData.settings) {
          hydratedProjectRef.current = projectId;
          pinnedFlipRef.current = { projectId, value: false };
          setFlipState({ projectId, value: false });
        }
        if (hydrateSettings && sData.settings) {
          hydratedProjectRef.current = projectId;
          const s = sData.settings;
          pinnedFlipRef.current = { projectId, value: s.flipHorizontal === true };
          setFlipState({ projectId, value: s.flipHorizontal === true });
          if (s.frameStyle) setFrameStyle(s.frameStyle);
          if (s.headlineColor) setHeadlineColor(s.headlineColor);
          if (s.subtitleColor) setSubtitleColor(s.subtitleColor);
          if (typeof s.headlineFontSize === "number") setHeadlineFontSize(s.headlineFontSize);
          if (typeof s.subtitleFontSize === "number") setSubtitleFontSize(s.subtitleFontSize);
          if (s.headlineBgColor) setHeadlineBgColor(s.headlineBgColor);
          if (s.logoPosition) setLogoPosition(s.logoPosition);
          if (typeof s.logoSize === "number") setLogoSize(s.logoSize);
          if (typeof s.showBrandName === "boolean") setShowBrandName(s.showBrandName);
          if (typeof s.brandNameText === "string") setBrandNameText(s.brandNameText);
          if (s.brandNameLayout) setBrandNameLayout(s.brandNameLayout);
          if (s.brandNameColor) setBrandNameColor(s.brandNameColor);
          if (typeof s.selectedOverlayId === "string") setSelectedOverlayId(s.selectedOverlayId);
          if (typeof s.musicTrack === "string") setMusicTrack(s.musicTrack);
          if (typeof s.originalVolume === "number") setOriginalVolume(s.originalVolume);
          if (typeof s.musicVolume === "number") setMusicVolume(s.musicVolume);
          if (typeof s.selectedOutroId === "string") setSelectedOutroId(s.selectedOutroId);
          if (s.ttsVoice) setTtsVoice(s.ttsVoice);
          if (typeof s.ttsSpeed === "number") setTtsSpeed(s.ttsSpeed);
          if (s.ttsEmotion) setTtsEmotion(s.ttsEmotion);
          if (typeof s.voiceVolume === "number") setVoiceVolume(s.voiceVolume);
          if (typeof s.voiceDelaySeconds === "number") setVoiceDelaySeconds(s.voiceDelaySeconds);
          if (typeof s.autoDucking === "boolean") setAutoDucking(s.autoDucking);
          if (s.voiceDurationPolicy) setVoiceDurationPolicy(s.voiceDurationPolicy);
          if (s.captionStyle) setCaptionStyle(s.captionStyle);
          if (s.captionColor) setCaptionColor(s.captionColor);
          if (s.captionPosition) setCaptionPosition(s.captionPosition);
          if (typeof s.captionFontSize === "number") setCaptionFontSize(s.captionFontSize);
          if (typeof s.captionWordsPerLine === "number") setCaptionWordsPerLine(s.captionWordsPerLine);
          if (typeof s.captionUppercase === "boolean") setCaptionUppercase(s.captionUppercase);
          if (typeof s.autoHookHeadline === "boolean") setAutoHookHeadline(s.autoHookHeadline);
          if (typeof s.autoSocialCaption === "boolean") setAutoSocialCaption(s.autoSocialCaption);
          if (typeof s.includeBrandCta === "boolean") setIncludeBrandCta(s.includeBrandCta);
          if (s.aiToneStyle) setAiToneStyle(s.aiToneStyle);
          if (typeof s.useVisionAnalysis === "boolean") setUseVisionAnalysis(s.useVisionAnalysis);
          if (s.engagementGoal) setEngagementGoal(s.engagementGoal);
          if (s.hookFormula) setHookFormula(s.hookFormula);
          if (typeof s.commentTriggerEnabled === "boolean") setCommentTriggerEnabled(s.commentTriggerEnabled);
          if (typeof s.patternInterruptZoom === "boolean") setPatternInterruptZoom(s.patternInterruptZoom);
          if (typeof s.autoAiScript === "boolean") setAutoAiScript(s.autoAiScript);
        }
      }

      if (driveRes.ok) {
        const driveData = await driveRes.json();
        if (request !== loadRequestRef.current) return;
        const selected = (driveData.accounts || []).find(
          (account: { selectedForProject?: boolean }) => account.selectedForProject,
        );
        setDriveAccountLabel(selected?.label || driveData.systemAccount?.displayName || "Drive hesabı");
      }
    } catch {
      if (request !== loadRequestRef.current) return;
    } finally {
      if (request === loadRequestRef.current) setLoading(false);
    }
  }, [projectId, selectVideo]);

  async function handleSaveSettings() {
    setSavingSettings(true);
    try {
      const settingsBody = {
          flipHorizontal,
          frameStyle,
          headlineColor,
          subtitleColor,
          headlineFontSize,
          subtitleFontSize,
          headlineBgColor,
          logoPosition,
          logoSize,
          showBrandName,
          brandNameText,
          brandNameLayout,
          brandNameColor,
          selectedOverlayId,
          musicTrack,
          originalVolume,
          musicVolume,
          selectedOutroId,
          ttsVoice,
          ttsSpeed,
          ttsEmotion,
          voiceVolume,
          voiceDelaySeconds,
          autoDucking,
          voiceDurationPolicy,
          captionStyle,
          captionColor,
          captionPosition,
          captionFontSize,
          captionWordsPerLine,
          captionUppercase,
          autoHookHeadline,
          autoSocialCaption,
          includeBrandCta,
          aiToneStyle,
          useVisionAnalysis,
          engagementGoal,
          hookFormula,
          commentTriggerEnabled,
          patternInterruptZoom,
          autoAiScript,
      };
      const res = await fetch(`/api/projects/${projectId}/stock-videos/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settingsBody),
      });
      if (res.ok) {
        if (pinnedFlipRef.current.projectId !== projectId) return;
        pinnedFlipRef.current = { projectId, value: settingsBody.flipHorizontal };
        setPinnedSettings(settingsBody);
        setSettingsSavedNotice(true);
        setTimeout(() => setSettingsSavedNotice(false), 2500);
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleUploadOutro(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingOutro(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("title", file.name.replace(/\.[^/.]+$/, ""));

      const res = await fetch(`/api/projects/${projectId}/stock-videos/outros`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.outro) {
        throw new Error(data.message || "Outro videosu yüklenemedi.");
      }
      setOutros((prev) => [data.outro, ...prev]);
      setSelectedOutroId(data.outro.id);
      setOutroModalOpen(true);
    } catch {
      // ignore
    } finally {
      setUploadingOutro(false);
    }
  }

  async function handleUploadOverlay(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingOverlay(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("title", file.name.replace(/\.[^/.]+$/, ""));

      const res = await fetch(`/api/projects/${projectId}/stock-videos/overlays`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Çerçeve yüklenemedi.");
      }
      setOverlays((prev) => [data.overlay, ...prev]);
      setSelectedOverlayId(data.overlay.id);
      setOverlayModalOpen(true);
    } catch {
      // ignore
    } finally {
      setUploadingOverlay(false);
      if (e.target) e.target.value = "";
    }
  }

  async function handleDeleteOverlay(id: string) {
    try {
      await fetch(`/api/projects/${projectId}/stock-videos/overlays?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setOverlays((prev) => prev.filter((o) => o.id !== id));
      if (selectedOverlayId === id) setSelectedOverlayId("");
    } catch {
      // ignore
    }
  }

  async function handleDeleteOutro(id: string) {
    try {
      await fetch(`/api/projects/${projectId}/stock-videos/outros?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setOutros((prev) => prev.filter((o) => o.id !== id));
      if (selectedOutroId === id) setSelectedOutroId("");
    } catch {
      // ignore
    }
  }

  async function handleDeleteVideo(id: string) {
    if (!confirm("Bu üretilen videoyu silmek istediğinize emin misiniz?")) return;
    try {
      const res = await fetch(`/api/videos/${id}`, { method: "DELETE" });
      if (res.ok) {
        setRenderedVideos((prev) => prev.filter((v) => v.id !== id));
        if (lastRendered?.id === id) setLastRendered(null);
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
    return () => { loadRequestRef.current += 1; };
  }, [loadData]);

  useEffect(() => {
    const oauthResult = searchParams.get("driveOAuth");
    if (!oauthResult) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDriveModalTab("accounts");
    setDriveModalOpen(true);
  }, [searchParams]);

  const activeQueueIdsRef = useRef<Set<string>>(new Set());
  const syncStockQueue = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/production-queue`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.ok) return;

      const activeStockJobs = (data.queue || []).filter(
        (j: { sourceStockVideoId?: string }) => Boolean(j.sourceStockVideoId)
      );
      const nextActiveIds = new Set<string>(activeStockJobs.map((j: { id: string }) => j.id));
      const finishedJob = Array.from(activeQueueIdsRef.current).some((prevId) => !nextActiveIds.has(prevId));
      activeQueueIdsRef.current = nextActiveIds;

      setStockQueueJobs(activeStockJobs);

      const completedIds = new Set<string>((data.completed || []).map((j: { id: string }) => j.id));
      setOptimisticQueuedMap((prev) => {
        const entries = Object.entries(prev).filter(([, jobId]) => !nextActiveIds.has(jobId) && !completedIds.has(jobId));
        return entries.length === Object.keys(prev).length ? prev : Object.fromEntries(entries);
      });

      if (finishedJob) {
        void loadData();
      }
    } catch {
      // ignore transient queue polling error
    }
  }, [projectId, loadData]);

  useEffect(() => {
    void syncStockQueue();
    const handleQueueUpdate = () => {
      void syncStockQueue();
    };
    window.addEventListener("production-queue-updated", handleQueueUpdate);
    return () => window.removeEventListener("production-queue-updated", handleQueueUpdate);
  }, [syncStockQueue]);

  useEffect(() => {
    if (stockQueueJobs.length === 0 && Object.keys(optimisticQueuedMap).length === 0) return;
    const timer = window.setInterval(() => {
      void syncStockQueue();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [stockQueueJobs.length, optimisticQueuedMap, syncStockQueue]);

  // Selected video object (from stock library or studio videos)
  const selectedVideo = useMemo(
    () => videos.find((v) => v.id === selectedVideoId) || studioVideos.find((v) => v.id === selectedVideoId) || null,
    [videos, studioVideos, selectedVideoId]
  );

  const selectedOutro = outros.find((outro) => outro.id === selectedOutroId);
  const sourceMetadata = useMediaDuration(selectedVideo?.streamUrl, selectedVideo?.durationSeconds);
  const outroMetadata = useMediaDuration(selectedOutro?.videoUrl, selectedOutro?.durationSeconds);
  const effectiveSourceDuration = sourceMetadata.duration || selectedVideo?.durationSeconds || 15;
  const effectiveOutroDuration = outroMetadata.duration || selectedOutro?.durationSeconds || (selectedOutro ? 3.5 : 0);
  const mainTimeline = getStockTimeline({ sourceDurationSeconds: effectiveSourceDuration, trimStartSeconds, trimEndSeconds });
  const activeVoiceover =
    generatedVoiceover &&
    generatedVoiceover.sourceText === voiceoverText.trim() &&
    generatedVoiceover.voice === ttsVoice &&
    generatedVoiceover.emotion === ttsEmotion &&
    generatedVoiceover.speed === ttsSpeed
      ? generatedVoiceover
      : null;

  const minMainDurationForVoice =
    activeVoiceover && voiceDurationPolicy === "fit_voice"
      ? activeVoiceover.durationSeconds + voiceDelaySeconds + 0.25
      : undefined;

  const timeline = getStockTimeline({
    sourceDurationSeconds: effectiveSourceDuration,
    trimStartSeconds,
    trimEndSeconds,
    hasOutro: Boolean(selectedOutroId && selectedOutro),
    outroDurationSeconds: effectiveOutroDuration,
    minMainDurationSeconds: minMainDurationForVoice,
  });
  const durationLabel = (duration: number | undefined) => duration === undefined ? "Süre bekleniyor" : `${duration.toFixed(2)}s`;

  const effectiveSubtitleText = (customSubtitleText.trim() || voiceoverText.trim());
  const estimatedVoiceSeconds = estimateSpeechSeconds(voiceoverText, ttsSpeed);
  const wordBudgetForVideo = recommendedWordBudget(mainTimeline?.mainDurationSeconds || effectiveSourceDuration, ttsSpeed);
  const currentVoiceWordCount = voiceoverText.trim() ? voiceoverText.trim().split(/\s+/).filter(Boolean).length : 0;
  const parsedSocialHashtags = useMemo(
    () =>
      socialHashtagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith("#") ? t : `#${t}`)),
    [socialHashtagsText]
  );

  // Filtered and sorted stock videos (newest first)
  const filteredVideos = useMemo(() => {
    let list = videos;
    if (search.trim()) {
      const term = search.toLowerCase();
      list = list.filter((v) => v.name.toLowerCase().includes(term));
    }
    return [...list].sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime();
      const timeB = new Date(b.createdAt).getTime();
      if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
        return timeB - timeA;
      }
      return 0;
    });
  }, [videos, search]);

  const totalPages = Math.max(1, Math.ceil(filteredVideos.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedVideos = useMemo(() => {
    return filteredVideos.slice((safeCurrentPage - 1) * PAGE_SIZE, safeCurrentPage * PAGE_SIZE);
  }, [filteredVideos, safeCurrentPage, PAGE_SIZE]);

  // Sorted rendered videos (newest first)
  const sortedRenderedVideos = useMemo(() => {
    return [...renderedVideos].sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime();
      const timeB = new Date(b.createdAt).getTime();
      if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
        return timeB - timeA;
      }
      return 0;
    });
  }, [renderedVideos]);

  const totalRenderedPages = Math.max(1, Math.ceil(sortedRenderedVideos.length / PAGE_SIZE));
  const safeRenderedPage = Math.min(Math.max(1, renderedPage), totalRenderedPages);
  const paginatedRenderedVideos = useMemo(() => {
    return sortedRenderedVideos.slice((safeRenderedPage - 1) * PAGE_SIZE, safeRenderedPage * PAGE_SIZE);
  }, [sortedRenderedVideos, safeRenderedPage, PAGE_SIZE]);

  // Sync with Google Drive
  async function handleSync() {
    setSyncing(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/stock-videos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync", folderId: config?.folderId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Senkronizasyon başarısız.");
      await loadData();
    } catch {
      // ignore
    } finally {
      setSyncing(false);
    }
  }

  async function openDriveSettings(tab: "accounts" | "folders" = "folders") {
    setDriveModalTab(tab);
    setDriveModalOpen(true);
  }

  async function handleGenerateScript() {
    if (!selectedVideo) return;
    setGeneratingScript(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/stock-videos/script`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stockVideoId: selectedVideo.id,
          durationSeconds: mainTimeline?.mainDurationSeconds || effectiveSourceDuration,
          trimStartSeconds: mainTimeline?.trimStartSeconds || 0,
          trimEndSeconds: mainTimeline?.trimEndSeconds || 0,
          voiceSpeed: ttsSpeed,
          toneStyle: aiToneStyle,
          userHint: aiTopicHint.trim() || undefined,
          existingHeadline: headline.trim() || undefined,
          existingSubtitle: subtitle.trim() || undefined,
          autoHookHeadline,
          autoSocialCaption,
          includeBrandCta,
          engagementGoal,
          hookFormula,
          commentTriggerEnabled,
          useVisionAnalysis,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "AI metin üretilemedi.");
      }
      setVoiceoverText(data.voiceoverText || "");
      setGeneratedVoiceover(null);
      if (autoHookHeadline) {
        if (data.hookHeadline) {
          setHeadline(data.hookHeadline);
          isAutoFilledHeadlineRef.current = true;
        }
        if (data.hookSubtitle) {
          setSubtitle(data.hookSubtitle);
          isAutoFilledHeadlineRef.current = true;
        }
      }
      if (autoSocialCaption) {
        if (data.socialDescription !== undefined) setSocialCaption(data.socialDescription || "");
        if (Array.isArray(data.hashtags)) setSocialHashtagsText(data.hashtags.join(" "));
      }
    } catch {
      // ignore
    } finally {
      setGeneratingScript(false);
    }
  }

  async function handleSynthesizeVoiceover() {
    if (!voiceoverText.trim()) {
      return;
    }
    setGeneratingVoiceover(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/stock-videos/voiceover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: voiceoverText,
          voice: ttsVoice,
          excludeVoice: ttsVoice === "random" ? generatedVoiceover?.voiceUsed : undefined,
          emotion: ttsEmotion,
          speed: ttsSpeed,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "Gemini TTS sesi üretilemedi.");
      }
      setGeneratedVoiceover({
        id: data.voiceoverId,
        url: data.audioUrl,
        durationSeconds: data.durationSeconds,
        sourceText: voiceoverText.trim(),
        voice: ttsVoice,
        voiceUsed: data.voiceUsed,
        emotion: ttsEmotion,
        speed: ttsSpeed,
      });
    } catch {
      // ignore
    } finally {
      setGeneratingVoiceover(false);
    }
  }

  async function handleAiPreview() {
    if (!selectedVideo || !timeline) return;
    setAiPreviewPhase("scripting");
    setAiPreviewDetail("1/2 · AI metin, kanca ve açıklama hazırlanıyor...");
    try {
      const scriptRes = await fetch(`/api/projects/${projectId}/stock-videos/script`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stockVideoId: selectedVideo.id,
          durationSeconds: mainTimeline?.mainDurationSeconds || effectiveSourceDuration,
          trimStartSeconds: mainTimeline?.trimStartSeconds || 0,
          trimEndSeconds: mainTimeline?.trimEndSeconds || 0,
          voiceSpeed: ttsSpeed,
          toneStyle: aiToneStyle,
          userHint: aiTopicHint.trim() || undefined,
          existingHeadline: headline.trim() || undefined,
          existingSubtitle: subtitle.trim() || undefined,
          autoHookHeadline,
          autoSocialCaption,
          includeBrandCta,
          engagementGoal,
          hookFormula,
          commentTriggerEnabled,
          useVisionAnalysis,
        }),
      });
      const scriptData = await scriptRes.json();
      if (!scriptRes.ok || !scriptData.ok || !scriptData.voiceoverText) {
        throw new Error(scriptData.message || "AI seslendirme metni üretilemedi.");
      }

      const producedText = String(scriptData.voiceoverText).trim();
      setVoiceoverText(producedText);
      setCustomSubtitleText("");
      setGeneratedVoiceover(null);
      if (autoHookHeadline) {
        if (scriptData.hookHeadline) {
          setHeadline(scriptData.hookHeadline);
          isAutoFilledHeadlineRef.current = true;
        }
        if (scriptData.hookSubtitle) {
          setSubtitle(scriptData.hookSubtitle);
          isAutoFilledHeadlineRef.current = true;
        }
      }
      if (autoSocialCaption) {
        if (scriptData.socialDescription !== undefined) setSocialCaption(scriptData.socialDescription || "");
        if (Array.isArray(scriptData.hashtags)) setSocialHashtagsText(scriptData.hashtags.join(" "));
      }

      setAiPreviewPhase("voicing");
      setAiPreviewDetail("2/2 · Gemini TTS seslendirme üretiliyor...");

      const voRes = await fetch(`/api/projects/${projectId}/stock-videos/voiceover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: producedText,
          voice: ttsVoice,
          excludeVoice: ttsVoice === "random" ? generatedVoiceover?.voiceUsed : undefined,
          emotion: ttsEmotion,
          speed: ttsSpeed,
        }),
      });
      const voData = await voRes.json();
      if (!voRes.ok || !voData.ok) {
        throw new Error(voData.message || "Gemini TTS sesi üretilemedi.");
      }

      setGeneratedVoiceover({
        id: voData.voiceoverId,
        url: voData.audioUrl,
        durationSeconds: voData.durationSeconds,
        sourceText: producedText,
        voice: ttsVoice,
        voiceUsed: voData.voiceUsed,
        emotion: ttsEmotion,
        speed: ttsSpeed,
      });

      const voiceLabel = ttsVoice === "random" && voData.voiceUsed ? `Rastgele → ${voData.voiceUsed}` : (voData.voiceUsed || ttsVoice);
      setAiPreviewPhase("ready");
      setAiPreviewDetail(`✓ Hazır · ${Number(voData.durationSeconds).toFixed(1)}s (${voiceLabel})`);

      if (typeof window !== "undefined") {
        window.setTimeout(() => {
          try {
            playerRef.current?.seekTo(0);
            playerRef.current?.play();
          } catch {}
        }, 120);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAiPreviewPhase("error");
      setAiPreviewDetail(msg);
    }
  }

  // Card-level quick AI Produce (can be triggered on multiple cards in parallel; worker executes FIFO)
  async function handleAiProduceCard(item: StockVideoItem) {
    if (submittingCardIds[item.id]) return;
    const alreadyQueued =
      stockQueueJobs.some((j) => j.sourceStockVideoId === item.id) || Boolean(optimisticQueuedMap[item.id]);
    if (alreadyQueued) return;

    setSubmittingCardIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const payload = buildStockCardAiProducePayload(item.id, {
        selectedVideoId,
        frameStyle,
        headline,
        subtitle,
        headlineColor,
        subtitleColor,
        headlineFontSize,
        subtitleFontSize,
        headlineBgColor,
        accentColor: brandColor,
        logoUrl: brandLogo,
        logoPosition,
        logoSize,
        showBrandName,
        brandNameText,
        brandNameLayout,
        brandNameColor,
        customOverlayId: selectedOverlayId || undefined,
        outroId: selectedOutroId || undefined,
        musicTrack,
        musicSelection,
        originalVolume,
        musicVolume,
        flipHorizontal,
        trimStartSeconds: timeline?.trimStartSeconds || 0,
        trimEndSeconds: timeline?.trimEndSeconds || 0,
        maxDurationSeconds: mainTimeline?.mainDurationSeconds,
        voiceoverId: activeVoiceover?.id,
        voiceoverText,
        ttsVoice,
        ttsVoiceUsed: activeVoiceover?.voiceUsed,
        ttsEmotion,
        ttsSpeed,
        voiceVolume,
        voiceDelaySeconds,
        voiceDurationPolicy,
        autoDucking,
        patternInterruptZoom,
        subtitleConfig: {
          enabled: captionStyle !== "off",
          text: customSubtitleText.trim() || undefined,
          style: captionStyle,
          color: captionColor,
          position: captionPosition,
          fontSize: captionFontSize,
          wordsPerLine: captionWordsPerLine,
          uppercase: captionUppercase,
        },
        socialCaption,
        socialHashtags: parsedSocialHashtags,
        includeBrandCta,
        aiToneStyle,
        engagementGoal,
        hookFormula,
        commentTriggerEnabled,
        useVisionAnalysis,
        aiTopicHint,
      }, pinnedSettings);

      const res = await fetch(`/api/projects/${projectId}/stock-videos/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "AI video üretimi sıraya eklenemedi.");
      }

      if (data.jobId) {
        setOptimisticQueuedMap((prev) => ({ ...prev, [item.id]: String(data.jobId) }));
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("production-queue-updated", { detail: { openDrawer: false } }));
      }
      void syncStockQueue();
    } catch {
      // ignore
    } finally {
      setSubmittingCardIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  }

  // Render framed video (Supports instant background queueing)
  async function handleRender() {
    if (!selectedVideo) return;
    setRendering(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/stock-videos/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          async: true, // Non-blocking: queue immediately and free user
          stockVideoId: selectedVideo.id,
          frameStyle,
          headline: headline.trim(),
          subtitle: subtitle.trim(),
          headlineColor,
          subtitleColor,
          headlineFontSize,
          subtitleFontSize,
          headlineBgColor,
          accentColor: brandColor,
          logoUrl: brandLogo,
          logoPosition,
          logoSize,
          showBrandName,
          brandNameText,
          brandNameLayout,
          brandNameColor,
          customOverlayId: selectedOverlayId || undefined,
          outroId: selectedOutroId || undefined,
          musicTrack: musicTrack !== "none" ? musicTrack : undefined,
          musicSelection: musicSelection || undefined,
          originalVolume,
          musicVolume: musicSelection || musicTrack !== "none" ? musicVolume : 0,
          flipHorizontal,
          trimStartSeconds: timeline?.trimStartSeconds || 0,
          trimEndSeconds: timeline?.trimEndSeconds || 0,
          maxDurationSeconds: mainTimeline?.mainDurationSeconds,
          voiceoverId: activeVoiceover?.id || undefined,
          voiceoverText: voiceoverText.trim() || undefined,
          ttsVoice,
          ttsVoiceUsed: activeVoiceover?.voiceUsed || undefined,
          ttsEmotion,
          ttsSpeed,
          voiceVolume,
          voiceDelaySeconds,
          voiceDurationPolicy,
          autoDucking,
          patternInterruptZoom,
          subtitleConfig: {
            enabled: captionStyle !== "off",
            text: customSubtitleText.trim() || undefined,
            style: captionStyle,
            color: captionColor,
            position: captionPosition,
            fontSize: captionFontSize,
            wordsPerLine: captionWordsPerLine,
            uppercase: captionUppercase,
          },
          socialCaption: autoSocialCaption ? (socialCaption.trim() || undefined) : undefined,
          socialHashtags: autoSocialCaption && parsedSocialHashtags.length ? parsedSocialHashtags : undefined,
          autoAiScript,
          autoHookHeadline,
          autoSocialCaption,
          includeBrandCta,
          aiToneStyle,
          engagementGoal,
          hookFormula,
          commentTriggerEnabled,
          useVisionAnalysis,
          aiTopicHint: aiTopicHint.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "Render işlemi başlatılamadı.");
      }

      // Open Production Queue Drawer immediately
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("production-queue-updated", { detail: { openDrawer: true } }));
      }

      // Refresh rendered videos list after a few seconds
      setTimeout(() => { void loadData(); }, 3500);
    } catch {
      // ignore
    } finally {
      setRendering(false);
    }
  }

  if (!project) return <div className="overview-loading" />;

  return (
    <div className="stock-studio-wrap">
      {/* Top Banner & Drive Sync Bar */}
      <header className="stock-header-card">
        <div className="stock-header-info">
          <div className="stock-header-badge">
            <Film size={20} />
          </div>
          <div>
            <h2>Stok İçerik Stüdyosu</h2>
            <p>
              Google Drive senkronize video arşivi, özel çerçeveler, logo ve sosyal medya paylaşım entegrasyonu.
            </p>
          </div>
        </div>

        <div className="stock-header-actions">
          {/* Drive Settings & Account Button */}
          <button
            type="button"
            className="button secondary"
            onClick={() => openDriveSettings("accounts")}
            title="Google Drive Hesap Ayarları"
          >
            <KeyRound size={15} />
            <span>
              {driveAccountLabel}
            </span>
          </button>

          {/* Drive Folder & Root Selector Button */}
          <button
            type="button"
            className="button secondary"
            onClick={() => openDriveSettings("folders")}
            title="Ana Dizin ve Alt Klasörleri Belirle"
          >
            <FolderSync size={15} />
            <span>
              {config?.rootFolderName
                ? `Ana Dizin: ${config.rootFolderName}`
                : config?.folderName
                ? `Klasör: ${config.folderName}`
                : "Ana Dizin Belirle"}
            </span>
          </button>

          <button
            type="button"
            className="button primary"
            onClick={handleSync}
            disabled={syncing}
          >
            {syncing ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
            <span>{syncing ? "Senkronize Ediliyor..." : "Drive'ı Senkronize Et"}</span>
          </button>
        </div>
      </header>

      {/* Main Studio Columns */}
      <div className="stock-layout-grid">
        {/* Left Column: Gallery / Archive */}
        <section className="stock-archive-panel">
          <div className="stock-toolbar">
            <div className="segmented-filter">
              <button
                type="button"
                className={activeTab === "library" ? "active" : ""}
                onClick={() => setActiveTab("library")}
              >
                Stok Arşivi ({videos.length})
              </button>
              <button
                type="button"
                className={activeTab === "studio" ? "active" : ""}
                onClick={() => setActiveTab("studio")}
              >
                🎬 Stüdyo ({studioVideos.length})
              </button>
              <button
                type="button"
                className={activeTab === "rendered" ? "active" : ""}
                onClick={() => setActiveTab("rendered")}
              >
                Üretilen Videolar ({renderedVideos.length})
              </button>
            </div>

            {activeTab === "library" && (
              <div className="stock-search-wrap">
                <Search size={14} />
                <input
                  type="text"
                  placeholder="Videolarda ara..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setCurrentPage(1);
                  }}
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setCurrentPage(1);
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Library Tab */}
          {activeTab === "library" && (
            <>
              {loading ? (
                <div className="history-empty">
                  <LoaderCircle className="spin" size={24} />
                  <span>Stok videolar taranıyor...</span>
                </div>
              ) : filteredVideos.length === 0 ? (
                <div className="history-empty">
                  <Film size={32} />
                  <span>Henüz senkronize edilmiş video bulunamadı.</span>
                  <button type="button" className="button secondary" onClick={handleSync}>
                    Drive&apos;dan Çek
                  </button>
                </div>
              ) : (
                <>
                  <div className="stock-video-grid">
                    {paginatedVideos.map((item) => {
                      const isSelected = selectedVideo?.id === item.id;
                      const activeJob = stockQueueJobs.find((j) => j.sourceStockVideoId === item.id);
                      const isSubmittingCard = Boolean(submittingCardIds[item.id]);
                      const isOptimisticQueued = Boolean(optimisticQueuedMap[item.id]);
                      const isCardBusy = Boolean(isSubmittingCard || activeJob || isOptimisticQueued);
                      const queuePos = activeJob && activeJob.status === "queued"
                        ? stockQueueJobs.filter((j) => j.status === "queued").findIndex((j) => j.id === activeJob.id) + 1
                        : 0;
                      const mins = Math.floor(item.durationSeconds / 60);
                      const secs = item.durationSeconds % 60;
                      const durationLabel = item.durationSeconds > 0 ? `${mins > 0 ? `${mins}m ` : ""}${secs.toFixed(1)}s` : "Süre bilinmiyor";

                      return (
                        <article
                          key={item.id}
                          className={`stock-video-card ${isSelected ? "selected" : ""} ${isCardBusy ? "processing" : ""}`}
                          onClick={() => selectVideo(item.id)}
                        >
                          <div className="stock-thumb-wrap">
                            {item.thumbnailUrl && failedThumbnails[item.id] !== item.thumbnailUrl ? (
                              <Image
                                src={item.thumbnailUrl}
                                alt={item.name}
                                fill
                                sizes="(max-width: 768px) 50vw, 240px"
                                loading="lazy"
                                onError={() => setFailedThumbnails((current) => ({ ...current, [item.id]: item.thumbnailUrl! }))}
                                unoptimized
                              />
                            ) : (
                              <div className="stock-thumb-fallback">
                                <Video size={28} />
                              </div>
                            )}
                            <span className="stock-duration-tag">{durationLabel}</span>
                            {isSelected && (
                              <span className="stock-selected-tag">
                                <Check size={12} />
                              </span>
                            )}
                            {isCardBusy && (
                              <div className="stock-card-processing-overlay" role="status" aria-live="polite">
                                <LoaderCircle className="spin" size={22} />
                                <span>
                                  {isSubmittingCard
                                    ? "Gönderiliyor..."
                                    : activeJob && activeJob.status !== "queued"
                                      ? `İşlemde · %${activeJob.progressPercent}`
                                      : `Sırada${queuePos > 0 ? ` (#${queuePos})` : ""}`}
                                </span>
                                <small>
                                  {activeJob?.progressDetail || "AI başlık, ses & altyazı kuyruğunda"}
                                </small>
                              </div>
                            )}
                          </div>

                          <div className="stock-card-content">
                            <strong title={item.name}>{item.name}</strong>
                            <div className="stock-card-meta">
                              <span>{item.width && item.height ? `${item.width}×${item.height}` : "HD"}</span>
                              <span>·</span>
                              <span>{item.sizeBytes ? `${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : ""}</span>
                            </div>

                            {/* Quick Actions */}
                            <div className="stock-card-actions">
                              {/* 1. Directly Share (Raw video) */}
                              <Link
                                href={`/projects/${projectId}/publishing?assetId=${item.id}`}
                                className="stock-btn-share"
                                title="Olduğu Gibi Paylaşım Planına Ekle"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Send size={12} />
                                <span>Doğrudan Paylaş</span>
                              </Link>

                              {/* 2. One-click AI Produce (Title, Caption, Voiceover, Subtitles + Render) */}
                              <button
                                type="button"
                                className="stock-btn-ai-produce"
                                disabled={isCardBusy}
                                title="AI başlık, seslendirme, altyazı ve açıklama üretip videoyu sıraya ekler"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleAiProduceCard(item);
                                }}
                              >
                                {isCardBusy ? <LoaderCircle className="spin" size={12} /> : <Wand2 size={12} />}
                                <span>
                                  {isSubmittingCard
                                    ? "Ekleniyor..."
                                    : activeJob && activeJob.status !== "queued"
                                      ? "İşlemde..."
                                      : isCardBusy
                                        ? "Sırada"
                                        : "AI Üret"}
                                </span>
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {/* Pagination Bar */}
                  {totalPages > 1 && (
                    <div className="stock-pagination-bar">
                      <span className="stock-pagination-info">
                        Toplam {filteredVideos.length} videodan {(safeCurrentPage - 1) * PAGE_SIZE + 1} -{" "}
                        {Math.min(safeCurrentPage * PAGE_SIZE, filteredVideos.length)} arası
                      </span>
                      <div className="stock-pagination-btns">
                        <button
                          type="button"
                          disabled={safeCurrentPage === 1}
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          className="button secondary"
                          style={{ height: "30px", fontSize: "11px", padding: "0 10px" }}
                        >
                          ‹ Önceki
                        </button>
                        <span className="stock-page-indicator">
                          {safeCurrentPage} / {totalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeCurrentPage === totalPages}
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          className="button secondary"
                          style={{ height: "30px", fontSize: "11px", padding: "0 10px" }}
                        >
                          Sonraki ›
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* Studio Tab (Sinematik Stüdyo Tam Film Kurguları) */}
          {activeTab === "studio" && (
            <>
              {studioVideos.length === 0 ? (
                <div className="history-empty">
                  <Film size={32} />
                  <span>Sinematik Stüdyo&apos;da henüz tamamlanmış tam film/bölüm birleştirmesi bulunamadı.</span>
                </div>
              ) : (
                <>
                  <div className="stock-video-grid">
                    {studioVideos
                      .slice((studioPage - 1) * PAGE_SIZE, studioPage * PAGE_SIZE)
                      .map((item) => {
                        const isSelected = selectedVideo?.id === item.id;
                        const mins = Math.floor(item.durationSeconds / 60);
                        const secs = Math.floor(item.durationSeconds % 60);
                        const durStr = `${mins}:${secs < 10 ? "0" : ""}${secs}`;

                        return (
                          <article
                            key={item.id}
                            className={`stock-video-card ${isSelected ? "selected" : ""}`}
                            onClick={() => selectVideo(item.id)}
                            style={{ cursor: "pointer" }}
                          >
                            <div className="stock-thumb-wrap">
                              <video
                                src={item.streamUrl}
                                poster={item.thumbnailUrl}
                                preload="metadata"
                                playsInline
                                muted
                                onMouseEnter={(e) => {
                                  try { e.currentTarget.play(); } catch {}
                                }}
                                onMouseLeave={(e) => {
                                  try { e.currentTarget.pause(); } catch {}
                                }}
                              />
                              <span className="stock-thumb-duration">
                                🎬 {durStr}
                              </span>
                            </div>
                            <div className="stock-card-content">
                              <strong title={item.name}>{item.name}</strong>
                              <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                                {item.width}x{item.height} ({item.width < item.height ? "9:16" : "16:9"})
                              </div>
                              <div className="stock-card-actions" style={{ marginTop: "6px" }}>
                                <button
                                  type="button"
                                  className={`button ${isSelected ? "primary" : "secondary"}`}
                                  style={{ height: "26px", fontSize: "11px", width: "100%", justifyContent: "center" }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    selectVideo(item.id);
                                  }}
                                >
                                  {isSelected ? "✓ Tuvalde Seçili" : "Stüdyoda Düzenle"}
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                  </div>

                  {Math.ceil(studioVideos.length / PAGE_SIZE) > 1 && (
                    <div className="stock-pagination-bar" style={{ marginTop: "12px" }}>
                      <div className="stock-page-controls">
                        <button
                          type="button"
                          disabled={studioPage === 1}
                          onClick={() => setStudioPage((p) => Math.max(1, p - 1))}
                          className="button secondary"
                          style={{ height: "30px", fontSize: "11px", padding: "0 10px" }}
                        >
                          ‹ Önceki
                        </button>
                        <span className="stock-page-indicator">
                          {studioPage} / {Math.ceil(studioVideos.length / PAGE_SIZE)}
                        </span>
                        <button
                          type="button"
                          disabled={studioPage === Math.ceil(studioVideos.length / PAGE_SIZE)}
                          onClick={() => setStudioPage((p) => Math.min(Math.ceil(studioVideos.length / PAGE_SIZE), p + 1))}
                          className="button secondary"
                          style={{ height: "30px", fontSize: "11px", padding: "0 10px" }}
                        >
                          Sonraki ›
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* Rendered Videos Tab */}
          {activeTab === "rendered" && (
            <>
              <div className="stock-video-grid">
                {sortedRenderedVideos.length === 0 ? (
                  <div className="history-empty">
                    <Clapperboard size={32} />
                    <span>Henüz çerçeveli bir video üretilmedi.</span>
                  </div>
                ) : (
                  paginatedRenderedVideos.map((rv) => (
                    <article key={rv.id} className="stock-video-card">
                      <div className="stock-thumb-wrap">
                        <video src={rv.url} poster={`/api/videos/${rv.id}?thumb=1`} preload="none" controls playsInline muted />
                      </div>
                      <div className="stock-card-content">
                        <strong title={rv.title || rv.id}>{rv.title || `Render-${rv.id.slice(0, 8)}`}</strong>
                        <div className="stock-card-actions">
                          <Link
                            href={`/projects/${projectId}/publishing?assetId=${rv.id}`}
                            className="stock-btn-share"
                          >
                            <Send size={12} />
                            <span>Planla</span>
                          </Link>
                          <a href={rv.url} download className="stock-btn-edit">
                            <Download size={12} />
                            <span>İndir</span>
                          </a>
                          <TelegramSendButton mediaUrl={rv.url} mediaType="video" variant="button" label="Telegram" size={12} />
                          <button
                            type="button"
                            className="stock-btn-del"
                            title="Videoyu Sil"
                            onClick={() => void handleDeleteVideo(rv.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))
                )}
              </div>

              {/* Rendered Pagination Bar */}
              {totalRenderedPages > 1 && (
                <div className="stock-pagination-bar">
                  <span className="stock-pagination-info">
                    Toplam {sortedRenderedVideos.length} videodan {(safeRenderedPage - 1) * PAGE_SIZE + 1} -{" "}
                    {Math.min(safeRenderedPage * PAGE_SIZE, sortedRenderedVideos.length)} arası
                  </span>
                  <div className="stock-pagination-btns">
                    <button
                      type="button"
                      disabled={safeRenderedPage === 1}
                      onClick={() => setRenderedPage((p) => Math.max(1, p - 1))}
                      className="button secondary"
                      style={{ height: "30px", fontSize: "11px", padding: "0 10px" }}
                    >
                      ‹ Önceki
                    </button>
                    <span className="stock-page-indicator">
                      {safeRenderedPage} / {totalRenderedPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeRenderedPage === totalRenderedPages}
                      onClick={() => setRenderedPage((p) => Math.min(totalRenderedPages, p + 1))}
                      className="button secondary"
                      style={{ height: "30px", fontSize: "11px", padding: "0 10px" }}
                    >
                      Sonraki ›
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Right Column: Customizer & Live Remotion Preview */}
        <section className="stock-customizer-panel">
          <div className="customizer-heading">
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3>
                <Sparkles size={16} /> Video Özelleştirme &amp; Çerçeve
              </h3>
              <p>Reels/Story formatına uygun çerçeve, logo, başlık ve müzik miksajı.</p>
            </div>
            {selectedVideo && (
              <span className="stock-badge-selected" title={selectedVideo.name}>
                {selectedVideo.name}
              </span>
            )}
          </div>

          {selectedVideo ? (
            <div className="customizer-body">
              {/* Live Remotion Preview */}
              <div className="remotion-stage-wrap">
                <div className="remotion-player-box" aria-busy={aiPreviewPhase === "scripting" || aiPreviewPhase === "voicing"}>
                  {timeline ? <Player
                    ref={playerRef}
                    key={`${projectId}:${selectedVideo.id}:${selectedVideo.streamUrl}:${selectedOutroId}:${timeline.trimStartFrames}:${timeline.trimEndFrames}:${timeline.mainDurationInFrames}:${activeVoiceover?.id || "novo"}`}
                    component={StockFramedVideo}
                    inputProps={{
                      videoSrc: selectedVideo.streamUrl,
                      posterSrc: selectedVideo.thumbnailUrl,
                      sourceDurationSeconds: sourceMetadata.duration,
                      outroDurationSeconds: outroMetadata.duration,
                      minMainDurationSeconds: minMainDurationForVoice,
                      frameStyle,
                      headline,
                      subtitle,
                      headlineColor,
                      subtitleColor,
                      headlineFontSize,
                      subtitleFontSize,
                      headlineBgColor,
                      accentColor: brandColor,
                      logoSrc: brandLogo,
                      logoPosition,
                      logoSize,
                      showBrandName,
                      brandNameText: brandNameText || project.brand.brandName || project.name,
                      brandNameLayout,
                      brandNameColor,
                      customOverlaySrc: overlays.find((o) => o.id === selectedOverlayId)?.imageUrl,
                      outroSrc: outros.find((o) => o.id === selectedOutroId)?.videoUrl,
                      musicSrc: musicSelection?.track.previewUrl || (musicTrack !== "none" ? musicTrack : undefined),
                      musicOffsetSeconds: musicSelection?.offsetSeconds || 0,
                      originalVolume,
                      musicVolume: musicSelection || musicTrack !== "none" ? musicVolume : 0,
                      flipHorizontal,
                      trimStartSeconds: timeline.trimStartSeconds,
                      trimEndSeconds: timeline.trimEndSeconds,
                      voiceoverSrc: activeVoiceover?.url,
                      voiceVolume,
                      voiceDelaySeconds,
                      autoDucking,
                      patternInterruptZoom,
                      subtitleConfig: effectiveSubtitleText
                        ? {
                            text: effectiveSubtitleText,
                            spokenDurationSeconds: activeVoiceover?.durationSeconds || estimatedVoiceSeconds || timeline.mainDurationSeconds,
                            style: captionStyle,
                            color: captionColor,
                            position: captionPosition,
                            fontSize: captionFontSize,
                            wordsPerLine: captionWordsPerLine,
                            uppercase: captionUppercase,
                          }
                        : undefined,
                    }}
                    durationInFrames={timeline.durationInFrames}
                    compositionWidth={1080}
                    compositionHeight={1920}
                    fps={30}
                    controls
                    loop
                    style={{ width: "100%", height: "100%" }}
                  /> : <div role="status" className="history-empty">
                    {sourceMetadata.failed || outroMetadata.failed ? "Video süresi okunamadı. Kaynağı kontrol edin veya yeniden seçin." : "Video süresi ölçülüyor… Önizleme ve render süre doğrulandığında açılacak."}
                  </div>}
                  {(aiPreviewPhase === "scripting" || aiPreviewPhase === "voicing") && (
                    <div className="remotion-ai-busy-overlay" role="status" aria-live="polite">
                      <LoaderCircle className="spin" size={28} />
                      <span>{aiPreviewPhase === "scripting" ? "1/2 · Metin & Başlık Üretiliyor" : "2/2 · Ses & Altyazı Hazırlanıyor"}</span>
                      <small>{aiPreviewDetail}</small>
                    </div>
                  )}
                </div>
                <div className="remotion-meta-bar">
                  <span>9:16 Dikey Format</span>
                  <span>1080 × 1920</span>
                  <span>{selectedOutroId ? "Outro Ekli" : "Tek Sahne"}</span>
                </div>
                <div className="remotion-preview-actions">
                  <button
                    type="button"
                    className="button primary remotion-ai-preview-btn"
                    onClick={() => void handleAiPreview()}
                    disabled={!timeline || aiPreviewPhase === "scripting" || aiPreviewPhase === "voicing" || rendering}
                    title="AI metin, Gemini TTS seslendirme, altyazı ve kanca başlığı tek tıkla üretip bu önizlemede oynatır"
                  >
                    {aiPreviewPhase === "scripting" || aiPreviewPhase === "voicing" ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : (
                      <Wand2 size={14} />
                    )}
                    <span>
                      {aiPreviewPhase === "scripting" || aiPreviewPhase === "voicing"
                        ? "İşlemde..."
                        : aiPreviewPhase === "ready" || activeVoiceover
                          ? "Yeniden AI Önizle"
                          : "AI Önizle"}
                    </span>
                  </button>
                  {aiPreviewPhase === "scripting" || aiPreviewPhase === "voicing" ? (
                    <span className="remotion-ai-status-badge busy">
                      <LoaderCircle className="spin" size={11} />
                      <span>{aiPreviewPhase === "scripting" ? "Metin üretiliyor" : "Ses üretiliyor"}</span>
                    </span>
                  ) : aiPreviewPhase === "ready" ? (
                    <span className="remotion-ai-status-badge ready">
                      <Check size={11} />
                      <span>{aiPreviewDetail || "Önizleme hazır — İzlenebilir"}</span>
                    </span>
                  ) : aiPreviewPhase === "error" ? (
                    <span className="remotion-ai-status-badge error" title={aiPreviewDetail}>
                      <span>Hata: Tekrar deneyin</span>
                    </span>
                  ) : (
                    <span style={{ fontSize: "10px", color: "#9fa2b4" }}>
                      Metin + Ses + Altyazı önizleme
                    </span>
                  )}
                </div>
              </div>

              {/* Editor Controls */}
              <div className="customizer-controls">
                <StockAccordionSection
                  id="voiceover"
                  title="Seslendirme & AI Metin"
                  summary={
                    activeVoiceover
                      ? `Hazır (${activeVoiceover.durationSeconds.toFixed(1)}s · ${ttsVoice === "random" && activeVoiceover.voiceUsed ? `Rastgele→${activeVoiceover.voiceUsed}` : ttsVoice})`
                      : voiceoverText.trim()
                        ? `${currentVoiceWordCount} kelime (~${estimatedVoiceSeconds.toFixed(1)}s) · ${ttsVoice === "random" ? "Rastgele Ses" : ttsVoice}`
                        : autoAiScript
                          ? `Oto AI Aktif · ${ttsVoice === "random" ? "Rastgele Ses" : ttsVoice}`
                          : "Dış ses eklenmedi"
                  }
                  icon={<Mic size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <div className={`stock-auto-ai-banner ${autoAiScript ? "active" : ""}`}>
                    <div>
                      <strong>Otomatik AI Metin (Video Üretiminde)</strong>
                      <small>
                        {autoAiScript
                          ? "Video üret butonuna basıldığında boş olan seslendirme, kanca başlık ve açıklama otomatik üretilip videoya işlenir."
                          : "Otomatik AI metin üretimi kapalı; üretimde yalnızca sizin yazdığınız metin ve başlık kullanılır."}
                      </small>
                    </div>
                    <label className={`stock-toggle-chip ${autoAiScript ? "active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={autoAiScript}
                        onChange={(e) => setAutoAiScript(e.target.checked)}
                      />
                      <span>{autoAiScript ? "Etkin" : "Pasif"}</span>
                    </label>
                  </div>

                  <div className="stock-ai-toggle-bar">
                    <label className={`stock-toggle-chip ${includeBrandCta ? "active" : ""}`} title="Kapalıyken seslendirme ve altyazı marka/program reklamı yapmaz, sadece içeriğe odaklanır">
                      <input
                        type="checkbox"
                        checked={includeBrandCta}
                        onChange={(e) => setIncludeBrandCta(e.target.checked)}
                      />
                      <span>Marka Göndermesi / CTA Ekle</span>
                    </label>
                    <label className={`stock-toggle-chip ${autoHookHeadline ? "active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={autoHookHeadline}
                        onChange={(e) => setAutoHookHeadline(e.target.checked)}
                      />
                      <span>Otomatik Kanca Başlık</span>
                    </label>
                    <label className={`stock-toggle-chip ${autoSocialCaption ? "active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={autoSocialCaption}
                        onChange={(e) => setAutoSocialCaption(e.target.checked)}
                      />
                      <span>Otomatik Açıklama</span>
                    </label>
                    <label className={`stock-toggle-chip ${commentTriggerEnabled ? "active" : ""}`} title="Algoritma sinyali için videonun sonunda izleyiciye kısa bir sohbet/puan sorusu sorar">
                      <input
                        type="checkbox"
                        checked={commentTriggerEnabled}
                        onChange={(e) => setCommentTriggerEnabled(e.target.checked)}
                      />
                      <span>Yorum Sorusu Kapanışı</span>
                    </label>
                    <label className={`stock-toggle-chip ${useVisionAnalysis ? "active" : ""}`} title="Videodan 3 kare alıp sahneye uygun metin yazar">
                      <input
                        type="checkbox"
                        checked={useVisionAnalysis}
                        onChange={(e) => setUseVisionAnalysis(e.target.checked)}
                      />
                      <span>Videoyu Görerek Yaz</span>
                    </label>
                  </div>

                  <div className="stock-vo-grid">
                    <label className="stock-field-col">
                      <small>Kanca Kalıbı (İlk 3 sn)</small>
                      <select
                        className="custom-input"
                        value={hookFormula}
                        onChange={(e) => setHookFormula(e.target.value as StockHookFormula)}
                      >
                        <option value="auto">Otomatik Seçim</option>
                        <option value="negative_curiosity">Negatif Merak (Hata Önleme)</option>
                        <option value="contrarian">Ters Köşe / Ezber Bozan</option>
                        <option value="result_first">Sonucu Başa Koy</option>
                      </select>
                    </label>
                    <label className="stock-field-col">
                      <small>Etkileşim Hedefi</small>
                      <select
                        className="custom-input"
                        value={engagementGoal}
                        onChange={(e) => setEngagementGoal(e.target.value as StockEngagementGoal)}
                      >
                        <option value="comments">Yorum Odaklı (Soru &amp; Tartışma)</option>
                        <option value="saves">Kaydetme Mıknatısı (Save)</option>
                        <option value="shares">Paylaşma Mıknatısı (Share)</option>
                        <option value="balanced">Dengeli Değer Akışı</option>
                      </select>
                    </label>
                  </div>

                  <div className="stock-ai-gen-row">
                    <input
                      type="text"
                      className="custom-input"
                      placeholder="Kısa konu/not (opsiyonel)"
                      value={aiTopicHint}
                      onChange={(e) => setAiTopicHint(e.target.value)}
                    />
                    <select
                      className="custom-input stock-compact-select"
                      value={aiToneStyle}
                      onChange={(e) => setAiToneStyle(e.target.value as StockScriptToneStyle)}
                      title="Senaryo Akış Tarzı"
                    >
                      <option value="hook_info">Kanca + Bilgi</option>
                      <option value="problem_solution">Sorun → Çözüm</option>
                      <option value="story">Samimi Hikâye</option>
                      <option value="punchy_cta">Kısa &amp; Vurucu</option>
                    </select>
                    <button
                      type="button"
                      className="button secondary stock-ai-btn"
                      onClick={() => void handleGenerateScript()}
                      disabled={generatingScript}
                    >
                      {generatingScript ? <LoaderCircle className="spin" size={14} /> : <Wand2 size={14} />}
                      <span>{generatingScript ? "Yazılıyor..." : "AI ile Hazırla"}</span>
                    </button>
                  </div>

                  <div className="stock-vo-textarea-wrap">
                    <textarea
                      className="custom-input stock-vo-textarea"
                      rows={3}
                      placeholder="Gemini TTS ile seslendirilecek Türkçe metni yazın veya yukarıdan AI ile ürettirin..."
                      value={voiceoverText}
                      onChange={(e) => setVoiceoverText(e.target.value)}
                    />
                    <div className="stock-vo-budget-bar">
                      <span>
                        {currentVoiceWordCount} kelime (Önerilen: ~{wordBudgetForVideo} kelime) · Tahmini {estimatedVoiceSeconds.toFixed(1)}s
                      </span>
                      <span>Video: {durationLabel(mainTimeline?.mainDurationSeconds)}</span>
                    </div>
                  </div>

                  <div className="stock-vo-grid">
                    <label className="stock-field-col">
                      <small>Gemini TTS Sesi</small>
                      <select
                        className="custom-input"
                        value={ttsVoice}
                        onChange={(e) => setTtsVoice(e.target.value as StockTtsVoice)}
                      >
                        <option value="random">🎲 Rastgele (Her Üretimde Farklı Ses)</option>
                        {GEMINI_TTS_VOICE_OPTIONS.map((v) => (
                          <option key={v.id} value={v.id}>{v.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="stock-field-col">
                      <small>Duygu Tonu</small>
                      <select
                        className="custom-input"
                        value={ttsEmotion}
                        onChange={(e) => setTtsEmotion(e.target.value as RssVoiceEmotion)}
                      >
                        <option value="calm">Berrak &amp; Belgesel</option>
                        <option value="excited">Enerjik &amp; Reels</option>
                        <option value="warm_storyteller">Sıcak Hikâye</option>
                        <option value="urgent">Hızlı &amp; Haber</option>
                        <option value="dramatic">Derin &amp; Sinematik</option>
                        <option value="mysterious">Gizemli</option>
                        <option value="serious">Otoriter</option>
                      </select>
                    </label>
                    <label className="stock-field-col">
                      <small>Hız</small>
                      <select
                        className="custom-input"
                        value={String(ttsSpeed)}
                        onChange={(e) => setTtsSpeed(parseFloat(e.target.value) as RssVoiceSpeed)}
                      >
                        <option value="0.9">0.9x Dingin</option>
                        <option value="1">1.0x Doğal</option>
                        <option value="1.15">1.15x Dinamik</option>
                      </select>
                    </label>
                    <label className="stock-field-col">
                      <small>Süre Uyumu</small>
                      <select
                        className="custom-input"
                        value={voiceDurationPolicy}
                        onChange={(e) => setVoiceDurationPolicy(e.target.value as StockVoiceDurationPolicy)}
                      >
                        <option value="fit_voice">Sese Göre Uzat</option>
                        <option value="fit_video">Videoyu Koru</option>
                      </select>
                    </label>
                  </div>

                  <div className="stock-vo-actions-row">
                    <button
                      type="button"
                      className="button primary"
                      style={{ height: "34px", fontSize: "11px" }}
                      onClick={() => void handleSynthesizeVoiceover()}
                      disabled={generatingVoiceover || !voiceoverText.trim()}
                    >
                      {generatingVoiceover ? <LoaderCircle className="spin" size={14} /> : <Volume2 size={14} />}
                      <span>{generatingVoiceover ? "Ses Üretiliyor..." : activeVoiceover ? "Sesi Güncelle / Yenile" : "Ses Üret & Önizle"}</span>
                    </button>
                    {activeVoiceover && (
                      <span className="stock-vo-ready-pill">
                        <Check size={12} /> {activeVoiceover.durationSeconds.toFixed(1)}s hazır
                        {activeVoiceover.voiceUsed ? ` · ${activeVoiceover.voiceUsed}` : ""}
                      </span>
                    )}
                    {voiceoverText.trim() && (
                      <button
                        type="button"
                        className="button secondary"
                        style={{ height: "34px", fontSize: "11px", marginLeft: "auto" }}
                        onClick={() => {
                          setVoiceoverText("");
                          setGeneratedVoiceover(null);
                        }}
                      >
                        Temizle
                      </button>
                    )}
                  </div>

                  {autoSocialCaption && (
                    <div className="stock-social-caption-box">
                      <small>Otomatik Paylaşım Açıklaması &amp; Etiketler (Planla ekranına aktarılır)</small>
                      <textarea
                        className="custom-input"
                        rows={2}
                        placeholder="Sosyal medya paylaşım açıklaması..."
                        value={socialCaption}
                        onChange={(e) => setSocialCaption(e.target.value)}
                      />
                      <input
                        type="text"
                        className="custom-input"
                        placeholder="#Etiket1 #Etiket2 ..."
                        value={socialHashtagsText}
                        onChange={(e) => setSocialHashtagsText(e.target.value)}
                      />
                    </div>
                  )}
                </StockAccordionSection>

                <StockAccordionSection
                  id="frame"
                  title="Çerçeve"
                  summary={overlays.find((o) => o.id === selectedOverlayId)?.title || frameStyles.find((style) => style.id === frameStyle)?.name || "Düzen seçin"}
                  icon={<Layers size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <div className="frame-style-grid-2x2">
                    {frameStyles.map((style) => (
                      <button type="button" key={style.id} className={`frame-style-btn-compact ${frameStyle === style.id ? "selected" : ""}`} onClick={() => setFrameStyle(style.id)}>
                        <span className="frame-style-btn-text"><strong>{style.name}</strong><small>{style.desc}</small></span>
                        {frameStyle === style.id && <Check size={13} />}
                      </button>
                    ))}
                  </div>

                  <div className="selected-outro-summary" style={{ marginTop: "10px" }}>
                    <span>
                      <strong>{overlays.find((o) => o.id === selectedOverlayId)?.title || "Özel Çerçeve Yok"}</strong>
                      <small>{selectedOverlayId ? "1080×1920 Şeffaf PNG katmanı aktif" : "Harici PNG çerçeve giydirilmedi"}</small>
                    </span>
                    <button type="button" className="button secondary" onClick={() => setOverlayModalOpen(true)}>
                      Özel Çerçeve Seç / Yönet
                    </button>
                  </div>

                  <div className="stock-ai-toggle-bar" style={{ marginTop: "8px" }}>
                    <label className={`stock-toggle-chip ${patternInterruptZoom ? "active" : ""}`} title="Hareketsiz stok kliplerde izleyici tutundurmasını artırmak için %7 akıcı yakınlaşma uygular">
                      <input
                        type="checkbox"
                        checked={patternInterruptZoom}
                        onChange={(e) => setPatternInterruptZoom(e.target.checked)}
                      />
                      <span>Dinamik Retention Yakınlaştırması (%7 Zoom)</span>
                    </label>
                  </div>
                </StockAccordionSection>

                <StockAccordionSection
                  id="trim"
                  title="Video efekt"
                  summary={
                    [
                      trimStartSeconds > 0 || trimEndSeconds > 0
                        ? `Baş: ${trimStartSeconds}s · Son: ${trimEndSeconds}s (Net: ${durationLabel(mainTimeline?.mainDurationSeconds)})`
                        : "Kesme uygulanmadı",
                      flipHorizontal ? "Yatay çevrildi" : "",
                    ].filter(Boolean).join(" · ")
                  }
                  icon={<Scissors size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <div className="stock-ai-toggle-bar" style={{ marginBottom: 12 }}>
                    <label className={`stock-toggle-chip ${flipHorizontal ? "active" : ""}`}>
                      <input type="checkbox" checked={flipHorizontal} onChange={(event) => setFlipState({ projectId, value: event.target.checked })} />
                      <span>Yatay çevir (sağ-sol aynala)</span>
                    </label>
                  </div>
                  <p className="muted" style={{ fontSize: 11 }}>
                    Firma Ayarlarını Sabitle ile kaydedilir. Kaynağa gömülü yazılar da ters döner; eklenen başlık, logo, altyazı ve outro değişmez.
                  </p>
                  <div className="stock-trim-grid">
                    <div className="stock-trim-item">
                      <div className="stock-trim-header">
                        <label className="input-label" style={{ fontSize: "11px", fontWeight: 700, margin: 0 }}>
                          Baştan Kes
                        </label>
                        <small style={{ color: "var(--muted)", fontSize: "10px" }}>
                          Giriş kısmını at
                        </small>
                      </div>
                      <div className="stock-trim-input-row">
                        <input
                          type="number"
                          min="0"
                          disabled={!mainTimeline}
                          max={mainTimeline ? (mainTimeline.sourceDurationInFrames - mainTimeline.trimEndFrames - 1) / 30 : 0}
                          step={1 / 30}
                          value={trimStartSeconds || ""}
                          placeholder="0"
                          onChange={(e) => {
                            const val = Math.min(Math.max(0, parseFloat(e.target.value) || 0), mainTimeline ? (mainTimeline.sourceDurationInFrames - mainTimeline.trimEndFrames - 1) / 30 : 0);
                            const next = getStockTimeline({ sourceDurationSeconds: sourceMetadata.duration, trimStartSeconds: val, trimEndSeconds });
                            if (next) setTrimStartSeconds(next.trimStartSeconds);
                          }}
                          className="custom-input stock-trim-input"
                        />
                        <span className="stock-trim-unit">saniye</span>
                      </div>
                    </div>

                    <div className="stock-trim-item">
                      <div className="stock-trim-header">
                        <label className="input-label" style={{ fontSize: "11px", fontWeight: 700, margin: 0 }}>
                          Sondan Kes
                        </label>
                        <small style={{ color: "var(--muted)", fontSize: "10px" }}>
                          Marka/logo sahnesini sil
                        </small>
                      </div>
                      <div className="stock-trim-input-row">
                        <input
                          type="number"
                          min="0"
                          disabled={!mainTimeline}
                          max={mainTimeline ? (mainTimeline.sourceDurationInFrames - mainTimeline.trimStartFrames - 1) / 30 : 0}
                          step={1 / 30}
                          value={trimEndSeconds || ""}
                          placeholder="0"
                          onChange={(e) => {
                            const val = Math.max(0, parseFloat(e.target.value) || 0);
                            const next = getStockTimeline({ sourceDurationSeconds: sourceMetadata.duration, trimStartSeconds, trimEndSeconds: val });
                            if (next) setTrimEndSeconds(next.trimEndSeconds);
                          }}
                          className="custom-input stock-trim-input"
                        />
                        <span className="stock-trim-unit">saniye</span>
                      </div>
                    </div>
                  </div>

                  <div className="stock-trim-info-bar">
                    <span>
                      Orijinal: <strong>{durationLabel(sourceMetadata.duration)}</strong>
                    </span>
                    <span>→</span>
                    <span>
                      Kalan Süre: <strong>{durationLabel(mainTimeline?.mainDurationSeconds)}</strong>
                    </span>
                    {selectedOutroId && (
                      <span className="stock-trim-outro-note">
                        (+ Outro hemen ardına eklenecek)
                      </span>
                    )}
                  </div>
                </StockAccordionSection>

                <StockAccordionSection
                  id="text"
                  title="Metin ve renkler"
                  summary={headline.trim() || "Başlık eklenmedi"}
                  icon={<Type size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <input type="text" className="custom-input" placeholder="Kanca başlık" value={headline} onChange={(event) => { isAutoFilledHeadlineRef.current = false; setHeadline(event.target.value); }} />
                  <input type="text" className="custom-input" placeholder="Alt başlık" value={subtitle} onChange={(event) => { isAutoFilledHeadlineRef.current = false; setSubtitle(event.target.value); }} />
                  <div className="stock-color-grid">
                    <div className="stock-color-item">
                      <small>Başlık Rengi &amp; Boyutu</small>
                      <div className="stock-color-picker-row">
                        <input
                          type="color"
                          value={headlineColor.startsWith("#") ? headlineColor : "#ffffff"}
                          onChange={(event) => setHeadlineColor(event.target.value)}
                          title="Başlık Rengi"
                        />
                        <div className="stock-font-size-control" title="Başlık Font Boyutu (px)">
                          <input
                            type="number"
                            min="18"
                            max="64"
                            step="1"
                            value={headlineFontSize}
                            onChange={(event) => setHeadlineFontSize(Math.max(18, Math.min(64, Number(event.target.value) || 34)))}
                            className="stock-font-size-input"
                          />
                          <span className="stock-font-size-unit">px</span>
                        </div>
                      </div>
                    </div>
                    <div className="stock-color-item">
                      <small>Alt Metin Rengi &amp; Boyutu</small>
                      <div className="stock-color-picker-row">
                        <input
                          type="color"
                          value={subtitleColor.startsWith("#") ? subtitleColor : "#cbd5e1"}
                          onChange={(event) => setSubtitleColor(event.target.value)}
                          title="Alt Metin Rengi"
                        />
                        <div className="stock-font-size-control" title="Alt Başlık Font Boyutu (px)">
                          <input
                            type="number"
                            min="12"
                            max="40"
                            step="1"
                            value={subtitleFontSize}
                            onChange={(event) => setSubtitleFontSize(Math.max(12, Math.min(40, Number(event.target.value) || 20)))}
                            className="stock-font-size-input"
                          />
                          <span className="stock-font-size-unit">px</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="stock-color-presets wide">
                    {[
                      { label: "Koyu cam", value: "rgba(10, 12, 20, 0.82)" },
                      { label: "Siyah", value: "#000000" },
                      { label: "Marka", value: brandColor },
                      { label: "Şeffaf", value: "transparent" },
                    ].map((item) => <button type="button" key={item.label} className={`stock-bg-chip ${headlineBgColor === item.value ? "active" : ""}`} onClick={() => setHeadlineBgColor(item.value)}>{item.label}</button>)}
                  </div>
                </StockAccordionSection>

                <StockAccordionSection
                  id="logo"
                  title="Logo & Marka Adı"
                  summary={logoPosition === "none" ? "Gizli" : `${logoPosition === "top_right" ? "Sağ üst" : logoPosition === "top_left" ? "Sol üst" : "Alt merkez"} · ${logoSize}px${showBrandName ? " · Marka Metni" : ""}`}
                  icon={<Sparkles size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <div className="segmented-grid">
                    {[{ id: "top_right", label: "Sağ Üst" }, { id: "top_left", label: "Sol Üst" }, { id: "bottom_center", label: "Alt Merkez" }, { id: "none", label: "Gizle" }].map((position) => (
                      <button type="button" key={position.id} className={logoPosition === position.id ? "active" : ""} onClick={() => setLogoPosition(position.id as typeof logoPosition)}>{position.label}</button>
                    ))}
                  </div>
                  {logoPosition !== "none" && (
                    <>
                      <div className="slider-item">
                        <small>Logo boyutu: {logoSize}px</small>
                        <input type="range" min="60" max="240" step="5" value={logoSize} onChange={(event) => setLogoSize(Number(event.target.value))} />
                      </div>

                      <div style={{ marginTop: "10px", padding: "10px", background: "rgba(255,255,255,0.03)", borderRadius: "8px", border: "1px solid var(--border)" }}>
                        <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontWeight: 600, fontSize: "12px", marginBottom: "8px" }}>
                          <input
                            type="checkbox"
                            checked={showBrandName}
                            onChange={(e) => setShowBrandName(e.target.checked)}
                          />
                          <span>Logonun Yanında Marka Adını Göster</span>
                        </label>

                        {showBrandName && (
                          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "8px" }}>
                            <div>
                              <small style={{ display: "block", marginBottom: "4px", color: "var(--muted)", fontSize: "11px" }}>Marka Adı Metni:</small>
                              <input
                                type="text"
                                className="custom-input"
                                value={brandNameText}
                                placeholder={project?.brand.brandName || project?.name || "Marka Adı"}
                                onChange={(e) => setBrandNameText(e.target.value)}
                              />
                            </div>

                            <div style={{ display: "flex", gap: "10px", alignItems: "center", justifyContent: "space-between" }}>
                              <div>
                                <small style={{ display: "block", marginBottom: "4px", color: "var(--muted)", fontSize: "11px" }}>Yerleşim:</small>
                                <div className="segmented-grid" style={{ minWidth: "160px" }}>
                                  <button
                                    type="button"
                                    className={brandNameLayout === "row" ? "active" : ""}
                                    onClick={() => setBrandNameLayout("row")}
                                  >
                                    Yan Yana
                                  </button>
                                  <button
                                    type="button"
                                    className={brandNameLayout === "stack" ? "active" : ""}
                                    onClick={() => setBrandNameLayout("stack")}
                                  >
                                    Alt Alta
                                  </button>
                                </div>
                              </div>

                              <div>
                                <small style={{ display: "block", marginBottom: "4px", color: "var(--muted)", fontSize: "11px" }}>Metin Rengi:</small>
                                <input
                                  type="color"
                                  value={brandNameColor}
                                  onChange={(e) => setBrandNameColor(e.target.value)}
                                  style={{ height: "30px", width: "42px", padding: 0, border: "none", borderRadius: "4px", cursor: "pointer" }}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </StockAccordionSection>

                <StockAccordionSection
                  id="subtitles"
                  title="Altyazı Stili"
                  summary={
                    captionStyle === "off"
                      ? "Altyazı kapalı"
                      : `${captionStyleOptions.find((s) => s.id === captionStyle)?.name || captionStyle} · ${captionFontSize}px`
                  }
                  icon={<Subtitles size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <div className="frame-style-grid-2x2">
                    {captionStyleOptions.map((st) => (
                      <button
                        type="button"
                        key={st.id}
                        className={`frame-style-btn-compact ${captionStyle === st.id ? "selected" : ""}`}
                        onClick={() => setCaptionStyle(st.id)}
                      >
                        <span className="frame-style-btn-text">
                          <strong>{st.name}</strong>
                          <small>{st.desc}</small>
                        </span>
                        {captionStyle === st.id && <Check size={13} />}
                      </button>
                    ))}
                  </div>

                  {captionStyle !== "off" && (
                    <>
                      <div className="stock-color-presets wide" style={{ flexWrap: "wrap" }}>
                        {captionColorOptions.map((c) => (
                          <button
                            type="button"
                            key={c.id}
                            className={`stock-bg-chip ${captionColor === c.id ? "active" : ""}`}
                            onClick={() => setCaptionColor(c.id)}
                          >
                            <span
                              className="stock-caption-dot"
                              style={{ background: c.id === "brand" ? brandColor : c.hex }}
                            />
                            {c.label}
                          </button>
                        ))}
                      </div>

                      <div className="stock-vo-grid">
                        <label className="stock-field-col">
                          <small>Konum (Safe Zone)</small>
                          <select
                            className="custom-input"
                            value={captionPosition}
                            onChange={(e) => setCaptionPosition(e.target.value as StockCaptionPosition)}
                          >
                            <option value="bottom">Alt Güvenli (Önerilen)</option>
                            <option value="mid_low">Orta-Alt</option>
                            <option value="center">Tam Orta</option>
                            <option value="top_mid">Üst-Orta</option>
                          </select>
                        </label>
                        <label className="stock-field-col">
                          <small>Boyut: {captionFontSize}px</small>
                          <input
                            type="range"
                            min="36"
                            max="76"
                            step="2"
                            value={captionFontSize}
                            onChange={(e) => setCaptionFontSize(Number(e.target.value))}
                          />
                        </label>
                        <label className="stock-field-col">
                          <small>Satır Kelimesi</small>
                          <select
                            className="custom-input"
                            value={String(captionWordsPerLine)}
                            onChange={(e) => setCaptionWordsPerLine(Number(e.target.value))}
                          >
                            <option value="2">2 Kelime (Hızlı)</option>
                            <option value="3">3 Kelime (Dengeli)</option>
                            <option value="4">4 Kelime (Geniş)</option>
                          </select>
                        </label>
                        <div className="stock-field-col" style={{ justifyContent: "flex-end" }}>
                          <label className={`stock-toggle-chip ${captionUppercase ? "active" : ""}`}>
                            <input
                              type="checkbox"
                              checked={captionUppercase}
                              onChange={(e) => setCaptionUppercase(e.target.checked)}
                            />
                            <span>BÜYÜK HARF</span>
                          </label>
                        </div>
                      </div>

                      <input
                        type="text"
                        className="custom-input"
                        placeholder="Özel altyazı metni (boşsa seslendirme metnini kullanır)"
                        value={customSubtitleText}
                        onChange={(e) => setCustomSubtitleText(e.target.value)}
                      />
                    </>
                  )}
                </StockAccordionSection>

                <StockAccordionSection
                  id="audio"
                  title="Ses & Müzik Miksajı"
                  summary={musicSelection?.track.title || `Video %${Math.round(originalVolume * 100)} · Dış Ses %${Math.round(voiceVolume * 100)} · Müzik ${musicTrack === "none" ? "Kapalı" : `%${Math.round(musicVolume * 100)}`}`}
                  icon={<Music size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <div className="audio-select-row">
                    <button type="button" className={`audio-option-btn ${musicSelection ? "active" : ""}`} onClick={() => setMusicModalOpen(true)}><Music size={13} /> Müzik keşfet</button>
                    <button type="button" className={`audio-option-btn ${!musicSelection && musicTrack === "none" ? "active" : ""}`} onClick={() => { setMusicTrack("none"); setMusicSelection(null); }}><X size={13} /> Müzik yok</button>
                  </div>
                  {musicSelection && <p>{musicSelection.track.title} · Başlangıç {musicSelection.offsetSeconds.toFixed(1)} sn · Geçici render</p>}
                  <div className="slider-row">
                    <div className="slider-item"><small>Video sesi %{Math.round(originalVolume * 100)}</small><input type="range" min="0" max="1" step="0.05" value={originalVolume} onChange={(event) => setOriginalVolume(Number(event.target.value))} /></div>
                    <div className="slider-item"><small>Dış ses %{Math.round(voiceVolume * 100)}</small><input type="range" min="0" max="1.5" step="0.05" value={voiceVolume} onChange={(event) => setVoiceVolume(Number(event.target.value))} /></div>
                    {(musicSelection || musicTrack !== "none") && <div className="slider-item"><small>Müzik %{Math.round(musicVolume * 100)}</small><input type="range" min="0" max="1" step="0.05" value={musicVolume} onChange={(event) => setMusicVolume(Number(event.target.value))} /></div>}
                  </div>
                  <div className="stock-vo-delay-row">
                    <label className={`stock-toggle-chip ${autoDucking ? "active" : ""}`}>
                      <input type="checkbox" checked={autoDucking} onChange={(e) => setAutoDucking(e.target.checked)} />
                      <span>Konuşurken müziği otomatik kıs (Auto-Ducking)</span>
                    </label>
                    <label className="stock-delay-input">
                      <small>Dış ses gecikmesi (sn)</small>
                      <input
                        type="number"
                        min="0"
                        max="3"
                        step="0.1"
                        className="custom-input"
                        value={voiceDelaySeconds}
                        onChange={(e) => setVoiceDelaySeconds(Math.max(0, Math.min(3, Number(e.target.value) || 0)))}
                      />
                    </label>
                  </div>
                </StockAccordionSection>

                <StockAccordionSection
                  id="outro"
                  title="Outro"
                  summary={outros.find((outro) => outro.id === selectedOutroId)?.title || "Outro kullanılmıyor"}
                  icon={<Film size={15} />}
                  openSection={openCustomizerSection}
                  onToggle={(id) => setOpenCustomizerSection((current) => current === id ? "" : id)}
                >
                  <div className="selected-outro-summary">
                    <span><strong>{outros.find((outro) => outro.id === selectedOutroId)?.title || "Outro yok"}</strong><small>{selectedOutroId ? "Video sonunda oynatılacak" : "Video ana içerikten sonra bitecek"}</small></span>
                    <button type="button" className="button secondary" onClick={() => setOutroModalOpen(true)}>Seç / Yönet</button>
                  </div>
                </StockAccordionSection>

                {/* Save settings for this brand */}
                <div className="stock-save-settings-bar">
                  <div>
                    <strong>Firma Ayarlarını Sabitle</strong>
                    <p>Çerçeve, renkler, logo, seslendirme, altyazı, AI ve etkileşim ayarlarını bu marka için kaydet</p>
                  </div>
                  <button
                    type="button"
                    className="button secondary"
                    style={{ height: "32px", fontSize: "11px", padding: "0 10px" }}
                    onClick={handleSaveSettings}
                    disabled={savingSettings}
                  >
                    {savingSettings ? (
                      <LoaderCircle className="spin" size={13} />
                    ) : settingsSavedNotice ? (
                      <Check size={13} style={{ color: "#22c55e" }} />
                    ) : (
                      <BookmarkCheck size={13} />
                    )}
                    <span>{settingsSavedNotice ? "Kaydedildi" : "Ayarları Kaydet"}</span>
                  </button>
                </div>

                {/* Render Button */}
                <button
                  type="button"
                  className="button primary render-action-btn"
                  onClick={handleRender}
                  disabled={rendering || !timeline}
                >
                  {rendering ? (
                    <LoaderCircle className="spin" size={17} />
                  ) : (
                    <Play size={17} />
                  )}
                  <span>
                    {rendering
                      ? "Sıraya Ekleniyor..."
                      : selectedOutroId
                      ? "Çerçeveli Video + Outro Üret"
                      : "Özel Çerçeveli Videoyu Üret"}
                  </span>
                </button>

                {/* Last Rendered Success & Share Banner */}
                {lastRendered && (
                  <div className="rendered-success-box">
                    <div>
                      <Check size={16} />
                      <strong>Video başarıyla üretildi!</strong>
                    </div>
                    <div className="rendered-actions">
                      <Link
                        href={`/projects/${projectId}/publishing?assetId=${lastRendered.id}`}
                        className="button primary"
                      >
                        <Send size={14} />
                        <span>Paylaşım Planına Ekle</span>
                      </Link>
                      <a href={lastRendered.url} download className="button secondary">
                        <Download size={14} />
                        <span>İndir</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="customizer-empty">
              <Film size={40} />
              <p>Özelleştirmek için soldaki arşivden bir stok video seçin.</p>
            </div>
          )}
        </section>
      </div>

      {musicModalOpen && <MusicDiscoveryModal projectId={projectId} onClose={() => setMusicModalOpen(false)} onSelect={(selection) => { setMusicSelection(selection); setMusicTrack("none"); setMusicModalOpen(false); }} />}

      {driveModalOpen && (
        <DriveSettingsModal
          projectId={projectId}
          config={config}
          initialTab={driveModalTab}
          onClose={() => setDriveModalOpen(false)}
          onConfigured={async (_message: string, syncAfterSave?: boolean) => {
            await loadData();
            if (syncAfterSave) setTimeout(() => void handleSync(), 100);
          }}
        />
      )}

      {outroModalOpen && (
        <OutroLibraryModal
          outros={outros}
          selectedOutroId={selectedOutroId}
          uploading={uploadingOutro}
          onSelect={setSelectedOutroId}
          onUpload={handleUploadOutro}
          onDelete={(id) => void handleDeleteOutro(id)}
          onClose={() => setOutroModalOpen(false)}
        />
      )}

      {overlayModalOpen && (
        <OverlayLibraryModal
          overlays={overlays}
          selectedOverlayId={selectedOverlayId}
          uploading={uploadingOverlay}
          onSelect={setSelectedOverlayId}
          onUpload={handleUploadOverlay}
          onDelete={(id) => void handleDeleteOverlay(id)}
          onClose={() => setOverlayModalOpen(false)}
        />
      )}
    </div>
  );
}
