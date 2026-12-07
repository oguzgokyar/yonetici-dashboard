"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Compass,
  Sparkles,
  RefreshCw,
  Video,
  Layers,
  FileText,
  MessageCircle,
  Eye,
  EyeOff,
  Plus,
  Palette,
  CheckCircle2,
  Copy,
  Building2,
  Tag,
  Swords,
  Target,
  TrendingUp,
  HelpCircle,
  Zap,
  CalendarDays,
  Hash,
  Clapperboard,
  X,
  RotateCcw,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  type ColumnType,
  type IdeaType,
  IDEA_TYPE_LABELS,
} from "@/lib/strategy-constants";

import type { StrategyOverview, StrategyIdea } from "@/lib/strategy-types";
import type { BrandDocumentProvenance } from "@/lib/strategy-brand-brief";
import type {
  BrandDescriptionSource,
  BrandDescriptionWorkspace,
  SiteSource,
} from "@/lib/brand-description";
import { BrandDescriptionEditor } from "./brand-description-editor";
import { PlatformGrowthPanel } from "./platform-growth-panel";
import { SeriesPlanner } from "./series-planner";

type ColumnData = {
  suggested: StrategyIdea[];
  hidden: StrategyIdea[];
};

type PublicDescriptionRun = {
  id: string;
  projectId: string;
  mode: "ensure" | "refresh";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  baseRevision: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  artifact: {
    description: string;
    provenance: BrandDocumentProvenance;
    sources: SiteSource[];
    warnings: string[];
    generatedTextHash: string;
  } | null;
};

type CandidateArtifact = {
  runId: string;
  baseRevision: number;
  description: string;
  provenance: BrandDocumentProvenance;
  sources: SiteSource[];
  warnings: string[];
  isAlreadySaved?: boolean;
};

type StrategyResponse = {
  success: boolean;
  hasStrategy: boolean;
  strategy?: {
    brandName: string;
    brandDescription: string;
    socialChannels: string[];
    competitors: string[];
    brandIdentity: StrategyOverview["brandIdentity"];
    competitorAnalysis: StrategyOverview["competitorAnalysis"];
    audienceVoc: StrategyOverview["audienceVoc"];
    growthStrategy: StrategyOverview["growthStrategy"];
    generationStatus?: "idle" | "generating" | "completed" | "failed";
    currentRunId?: string;
    engineType?: string;
    skillsUsed?: Array<{ skill: string; role: string }>;
    updatedAt: string;
  };
  initialData?: {
    brandName: string;
    brandDescription: string;
    socialChannels: string[];
    competitors: string[];
  };
  columns: Record<ColumnType, ColumnData>;
  brandDescriptionWorkspace?: BrandDescriptionWorkspace;
  error?: string;
};

function buildBaselineKey(
  name: string,
  channels: string[],
  competitors: string,
  description: string,
): string {
  return JSON.stringify([name, channels, competitors, description]);
}

function candidateStorageKey(projectId: string): string {
  return `brand_description_candidate_${projectId}`;
}

function readStoredCandidate(projectId: string): { runId: string; baseRevision: number } | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(candidateStorageKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { runId?: unknown; baseRevision?: unknown };
    if (typeof parsed.runId === "string" && typeof parsed.baseRevision === "number") {
      return { runId: parsed.runId, baseRevision: parsed.baseRevision };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredCandidate(
  projectId: string,
  value: { runId: string; baseRevision: number } | null,
): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    if (value) {
      window.sessionStorage.setItem(candidateStorageKey(projectId), JSON.stringify(value));
    } else {
      window.sessionStorage.removeItem(candidateStorageKey(projectId));
    }
  } catch {
    // Ignore storage quota/sandbox errors
  }
}

function parseCompetitorsList(text: string): string[] {
  return text
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
}

const COLUMN_CONFIG: Record<
  ColumnType,
  {
    title: string;
    subtitle: string;
    agentBadge: string;
    agentSlug: string;
    icon: LucideIcon;
    iconBg: string;
    iconColor: string;
    defaultTarget: string;
  }
> = {
  vertical_video: {
    title: "Dikey Video",
    subtitle: "Reels / TikTok (9:16)",
    agentBadge: "Agency TikTok Strategist",
    agentSlug: "marketing-tiktok-strategist",
    icon: Video,
    iconBg: "#fdf2f8",
    iconColor: "#db2777",
    defaultTarget: "Reels / TikTok",
  },
  carousel: {
    title: "Karosel Seri",
    subtitle: "Canva Carousel (5-7 Slayt)",
    agentBadge: "Agency Carousel Engine",
    agentSlug: "marketing-carousel-growth-engine",
    icon: Layers,
    iconBg: "#eef2ff",
    iconColor: "#4f46e5",
    defaultTarget: "Instagram Carousel",
  },
  single_post: {
    title: "Tekil / İnfografik",
    subtitle: "Vurgu, Alıntı & Haber",
    agentBadge: "Agency Content Creator",
    agentSlug: "marketing-content-creator",
    icon: FileText,
    iconBg: "#ecfeff",
    iconColor: "#0891b2",
    defaultTarget: "Instagram / LinkedIn",
  },
  engagement: {
    title: "Etkileşim & Story",
    subtitle: "Anket, İkilem & DM",
    agentBadge: "Agency Community Engager",
    agentSlug: "marketing-twitter-engager",
    icon: MessageCircle,
    iconBg: "#ecfdf5",
    iconColor: "#059669",
    defaultTarget: "Instagram Story",
  },
};

type MainTab = "cockpit" | "content_ideas" | "series_planner";
type CockpitTabId = "brand_input" | "brand_identity" | "competitor_analysis" | "target_audience" | "growth_plan" | "platform_growth";

export function StrategyStudio({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [generating, setGenerating] = useState(false);
  const [generationPhase, setGenerationPhase] = useState<number>(1);
  const [savingBrand, setSavingBrand] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<StrategyResponse | null>(null);

  // Form inputs
  const [brandName, setBrandName] = useState("");
  const [socialChannels, setSocialChannels] = useState<string[]>([
    "Instagram",
    "TikTok",
    "YouTube",
  ]);
  const [competitorsText, setCompetitorsText] = useState("");

  // Single Unified Brand Description Workspace
  const [descriptionText, setDescriptionText] = useState("");
  const [descriptionRevision, setDescriptionRevision] = useState<number>(0);
  const [descriptionSource, setDescriptionSource] = useState<BrandDescriptionSource>("none");
  const [descriptionProvenance, setDescriptionProvenance] =
    useState<BrandDocumentProvenance | null>(null);
  const [descriptionSources, setDescriptionSources] = useState<SiteSource[]>([]);
  const [descriptionWarnings, setDescriptionWarnings] = useState<string[]>([]);
  const [strategyStale, setStrategyStale] = useState<boolean>(false);
  const [editing, setEditing] = useState<boolean>(false);
  const [candidateRunId, setCandidateRunId] = useState<string | null>(null);
  const [candidateOriginalText, setCandidateOriginalText] = useState<string | null>(null);
  const [availableCandidate, setAvailableCandidate] = useState<CandidateArtifact | null>(null);
  const [remoteChanged, setRemoteChanged] = useState<{
    revision: number;
    workspace: BrandDescriptionWorkspace;
  } | null>(null);
  const [activeDescriptionRun, setActiveDescriptionRun] =
    useState<BrandDescriptionWorkspace["activeRun"]>(null);
  const [latestDescriptionRun, setLatestDescriptionRun] =
    useState<BrandDescriptionWorkspace["latestRun"]>(null);
  const [descriptionSubmitting, setDescriptionSubmitting] = useState<boolean>(false);
  const [pendingDirtyPrompt, setPendingDirtyPrompt] = useState<"strategy" | "refresh" | null>(
    null,
  );
  const [baselineKey, setBaselineKey] = useState<string>("");
  const [brandFeedback, setBrandFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const activeProjectIdRef = useRef(projectId);
  const projectEpochRef = useRef(0);
  const mutationLockRef = useRef(false);
  const descriptionPollEpochRef = useRef(0);
  const ensureTriggeredEpochRef = useRef<number | null>(null);
  const latestStateRef = useRef({
    projectId,
    brandName,
    socialChannels,
    competitorsText,
    descriptionText,
    descriptionRevision,
    baselineKey,
    candidateRunId,
  });

  useEffect(() => {
    latestStateRef.current = {
      projectId,
      brandName,
      socialChannels,
      competitorsText,
      descriptionText,
      descriptionRevision,
      baselineKey,
      candidateRunId,
    };
  }, [
    projectId,
    brandName,
    socialChannels,
    competitorsText,
    descriptionText,
    descriptionRevision,
    baselineKey,
    candidateRunId,
  ]);

  // Primary 2-Tab Navigation: "Strateji Kokpiti" vs "İçerik Önerileri"
  const [mainTab, setMainTab] = useState<MainTab>("cockpit");

  // Cockpit Subtab: 5 tabs (max 2 words each)
  const [activeTab, setActiveTab] = useState<CockpitTabId>("brand_input");

  // Column Subtabs: 'suggested' or 'hidden' per column
  const [colTabs, setColTabs] = useState<Record<ColumnType, "suggested" | "hidden">>({
    vertical_video: "suggested",
    carousel: "suggested",
    single_post: "suggested",
    engagement: "suggested",
  });

  // Mobile active format selector (Quick Ideas Drawer style: 1 active column at a time on mobile)
  const [mobileActiveCol, setMobileActiveCol] = useState<ColumnType>("vertical_video");

  // Column generation loading states
  const [colLoading, setColLoading] = useState<Record<ColumnType, boolean>>({
    vertical_video: false,
    carousel: false,
    single_post: false,
    engagement: false,
  });

  // Specific topic idea generation loading
  const [topicLoading, setTopicLoading] = useState<string | null>(null);

  // Selected story step index per engagement card
  const [selectedStoryIndex, setSelectedStoryIndex] = useState<Record<string, number>>({});

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedHashtags, setCopiedHashtags] = useState(false);

  // Fikir Makinesi Modal State
  const [ideaModalOpen, setIdeaModalOpen] = useState(false);
  const [modalTargetCol, setModalTargetCol] = useState<ColumnType | "all">("all");
  const [modalIdeaType, setModalIdeaType] = useState<IdeaType | "">("");
  const [modalTopic, setModalTopic] = useState("");
  const [modalResetFirst, setModalResetFirst] = useState(false);
  const [modalSubmitting, setModalSubmitting] = useState(false);
  const [resettingIdeas, setResettingIdeas] = useState(false);

  const hydrateDescriptionWorkspace = useCallback(
    (
      ws: BrandDescriptionWorkspace,
      metadata: { name: string; channels: string[]; competitorsText: string },
    ) => {
      setDescriptionText(ws.description);
      setDescriptionRevision(ws.revision);
      setDescriptionSource(ws.source);
      setDescriptionProvenance(ws.provenance);
      setDescriptionSources(ws.sources || []);
      setDescriptionWarnings(ws.warnings || []);
      setStrategyStale(Boolean(ws.strategyStale));
      setActiveDescriptionRun(ws.activeRun ?? null);
      setLatestDescriptionRun(ws.latestRun ?? null);
      setCandidateRunId(null);
      setCandidateOriginalText(null);
      setAvailableCandidate(null);
      setRemoteChanged(null);
      setPendingDirtyPrompt(null);
      const nextBase = buildBaselineKey(
        metadata.name,
        metadata.channels,
        metadata.competitorsText,
        ws.description,
      );
      setBaselineKey(nextBase);
      latestStateRef.current = {
        ...latestStateRef.current,
        brandName: metadata.name,
        socialChannels: metadata.channels,
        competitorsText: metadata.competitorsText,
        descriptionText: ws.description,
        descriptionRevision: ws.revision,
        baselineKey: nextBase,
        candidateRunId: null,
      };
    },
    [],
  );

  const applyStrategyResponse = useCallback(
    (json: StrategyResponse, { hydrateInputs }: { hydrateInputs: boolean }) => {
      setData(json);

      if (json.hasStrategy && json.strategy) {
        if (json.strategy.generationStatus === "generating") {
          setGenerating(true);
        } else if (
          json.strategy.generationStatus === "completed" ||
          json.strategy.generationStatus === "failed" ||
          json.strategy.generationStatus === "idle"
        ) {
          setGenerating(false);
        }
      } else {
        setGenerating(false);
      }

      const ws = json.brandDescriptionWorkspace;

      if (!hydrateInputs) {
        if (ws) {
          setStrategyStale(Boolean(ws.strategyStale));
          setLatestDescriptionRun(ws.latestRun ?? null);
          const cur = latestStateRef.current;
          const isCurrentlyDirty =
            cur.baselineKey !== "" &&
            buildBaselineKey(
              cur.brandName,
              cur.socialChannels,
              cur.competitorsText,
              cur.descriptionText,
            ) !== cur.baselineKey;
          if (ws.revision !== cur.descriptionRevision) {
            if (isCurrentlyDirty || cur.candidateRunId !== null) {
              setRemoteChanged({ revision: ws.revision, workspace: ws });
            } else {
              hydrateDescriptionWorkspace(ws, {
                name: cur.brandName,
                channels: cur.socialChannels,
                competitorsText: cur.competitorsText,
              });
            }
          }
        }
        return;
      }

      let nextBrandName = "";
      let nextChannels = ["Instagram", "TikTok", "YouTube"];
      let nextCompetitorsText = "";

      if (json.hasStrategy && json.strategy) {
        nextBrandName = json.strategy.brandName || "";
        nextChannels = json.strategy.socialChannels || ["Instagram", "TikTok", "YouTube"];
        nextCompetitorsText = (json.strategy.competitors || []).join(", ");
      } else if (json.initialData) {
        nextBrandName = json.initialData.brandName || "";
        nextChannels = json.initialData.socialChannels || ["Instagram", "TikTok", "YouTube"];
        nextCompetitorsText = (json.initialData.competitors || []).join(", ");
      }

      setBrandName(nextBrandName);
      setSocialChannels(nextChannels);
      setCompetitorsText(nextCompetitorsText);
      setEditing(false);

      if (ws) {
        hydrateDescriptionWorkspace(ws, {
          name: nextBrandName,
          channels: nextChannels,
          competitorsText: nextCompetitorsText,
        });
        if (!ws.activeRun && ws.latestRun?.status === "failed") {
          setBrandFeedback({
            type: "error",
            message: ws.latestRun.error || "Marka açıklaması hazırlanamadı.",
          });
        }
      } else {
        const fallbackDesc =
          (json.hasStrategy && json.strategy?.brandDescription) ||
          json.initialData?.brandDescription ||
          "";
        hydrateDescriptionWorkspace(
          {
            description: fallbackDesc,
            revision: 0,
            source: fallbackDesc.trim() ? "legacy" : "none",
            provenance: null,
            sources: [],
            warnings: [],
            strategyStale: false,
            activeRun: null,
            latestRun: null,
          },
          {
            name: nextBrandName,
            channels: nextChannels,
            competitorsText: nextCompetitorsText,
          },
        );
      }
    },
    [hydrateDescriptionWorkspace],
  );

  const enqueueBrandDocument = useCallback(
    async (
      targetProjectId: string,
      reqEpoch: number,
      mode: "ensure" | "refresh",
      expectedRevision: number,
      retry = false,
    ): Promise<boolean> => {
      if (mutationLockRef.current) return false;
      mutationLockRef.current = true;
      setDescriptionSubmitting(true);
      setBrandFeedback(null);

      try {
        const res = await fetch(
          `/api/projects/${targetProjectId}/strategy/brand-document`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode,
              expectedRevision,
              ...(retry ? { retry: true } : {}),
            }),
          },
        );
        const json = await res.json().catch(() => ({}));
        if (
          activeProjectIdRef.current !== targetProjectId ||
          projectEpochRef.current !== reqEpoch
        ) {
          return false;
        }

        if (
          res.status === 202 ||
          (res.ok && json.success && (json.reason === "enqueued" || json.reason === "active"))
        ) {
          descriptionPollEpochRef.current += 1;
          const nextRun = json.run
            ? {
                id: json.run.id as string,
                mode: json.run.mode as "ensure" | "refresh",
                status: json.run.status as "queued" | "running",
              }
            : json.runId
            ? { id: json.runId as string, mode, status: "queued" as const }
            : null;
          setActiveDescriptionRun(nextRun);
          if (mode === "refresh" && nextRun) {
            writeStoredCandidate(targetProjectId, {
              runId: nextRun.id,
              baseRevision: expectedRevision,
            });
          }
          return true;
        }

        if (res.ok && json.success && json.reason === "failed_dedupe") {
          setLatestDescriptionRun(
            json.workspace?.latestRun ?? {
              id: json.runId || "",
              status: "failed",
              error: json.run?.error || "Marka açıklaması hazırlanamadı.",
            },
          );
          setBrandFeedback({
            type: "error",
            message: json.run?.error || "Marka açıklaması hazırlanamadı.",
          });
          return false;
        }

        if (res.ok && json.success && json.reason === "already_exists" && json.workspace) {
          const cur = latestStateRef.current;
          const isCurrentlyDirty =
            cur.baselineKey !== "" &&
            buildBaselineKey(
              cur.brandName,
              cur.socialChannels,
              cur.competitorsText,
              cur.descriptionText,
            ) !== cur.baselineKey;
          if (!isCurrentlyDirty && cur.candidateRunId === null) {
            hydrateDescriptionWorkspace(json.workspace as BrandDescriptionWorkspace, {
              name: cur.brandName,
              channels: cur.socialChannels,
              competitorsText: cur.competitorsText,
            });
          }
          return true;
        }

        setBrandFeedback({
          type: "error",
          message: json.error || "Marka açıklaması hazırlanamadı.",
        });
        return false;
      } catch (e: unknown) {
        if (
          activeProjectIdRef.current === targetProjectId &&
          projectEpochRef.current === reqEpoch
        ) {
          setBrandFeedback({
            type: "error",
            message: e instanceof Error ? e.message : "Marka açıklaması hazırlanamadı.",
          });
        }
        return false;
      } finally {
        if (
          activeProjectIdRef.current === targetProjectId &&
          projectEpochRef.current === reqEpoch
        ) {
          mutationLockRef.current = false;
          setDescriptionSubmitting(false);
        }
      }
    },
    [hydrateDescriptionWorkspace],
  );

  const loadStrategy = useCallback(
    async ({ hydrateInputs = true }: { hydrateInputs?: boolean } = {}) => {
      const reqProjectId = projectId;
      const reqEpoch = projectEpochRef.current;
      try {
        const res = await fetch(`/api/projects/${reqProjectId}/strategy`, {
          cache: "no-store",
        });
        const json: StrategyResponse = await res.json();
        if (activeProjectIdRef.current !== reqProjectId || projectEpochRef.current !== reqEpoch) {
          return null;
        }
        if (!res.ok || !json.success) {
          return null;
        }
        applyStrategyResponse(json, { hydrateInputs });
        return json;
      } catch (e) {
        console.error("Load strategy error:", e);
        return null;
      }
    },
    [projectId, applyStrategyResponse],
  );

  useEffect(() => {
    let ignore = false;
    let hydratedThisEpoch = false;
    const abortController = new AbortController();
    activeProjectIdRef.current = projectId;
    projectEpochRef.current += 1;
    descriptionPollEpochRef.current += 1;
    const reqEpoch = projectEpochRef.current;
    const reqProjectId = projectId;
    mutationLockRef.current = false;

    Promise.resolve().then(() => {
      if (
        ignore ||
        hydratedThisEpoch ||
        activeProjectIdRef.current !== reqProjectId ||
        projectEpochRef.current !== reqEpoch
      ) {
        return;
      }
      setHydrated(false);
      setLoadError(null);
      setData(null);
      setBrandName("");
      setSocialChannels(["Instagram", "TikTok", "YouTube"]);
      setCompetitorsText("");
      setDescriptionText("");
      setDescriptionRevision(0);
      setDescriptionSource("none");
      setDescriptionProvenance(null);
      setDescriptionSources([]);
      setDescriptionWarnings([]);
      setStrategyStale(false);
      setEditing(false);
      setCandidateRunId(null);
      setCandidateOriginalText(null);
      setAvailableCandidate(null);
      setRemoteChanged(null);
      setActiveDescriptionRun(null);
      setLatestDescriptionRun(null);
      setPendingDirtyPrompt(null);
      setBaselineKey("");
      setGenerating(false);
      setSavingBrand(false);
      setDescriptionSubmitting(false);
      setBrandFeedback(null);
    });

    fetch(`/api/projects/${reqProjectId}/strategy`, {
      cache: "no-store",
      signal: abortController.signal,
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as StrategyResponse;
        return { ok: res.ok, json };
      })
      .then(async ({ ok, json }) => {
        if (ignore || activeProjectIdRef.current !== reqProjectId || projectEpochRef.current !== reqEpoch) {
          return;
        }
        hydratedThisEpoch = true;
        if (!ok || !json.success) {
          const msg = json.error || "Strateji verileri yüklenemedi.";
          setHydrated(false);
          setLoadError(msg);
          setBrandFeedback({ type: "error", message: msg });
          return;
        }

        setHydrated(true);
        setLoadError(null);
        applyStrategyResponse(json, { hydrateInputs: true });

        const ws = json.brandDescriptionWorkspace;
        if (!ws) return;

        if (ws.activeRun) {
          return;
        }

        const storedCandidate = readStoredCandidate(reqProjectId);
        if (
          storedCandidate &&
          ws.latestRun?.status === "completed" &&
          ws.latestRun.id === storedCandidate.runId &&
          storedCandidate.baseRevision === ws.revision
        ) {
          try {
            const runRes = await fetch(
              `/api/projects/${reqProjectId}/strategy/brand-document?runId=${encodeURIComponent(ws.latestRun.id)}`,
              { cache: "no-store", signal: abortController.signal },
            );
            const runJson = (await runRes.json().catch(() => ({}))) as {
              success?: boolean;
              run?: PublicDescriptionRun;
            };
            if (
              ignore ||
              activeProjectIdRef.current !== reqProjectId ||
              projectEpochRef.current !== reqEpoch
            ) {
              return;
            }
            if (
              runRes.ok &&
              runJson.success &&
              runJson.run?.status === "completed" &&
              runJson.run.mode === "refresh" &&
              runJson.run.artifact &&
              runJson.run.baseRevision === ws.revision
            ) {
              const art = runJson.run.artifact;
              setDescriptionText(art.description);
              setDescriptionProvenance(art.provenance);
              setDescriptionSources(art.sources);
              setDescriptionWarnings(art.warnings);
              setDescriptionSource("ai_generated");
              setCandidateRunId(runJson.run.id);
              setCandidateOriginalText(art.description);
              latestStateRef.current = {
                ...latestStateRef.current,
                descriptionText: art.description,
                candidateRunId: runJson.run.id,
              };
              setBrandFeedback({
                type: "success",
                message:
                  "Kaydedilmemiş aday marka açıklaması geri yüklendi. Uygulamak için Bilgileri Kaydet’e basın.",
              });
              return;
            }
            writeStoredCandidate(reqProjectId, null);
          } catch {
            // Non-fatal candidate restore failure
          }
        }

        if (
          ws.source === "none" &&
          ws.description.trim() === "" &&
          ws.revision === 0 &&
          !ws.activeRun &&
          !ws.latestRun &&
          json.strategy?.generationStatus !== "generating" &&
          ensureTriggeredEpochRef.current !== reqEpoch
        ) {
          ensureTriggeredEpochRef.current = reqEpoch;
          void enqueueBrandDocument(reqProjectId, reqEpoch, "ensure", 0, false);
        }
      })
      .catch((e: unknown) => {
        if (ignore || activeProjectIdRef.current !== reqProjectId || projectEpochRef.current !== reqEpoch) {
          return;
        }
        if (e instanceof Error && e.name === "AbortError") {
          return;
        }
        console.error("Load strategy error:", e);
        const msg = e instanceof Error ? e.message : "Strateji verileri yüklenemedi.";
        setHydrated(false);
        setLoadError(msg);
        setBrandFeedback({ type: "error", message: msg });
      });

    const handleIdeaAdded = (e: Event) => {
      const customEvent = e as CustomEvent<{ idea?: StrategyIdea }>;
      if (customEvent.detail?.idea) {
        const addedIdea = customEvent.detail.idea;
        const col = addedIdea.columnType;
        setData((prev) => {
          if (!prev?.columns?.[col]) return prev;
          return {
            ...prev,
            columns: {
              ...prev.columns,
              [col]: {
                ...prev.columns[col],
                suggested: [addedIdea, ...prev.columns[col].suggested],
              },
            },
          };
        });
      }
    };

    window.addEventListener("hermes_strategy_idea_added", handleIdeaAdded);

    return () => {
      ignore = true;
      abortController.abort();
      window.removeEventListener("hermes_strategy_idea_added", handleIdeaAdded);
    };
  }, [projectId, applyStrategyResponse, enqueueBrandDocument]);

  // Polling loop when full strategy generation is in-flight
  useEffect(() => {
    if (!generating) return;
    const interval = setInterval(async () => {
      const json = await loadStrategy({ hydrateInputs: false });
      if (json?.strategy?.generationStatus === "completed") {
        setGenerating(false);
        setActiveTab("brand_identity");
      } else if (json?.strategy?.generationStatus === "failed") {
        setGenerating(false);
      }
    }, 3500);

    const phaseTimer = setInterval(() => {
      setGenerationPhase((p) => (p % 3) + 1);
    }, 7000);

    return () => {
      clearInterval(interval);
      clearInterval(phaseTimer);
    };
  }, [generating, projectId, loadStrategy]);

  // Polling loop (3s) for active brand description ensure/refresh job
  const activeDescriptionRunId = activeDescriptionRun?.id ?? null;
  useEffect(() => {
    if (!activeDescriptionRunId) return;
    const targetRunId = activeDescriptionRunId;
    const reqProjectId = projectId;
    const reqEpoch = projectEpochRef.current;
    const pollEpoch = descriptionPollEpochRef.current;
    const abortController = new AbortController();

    const interval = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/projects/${reqProjectId}/strategy/brand-document?runId=${encodeURIComponent(targetRunId)}`,
          { cache: "no-store", signal: abortController.signal },
        );
        const json = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          error?: string;
          run?: PublicDescriptionRun;
          workspace?: BrandDescriptionWorkspace;
        };

        if (
          activeProjectIdRef.current !== reqProjectId ||
          projectEpochRef.current !== reqEpoch ||
          descriptionPollEpochRef.current !== pollEpoch
        ) {
          return;
        }

        if (!res.ok || !json.success || !json.run) {
          setActiveDescriptionRun(null);
          setBrandFeedback({
            type: "error",
            message: json.error || "Marka açıklaması durumu kontrol edilemedi.",
          });
          return;
        }

        const run = json.run;
        const ws = json.workspace;
        const cur = latestStateRef.current;
        const isCurrentlyDirty =
          cur.baselineKey !== "" &&
          buildBaselineKey(
            cur.brandName,
            cur.socialChannels,
            cur.competitorsText,
            cur.descriptionText,
          ) !== cur.baselineKey;

        if (run.status === "queued" || run.status === "running") {
          setActiveDescriptionRun({
            id: run.id,
            mode: run.mode,
            status: run.status,
          });
          if (ws && ws.revision !== cur.descriptionRevision) {
            setRemoteChanged({ revision: ws.revision, workspace: ws });
          }
          return;
        }

        setActiveDescriptionRun(null);
        if (run.status === "completed") {
          setLatestDescriptionRun({ id: run.id, status: "completed", error: null });

          if (run.mode === "ensure" && ws) {
            if (!isCurrentlyDirty && cur.candidateRunId === null) {
              hydrateDescriptionWorkspace(ws, {
                name: cur.brandName,
                channels: cur.socialChannels,
                competitorsText: cur.competitorsText,
              });
              setBrandFeedback({
                type: "success",
                message: "Marka açıklaması site ve proje bilgilerinden hazırlandı.",
              });
            } else if (ws.provenance || ws.description) {
              setAvailableCandidate({
                runId: run.id,
                baseRevision: ws.revision,
                description: ws.description,
                provenance: ws.provenance ?? (run.artifact?.provenance as BrandDocumentProvenance),
                sources: ws.sources,
                warnings: ws.warnings,
                isAlreadySaved: ws.revision > cur.descriptionRevision,
              });
              if (ws.revision !== cur.descriptionRevision) {
                setRemoteChanged({ revision: ws.revision, workspace: ws });
              }
            }
          } else if (run.mode === "refresh" && run.artifact) {
            writeStoredCandidate(reqProjectId, {
              runId: run.id,
              baseRevision: run.baseRevision,
            });
            if (
              !isCurrentlyDirty &&
              cur.candidateRunId === null &&
              run.baseRevision === cur.descriptionRevision
            ) {
              const art = run.artifact;
              setDescriptionText(art.description);
              setDescriptionProvenance(art.provenance);
              setDescriptionSources(art.sources);
              setDescriptionWarnings(art.warnings);
              setDescriptionSource("ai_generated");
              setCandidateRunId(run.id);
              setCandidateOriginalText(art.description);
              latestStateRef.current = {
                ...latestStateRef.current,
                descriptionText: art.description,
                candidateRunId: run.id,
              };
              setBrandFeedback({
                type: "success",
                message:
                  "Yeni marka açıklaması taslağı hazırlandı. Mevcut kaydı güncellemek için Bilgileri Kaydet’e basın.",
              });
            } else {
              setAvailableCandidate({
                runId: run.id,
                baseRevision: run.baseRevision,
                description: run.artifact.description,
                provenance: run.artifact.provenance,
                sources: run.artifact.sources,
                warnings: run.artifact.warnings,
              });
            }
          }
          return;
        }

        if (run.status === "failed") {
          writeStoredCandidate(reqProjectId, null);
          setLatestDescriptionRun({ id: run.id, status: "failed", error: run.error });
          setBrandFeedback({
            type: "error",
            message: run.error || "Marka açıklaması hazırlanamadı.",
          });
          return;
        }

        if (run.status === "cancelled") {
          setLatestDescriptionRun({ id: run.id, status: "cancelled", error: run.error });
        }
      } catch (e: unknown) {
        if (e instanceof Error && e.name === "AbortError") {
          return;
        }
      }
    }, 3000);

    return () => {
      clearInterval(interval);
      abortController.abort();
    };
  }, [activeDescriptionRunId, projectId, hydrateDescriptionWorkspace]);

  const busyFullStrategy = generating || savingBrand || descriptionSubmitting;
  const descriptionJobActive = activeDescriptionRun !== null;
  const isDirty =
    baselineKey !== "" &&
    buildBaselineKey(brandName, socialChannels, competitorsText, descriptionText) !== baselineKey;
  const hasUnsavedChanges = isDirty || candidateRunId !== null;

  function handleDescriptionChange(nextValue: string) {
    setDescriptionText(nextValue);
    setPendingDirtyPrompt(null);
    latestStateRef.current.descriptionText = nextValue;

    if (candidateRunId !== null) {
      setDescriptionSource(
        nextValue.trim() === (candidateOriginalText ?? "").trim() ? "ai_generated" : "ai_edited",
      );
      return;
    }

    if (nextValue.trim().length === 0) {
      setDescriptionSource("manual");
      return;
    }

    if (descriptionSource === "ai_generated" || descriptionSource === "ai_edited") {
      setDescriptionSource("ai_edited");
      return;
    }

    if (descriptionSource === "none") {
      setDescriptionSource("manual");
    }
  }

  function handleApplyAvailableCandidate() {
    if (!availableCandidate) return;
    if (availableCandidate.isAlreadySaved) {
      const nextWs: BrandDescriptionWorkspace = {
        description: availableCandidate.description,
        revision: availableCandidate.baseRevision,
        source: "ai_generated",
        provenance: availableCandidate.provenance,
        sources: availableCandidate.sources,
        warnings: availableCandidate.warnings,
        strategyStale: true,
        activeRun: null,
        latestRun: latestDescriptionRun,
      };
      hydrateDescriptionWorkspace(nextWs, {
        name: brandName,
        channels: socialChannels,
        competitorsText,
      });
      setBrandFeedback({
        type: "success",
        message: "Sunucudaki yeni marka açıklaması yüklendi.",
      });
      return;
    }

    setDescriptionText(availableCandidate.description);
    setDescriptionProvenance(availableCandidate.provenance);
    setDescriptionSources(availableCandidate.sources);
    setDescriptionWarnings(availableCandidate.warnings);
    setDescriptionSource("ai_generated");
    setCandidateRunId(availableCandidate.runId);
    setCandidateOriginalText(availableCandidate.description);
    setAvailableCandidate(null);
    latestStateRef.current = {
      ...latestStateRef.current,
      descriptionText: availableCandidate.description,
      candidateRunId: availableCandidate.runId,
    };
  }

  function handleDismissAvailableCandidate() {
    writeStoredCandidate(projectId, null);
    setAvailableCandidate(null);
  }

  function handleLoadRemoteWorkspace() {
    if (!remoteChanged) return;
    hydrateDescriptionWorkspace(remoteChanged.workspace, {
      name: brandName,
      channels: socialChannels,
      competitorsText,
    });
    setBrandFeedback({
      type: "success",
      message: "Sunucudaki güncel marka açıklaması yüklendi.",
    });
  }

  async function persistBrandDescription(): Promise<BrandDescriptionWorkspace | null> {
    if (generating || savingBrand || descriptionSubmitting || !hydrated || mutationLockRef.current) {
      return null;
    }
    const trimmedName = brandName.trim();
    if (!trimmedName) {
      setBrandFeedback({ type: "error", message: "Lütfen marka adı girin." });
      return null;
    }
    if (socialChannels.length === 0) {
      setBrandFeedback({ type: "error", message: "En az bir sosyal medya kanalı seçin." });
      return null;
    }
    if (descriptionText.trim().length > 20000) {
      setBrandFeedback({
        type: "error",
        message: "Marka açıklaması en fazla 20000 karakter olabilir.",
      });
      return null;
    }

    const targetProjectId = projectId;
    const reqEpoch = projectEpochRef.current;
    const channelsSnapshot = Array.from(new Set(socialChannels));
    const competitorsSnapshot = parseCompetitorsList(competitorsText);

    mutationLockRef.current = true;
    setSavingBrand(true);
    setBrandFeedback(null);
    setPendingDirtyPrompt(null);

    try {
      const res = await fetch(`/api/projects/${targetProjectId}/strategy`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandName: trimmedName,
          socialChannels: channelsSnapshot,
          competitors: competitorsSnapshot,
          brandDescriptionWorkspace: {
            revision: descriptionRevision,
            description: descriptionText,
            generationRunId: candidateRunId ?? null,
          },
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (activeProjectIdRef.current !== targetProjectId || projectEpochRef.current !== reqEpoch) {
        return null;
      }

      if (res.ok && json.success && json.brandDescriptionWorkspace) {
        descriptionPollEpochRef.current += 1;
        const savedWs = json.brandDescriptionWorkspace as BrandDescriptionWorkspace;
        const nextCompText = competitorsSnapshot.join(", ");
        setBrandName(trimmedName);
        setSocialChannels(channelsSnapshot);
        setCompetitorsText(nextCompText);
        writeStoredCandidate(targetProjectId, null);
        hydrateDescriptionWorkspace(savedWs, {
          name: trimmedName,
          channels: channelsSnapshot,
          competitorsText: nextCompText,
        });
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            brandDescriptionWorkspace: savedWs,
            strategy: prev.strategy
              ? {
                  ...prev.strategy,
                  brandName: trimmedName,
                  brandDescription: savedWs.description,
                  socialChannels: channelsSnapshot,
                  competitors: competitorsSnapshot,
                }
              : undefined,
          };
        });
        setBrandFeedback({
          type: "success",
          message: json.message || "Bilgiler kaydedildi.",
        });
        return savedWs;
      }

      setBrandFeedback({
        type: "error",
        message: json.error || "Bilgiler kaydedilemedi.",
      });
      return null;
    } catch (e: unknown) {
      if (activeProjectIdRef.current === targetProjectId && projectEpochRef.current === reqEpoch) {
        setBrandFeedback({
          type: "error",
          message: e instanceof Error ? e.message : "Bilgiler kaydedilemedi.",
        });
      }
      return null;
    } finally {
      if (activeProjectIdRef.current === targetProjectId && projectEpochRef.current === reqEpoch) {
        mutationLockRef.current = false;
        setSavingBrand(false);
      }
    }
  }

  function handleSaveBrandOnly() {
    void persistBrandDescription();
  }

  function handleRefreshFromSite() {
    if (
      busyFullStrategy ||
      descriptionJobActive ||
      !hydrated ||
      mutationLockRef.current
    ) {
      return;
    }
    if (!brandName.trim()) {
      setBrandFeedback({ type: "error", message: "Lütfen marka adı girin." });
      return;
    }
    if (hasUnsavedChanges) {
      setPendingDirtyPrompt("refresh");
      return;
    }
    if (descriptionText.trim().length > 0) {
      let confirmed = true;
      try {
        confirmed =
          typeof window !== "undefined"
            ? window.confirm(
                "Mevcut marka açıklaması korunacak; site ve kayıtlı marka bilgilerinizden yeni bir aday taslak hazırlanacak. Devam etmek istiyor musunuz?",
              )
            : true;
      } catch {
        confirmed = true;
      }
      if (!confirmed) return;
    }
    void enqueueBrandDocument(projectId, projectEpochRef.current, "refresh", descriptionRevision);
  }

  async function handleConfirmSaveAndRefresh() {
    setPendingDirtyPrompt(null);
    const saved = await persistBrandDescription();
    if (!saved) return;
    await enqueueBrandDocument(projectId, projectEpochRef.current, "refresh", saved.revision);
  }

  function handleRetryFailedRun() {
    if (
      busyFullStrategy ||
      descriptionJobActive ||
      !hydrated ||
      mutationLockRef.current
    ) {
      return;
    }
    const mode =
      descriptionSource === "none" && descriptionRevision === 0 ? "ensure" : "refresh";
    void enqueueBrandDocument(
      projectId,
      projectEpochRef.current,
      mode,
      descriptionRevision,
      true,
    );
  }

  async function startFullStrategyPost(revisionToUse: number) {
    if (mutationLockRef.current) return;
    const targetProjectId = projectId;
    const reqEpoch = projectEpochRef.current;
    mutationLockRef.current = true;
    setGenerating(true);
    setGenerationPhase(1);
    setBrandFeedback(null);

    try {
      const res = await fetch(`/api/projects/${targetProjectId}/strategy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ descriptionRevision: revisionToUse }),
      });

      const json = await res.json().catch(() => ({}));
      if (activeProjectIdRef.current !== targetProjectId || projectEpochRef.current !== reqEpoch) {
        return;
      }

      if (res.ok && json.success) {
        const loaded = await loadStrategy({ hydrateInputs: false });
        if (loaded?.strategy?.generationStatus !== "generating") {
          setGenerating(false);
        }
        setActiveTab("brand_identity");
      } else {
        setBrandFeedback({
          type: "error",
          message:
            json.error ||
            (res.status === 409 ? "Strateji üretimi başlatılamadı." : "Strateji üretilemedi."),
        });
        const loaded = await loadStrategy({ hydrateInputs: false });
        if (loaded?.strategy?.generationStatus !== "generating") {
          setGenerating(false);
        }
      }
    } catch (err: unknown) {
      console.warn("Strateji isteği askıda kaldı veya koptu, arka plan kontrolü devrede:", err);
      const loaded = await loadStrategy({ hydrateInputs: false });
      if (activeProjectIdRef.current === targetProjectId && projectEpochRef.current === reqEpoch) {
        if (!loaded || loaded.strategy?.generationStatus !== "generating") {
          setGenerating(false);
          setBrandFeedback({
            type: "error",
            message: err instanceof Error ? err.message : "Strateji isteği tamamlanamadı.",
          });
        }
      }
    } finally {
      if (activeProjectIdRef.current === targetProjectId && projectEpochRef.current === reqEpoch) {
        mutationLockRef.current = false;
      }
    }
  }

  async function handleConfirmSaveAndProduceStrategy() {
    setPendingDirtyPrompt(null);
    const saved = await persistBrandDescription();
    if (!saved) return;
    if (!saved.description.trim()) {
      setBrandFeedback({
        type: "error",
        message: "Marka açıklaması boş; strateji üretmeden önce açıklama ekleyin.",
      });
      return;
    }
    await startFullStrategyPost(saved.revision);
  }

  async function handleGenerateFullStrategy(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (busyFullStrategy || descriptionJobActive || !hydrated || mutationLockRef.current) return;
    if (!brandName.trim()) {
      setBrandFeedback({ type: "error", message: "Lütfen bir marka / proje adı girin." });
      return;
    }
    if (!descriptionText.trim()) {
      setBrandFeedback({
        type: "error",
        message: "Strateji üretmeden önce marka açıklaması ekleyin veya hazırlanmasını bekleyin.",
      });
      return;
    }
    if (hasUnsavedChanges) {
      setPendingDirtyPrompt("strategy");
      return;
    }
    await startFullStrategyPost(descriptionRevision);
  }

  async function handleToggleHideIdea(ideaId: string) {
    // 1. Optimistic instant local state update
    setData((prev) => {
      if (!prev) return prev;
      const nextCols = { ...prev.columns };
      for (const key of Object.keys(nextCols) as ColumnType[]) {
        const col = { ...nextCols[key] };
        const foundSug = col.suggested.find((i) => i.id === ideaId);
        const foundHid = col.hidden.find((i) => i.id === ideaId);
        if (foundSug) {
          col.suggested = col.suggested.filter((i) => i.id !== ideaId);
          col.hidden = [{ ...foundSug, status: "hidden" }, ...col.hidden];
        } else if (foundHid) {
          col.hidden = col.hidden.filter((i) => i.id !== ideaId);
          col.suggested = [{ ...foundHid, status: "suggested" }, ...col.suggested];
        }
        nextCols[key] = col;
      }
      return { ...prev, columns: nextCols };
    });

    // 2. Persist to server via PATCH
    try {
      await fetch(`/api/projects/${projectId}/strategy/ideas`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ideaId, action: "toggle_hide" }),
      });
    } catch (e) {
      console.error("Toggle hide idea error:", e);
    }
  }

  function openIdeaMachineModal(target: ColumnType | "all" = "all", initialTopic: string = "") {
    setModalTargetCol(target);
    setModalTopic(initialTopic);
    setModalIdeaType("");
    setModalResetFirst(false);
    setIdeaModalOpen(true);
  }

  async function handleResetAllIdeas() {
    let proceed = true;
    try {
      proceed = typeof window !== "undefined" ? window.confirm("Tüm içerik önerileri temizlenecektir. Emin misiniz?") : true;
    } catch {
      proceed = true;
    }
    if (!proceed) return;

    setResettingIdeas(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/strategy/ideas?scope=all`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "all" }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success || res.ok) {
        setData((prev) => {
          if (!prev) return prev;
          const nextCols = { ...prev.columns };
          for (const col of ["vertical_video", "carousel", "single_post", "engagement"] as ColumnType[]) {
            nextCols[col] = { suggested: [], hidden: [] };
          }
          return { ...prev, columns: nextCols };
        });
      } else {
        alert(json.error || "Öneriler temizlenemedi.");
      }
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Öneriler temizlenemedi.");
    } finally {
      setResettingIdeas(false);
    }
  }

  async function handleResetColumnIdeas(colType: ColumnType) {
    let proceed = true;
    try {
      proceed = typeof window !== "undefined" ? window.confirm(`${COLUMN_CONFIG[colType].title} kolonundaki tüm fikirler temizlenecektir. Emin misiniz?`) : true;
    } catch {
      proceed = true;
    }
    if (!proceed) return;

    setColLoading((prev) => ({ ...prev, [colType]: true }));
    try {
      const res = await fetch(`/api/projects/${projectId}/strategy/ideas?scope=single_column&columnType=${colType}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "single_column", columnType: colType }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success || res.ok) {
        setData((prev) => {
          if (!prev) return prev;
          const nextCols = { ...prev.columns };
          nextCols[colType] = { suggested: [], hidden: [] };
          return { ...prev, columns: nextCols };
        });
      } else {
        alert(json.error || "Kolon temizlenemedi.");
      }
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Kolon temizlenemedi.");
    } finally {
      setColLoading((prev) => ({ ...prev, [colType]: false }));
    }
  }

  async function handleIdeaMachineSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (modalSubmitting) return;

    setModalSubmitting(true);
    try {
      const isAll = modalTargetCol === "all";
      const payload: Record<string, unknown> = {
        scope: isAll ? "all_columns" : "single_column",
        columnType: isAll ? undefined : modalTargetCol,
        focusTopic: modalTopic.trim(),
        ideaType: modalIdeaType || undefined,
        resetBeforeGenerate: modalResetFirst,
      };

      const res = await fetch(`/api/projects/${projectId}/strategy/ideas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success) {
        if (isAll && json.ideasByColumn) {
          setData((prev) => {
            if (!prev) return prev;
            const nextCols = { ...prev.columns };
            for (const col of Object.keys(json.ideasByColumn) as ColumnType[]) {
              const newItems = json.ideasByColumn[col] || [];
              nextCols[col] = {
                suggested: modalResetFirst ? newItems : [...newItems, ...nextCols[col].suggested],
                hidden: modalResetFirst ? [] : nextCols[col].hidden,
              };
            }
            return { ...prev, columns: nextCols };
          });
          setMainTab("content_ideas");
        } else if (!isAll && json.ideas) {
          const colType = modalTargetCol as ColumnType;
          setData((prev) => {
            if (!prev) return prev;
            const nextCols = { ...prev.columns };
            nextCols[colType] = {
              suggested: modalResetFirst ? json.ideas : [...json.ideas, ...nextCols[colType].suggested],
              hidden: modalResetFirst ? [] : nextCols[colType].hidden,
            };
            return { ...prev, columns: nextCols };
          });
          setColTabs((prev) => ({ ...prev, [colType]: "suggested" }));
          setMainTab("content_ideas");
        }
        setIdeaModalOpen(false);
      } else {
        alert("Hata: " + (json.error || "Fikir üretilemedi."));
      }
    } catch (e: unknown) {
      alert("Hata: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setModalSubmitting(false);
    }
  }

  function handleSendToGoogleVids(idea: StrategyIdea) {
    if (idea.nativeFormat === 'long_video') {
      window.alert('YouTube uzun video mevcut Vids kısa-video aktarımında desteklenmiyor. Fikri Kopyala ile bölüm akışını alın ve uzun video düzenleyicinizde kullanın; kısa video için ayrı Shorts fikri üretin.');
      return;
    }
    if (!window.confirm(`"${idea.title}" konsepti Google Vids AI Video Stüdyosu'na aktarılacak ve kart 'Gizlenmiş' sekmesine taşınacak.\n\nOnaylıyor musunuz?`)) {
      return;
    }

    if (idea.id && idea.status !== "hidden") {
      void handleToggleHideIdea(idea.id);
    }

    try {
      const cleanHook = (idea.hook || "").replace(/^["'“”]+|["'“”]+$/g, "");
      const topicText = `${idea.title}: ${idea.description}${cleanHook ? `. Kanca: "${cleanHook}"` : ""}`;
      localStorage.setItem(
        `google_vids_form_${projectId}`,
        JSON.stringify({
          topic: topicText,
        })
      );
      window.dispatchEvent(new CustomEvent("google-vids-prefill", { detail: { topic: topicText } }));
      router.push(`/projects/${projectId}/video-generation?studio=vids`);
    } catch {
      router.push(`/projects/${projectId}/video-generation?studio=vids`);
    }
  }

  async function handleGenerateMoreForColumn(columnType: ColumnType) {
    openIdeaMachineModal(columnType, "");
  }

  // Generate targeted ideas directly from a specific gap/pain point in Strateji Kokpiti
  async function handleGenerateFromTopic(topic: string, targetCol: ColumnType = "vertical_video") {
    setTopicLoading(topic);
    try {
      const res = await fetch(`/api/projects/${projectId}/strategy/ideas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ columnType: targetCol, focusTopic: topic }),
      });
      const json = await res.json();
      if (json.success && json.ideas) {
        setData((prev) => {
          if (!prev) return prev;
          const nextCols = { ...prev.columns };
          nextCols[targetCol].suggested = [
            ...json.ideas,
            ...nextCols[targetCol].suggested,
          ];
          return { ...prev, columns: nextCols };
        });
        // Switch to "İçerik Önerileri" so the user directly sees the newly generated cards!
        setMainTab("content_ideas");
        setColTabs((prev) => ({ ...prev, [targetCol]: "suggested" }));
      } else {
        alert("Hata: " + (json.error || "Fikir üretilemedi."));
      }
    } catch (e: unknown) {
      alert("Hata: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setTopicLoading(null);
    }
  }

  function buildEngagementStoryPrompt(idea: StrategyIdea, selectedStepText: string) {
    const cleanHook = (idea.hook || "").replace(/^["'“”]+|["'“”]+$/g, "");
    const isInteractive = /anket|poll|soru|quiz|ikilem|test|seçenek|doğru mu|yanlış mı/i.test(selectedStepText);

    const storyGuidelines = isInteractive
      ? `[INSTAGRAM STORY İNTERAKTİF ÇIKARTMA (STICKER) YERLEŞİM KURALI]:
- Format: 1080×1920 (9:16), TEK SAYFA Instagram Story görseli.
- ÜST GÜVENLİ ALAN: Üstten 250px boşluk bırak (profil adı, kapatma ikonu ve hikaye çizgileri için).
- ALT GÜVENLİ ALAN: Alttan 250px boşluk bırak (Instagram DM mesaj yazma çubuğu ve yanıt butonları için).
- METİN VE BAŞLIK ALANI: Ana soru ve kancayı sadece üst-orta bölgeye (y: 260px - 650px) büyük, okunaklı ve vurucu yerleştir.
- ÇIKARTMA (STICKER) ALANI: Ekranın orta ve orta-alt bölgesinde (y: 650px - 1400px) Instagram'da Anket / Soru Kutusu çıkartması yapıştırılabilmesi için EN AZ 450px yüksekliğinde temiz, metinsiz boşluk (Sticker Safe Zone) bırak! Çıkartma seçeneklerini görselin üstüne düz metin olarak yazma, çıkartma için ferah alan aç.`
      : `[INSTAGRAM STORY YERLEŞİM KURALI]:
- Format: 1080×1920 (9:16), TEK SAYFA Instagram Story görseli.
- ÜST & ALT GÜVENLİ ALAN: Üstten 250px ve alttan 250px boşluk bırak.
- ODAK NOKTASI: Ana mesajı ve yönlendirici DM aksiyonunu ekranın merkezinde temiz, yüksek kontrastlı ve okunaklı bir odak kutusuyla vurgula.`;

    return [
      `Başlık: ${idea.title}`,
      `Seçilen Story Kurgusu: ${selectedStepText}`,
      cleanHook ? `Kanca / Giriş: "${cleanHook}"` : "",
      idea.description ? `Genel Konu Özeti: ${idea.description}` : "",
      `\n${storyGuidelines}`,
    ].filter(Boolean).join("\n\n").trim();
  }

  async function handleSendToCanva(idea: StrategyIdea) {
    if (idea.nativeFormat === 'long_video') {
      window.alert('YouTube uzun video Canva Reels aktarımında desteklenmiyor. Fikri Kopyala ile bölüm akışını alın ve uzun video düzenleyicinizde kullanın; kısa video için ayrı Shorts fikri üretin.');
      return;
    }
    const cardKey = idea.id || idea.title;
    const isEngagement = idea.columnType === "engagement";
    const selectedStepIndex = selectedStoryIndex[cardKey] ?? 0;
    const selectedStepText = isEngagement && idea.structure && idea.structure.length > 0
      ? idea.structure[selectedStepIndex] || idea.description
      : "";

    const confirmMsg = isEngagement && selectedStepText
      ? `"${idea.title}" kartındaki Seçili Story (${selectedStepIndex + 1}. Adım) tekil 9:16 Story tasarımı olarak Canva Stüdyosu'na aktarılacak ve kart 'Gizlenmiş' sekmesine taşınacak.\n\nOnaylıyor musunuz?`
      : `"${idea.title}" fikri Canva Tasarım Stüdyosu'na aktarılacak ve 'Gizlenmiş' sekmesine taşınacak.\n\nOnaylıyor musunuz?`;

    if (!window.confirm(confirmMsg)) {
      return;
    }

    // 1. Automatically move idea to 'hidden' (consumed) if it has an id
    if (idea.id && idea.status !== "hidden") {
      await handleToggleHideIdea(idea.id);
    }

    // 2. Build full rich creative brief / prompt from card details
    let fullPrompt = "";
    let targetContentType = "instagram_post";
    let targetSlideCount = 1;

    if (isEngagement) {
      targetContentType = "instagram_story";
      targetSlideCount = 1; // Exactly 1 single 9:16 story
      fullPrompt = buildEngagementStoryPrompt(idea, selectedStepText || idea.description);
    } else {
      const cleanHook = (idea.hook || "").replace(/^["'“”]+|["'“”]+$/g, "");
      const structureText = idea.structure && idea.structure.length > 0
        ? `\nAkış ve Slayt Planı:\n${idea.structure.map((s, idx) => `${idx + 1}. ${s}`).join("\n")}`
        : "";

      fullPrompt = [
        `Başlık: ${idea.title}`,
        idea.targetChannel ? `Hedef Kanal: ${idea.targetChannel}` : "",
        cleanHook ? `\nKanca (Hook):\n"${cleanHook}"` : "",
        idea.description ? `\nKonu & İçerik Özeti:\n${idea.description}` : "",
        structureText,
      ].filter(Boolean).join("\n").trim();

      if (idea.columnType === "vertical_video") {
        targetContentType = "reels_video";
        targetSlideCount = 6;
      } else if (idea.columnType === "carousel") {
        targetContentType = "instagram_carousel";
        targetSlideCount = Math.max(3, Math.min(10, idea.structure?.length || 5));
      } else {
        targetContentType = "instagram_post";
        targetSlideCount = 1;
      }
    }

    try {
      const formPayload = {
        prompt: fullPrompt,
        contentType: targetContentType,
        slideCount: targetSlideCount,
        style: "minimalist_modern",
        isPrefilledFromIdea: true,
        timestamp: Date.now(),
      };
      localStorage.setItem(`canva_form_${projectId}`, JSON.stringify(formPayload));
      localStorage.setItem(`canva_prefill_${projectId}`, JSON.stringify(formPayload));
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("canva-prefill", { detail: formPayload }));
      }

      router.push(`/projects/${projectId}/image-generation?studio=canva`);
    } catch {
      router.push(`/projects/${projectId}/image-generation?studio=canva`);
    }
  }

  function copyIdeaText(idea: StrategyIdea) {
    let text = "";
    if (idea.columnType === "engagement") {
      const cardKey = idea.id || idea.title;
      const selectedStepIndex = selectedStoryIndex[cardKey] ?? 0;
      const selectedStepText = idea.structure && idea.structure.length > 0
        ? idea.structure[selectedStepIndex] || idea.description
        : idea.description;
      text = buildEngagementStoryPrompt(idea, selectedStepText);
    } else {
      const structureItems = (idea.structure || [])
        .map((step, idx) => `  ${idx + 1}. ${step}`)
        .join("\n");
      const structureBlock = structureItems ? `\n📋 Akış / Slayt Planı:\n${structureItems}` : "";
      text = `📌 ${idea.title}\n⚡ Kanca: ${idea.hook}\n📝 Açıklama: ${idea.description}${structureBlock}\n🎯 Hedef Kanal: ${idea.targetChannel || "Instagram / TikTok"}`;
    }

    navigator.clipboard.writeText(text);
    setCopiedId(idea.id || idea.title);
    setTimeout(() => setCopiedId(null), 2500);
  }

  function getCanvaPresetBadge(colType: ColumnType, idea: StrategyIdea) {
    if (colType === "vertical_video") {
      return { label: "Reels 9:16", detail: "6 Sahne", color: "#ec4899", bg: "#fdf2f8", border: "#fbcfe8" };
    }
    if (colType === "carousel") {
      const count = Math.max(3, Math.min(10, idea.structure?.length || 5));
      return { label: "Karusel 4:5", detail: `${count} Slayt`, color: "#4f46e5", bg: "#eef2ff", border: "#c7d2fe" };
    }
    if (colType === "engagement") {
      return { label: "Story 9:16", detail: "1-5 Adım", color: "#d97706", bg: "#fffbeb", border: "#fde68a" };
    }
    return { label: "Post 1:1", detail: "Tek Kare", color: "#059669", bg: "#ecfdf5", border: "#a7f3d0" };
  }

  const overview = data?.strategy;
  const hasCompletedStrategy = Boolean(
    overview?.brandIdentity?.valueProposition ||
    (data?.hasStrategy && overview?.generationStatus === "completed")
  );
  const columns = data?.columns;

  // Total count of active suggested ideas across all 4 columns
  const totalSuggestedIdeas = columns
    ? Object.values(columns).reduce((acc, col) => acc + (col.suggested?.length || 0), 0)
    : 0;

  const tabsConfig: Array<{ id: CockpitTabId; label: string; icon: LucideIcon; badge?: string }> = [
    { id: "brand_input", label: "Marka & Girdi", icon: Building2 },
    { id: "brand_identity", label: "Marka Kimliği", icon: Tag, badge: overview?.brandIdentity?.tone ? "Aktif" : undefined },
    { id: "competitor_analysis", label: "Rakip Analizi", icon: Swords, badge: overview?.competitorAnalysis ? "Fırsat" : undefined },
    { id: "target_audience", label: "Hedef Kitle", icon: Target, badge: overview?.audienceVoc ? "Persona" : undefined },
    { id: "growth_plan", label: "Genel Ritim", icon: TrendingUp, badge: overview?.growthStrategy ? "Haftalık" : undefined },
    { id: "platform_growth", label: "Platform Büyümesi", icon: TrendingUp, badge: "Agency" },
  ];

  // Helper hook categories
  const hookCategories = [
    { category: "İkilem / Ters Köşe", color: "#6d28d9", bg: "#f5f3ff", border: "#ddd6fe" },
    { category: "Sert Gerçek / FOMO", color: "#b45309", bg: "#fffbeb", border: "#fde68a" },
    { category: "Pratik Çözüm / Taktik", color: "#047857", bg: "#ecfdf5", border: "#a7f3d0" },
    { category: "Gelecek & Vizyon", color: "#0284c7", bg: "#f0f9ff", border: "#bae6fd" },
  ];

  // Helper default weekly schedule
  const defaultWeeklySchedule = [
    { day: "Pazartesi", format: "🎬 Dikey Video", focus: "Acı Noktası & Ekran Bağımlılığı Kancası (Reels)" },
    { day: "Salı", format: "💬 Story / Anket", focus: "Ebeveyn İkilemi & Soru-Cevap Etkileşimi" },
    { day: "Çarşamba", format: "📑 Canva Karosel", focus: "Adım Adım Mini STEM Deneyi (Kaydetmelik Rehber)" },
    { day: "Perşembe", format: "⚡ Hikâye / DM", focus: "Atölyeden Canlı Üretim Anı & Kayıt Çağrısı" },
    { day: "Cuma", format: "📢 Tekil / İnfografik", focus: "Yeni Nesil 2030 Becerileri & Sektörel Gerçek" },
    { day: "Cumartesi", format: "🎬 Kısa Video", focus: "Öğrenci / Proje Başarısı (Sosyal Kanıt)" },
    { day: "Pazar", format: "🧭 İlham & Vizyon", focus: "Haftalık Özet & Ebeveyne İlham Verici Mesaj" },
  ];

  // Helper hashtag groups
  const brandSlug = (brandName || "marka").toLowerCase().replace(/[^a-z0-9]/g, "");
  const hashtagGroups = [
    {
      title: "Geniş Kitle (Keşfet)",
      tags: ["#robotikkodlama", "#stemturkiye", "#cocukgelisimi", "#yapayzeka", "#egitim"],
    },
    {
      title: "Niş & Topluluk (Hedef Anne-Baba)",
      tags: ["#ekransızetkinlik", "#yaraticicocuk", "#oyunlatasarim", "#kodlayanminikler", "#montessoriturkiye"],
    },
    {
      title: "Marka & Seri Etiketleri",
      tags: [`#${brandSlug}`, `#${brandSlug}atolyesi`, `#geleceginbecerileri`],
    },
  ];

  function copyAllHashtags() {
    const allTags = hashtagGroups.flatMap((g) => g.tags).join(" ");
    navigator.clipboard.writeText(allTags);
    setCopiedHashtags(true);
    setTimeout(() => setCopiedHashtags(false), 2000);
  }

  return (
    <div className="strategy-container w-full">
      {/* ========================================================
          ANA 2 SEKME: 1. STRATEJİ KOKPİTİ | 2. İÇERİK ÖNERİLERİ
      ======================================================== */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", borderBottom: "1px solid #e2e8f0", paddingBottom: "12px" }}>
        <div className="strategy-main-nav-bar">
          <button
            type="button"
            onClick={() => setMainTab("cockpit")}
            className={`strategy-main-nav-btn ${mainTab === "cockpit" ? "active" : ""}`}
          >
            <Compass size={17} />
            <span>Strateji Kokpiti</span>
          </button>

          <button
            type="button"
            onClick={() => setMainTab("content_ideas")}
            className={`strategy-main-nav-btn ${mainTab === "content_ideas" ? "active" : ""}`}
          >
            <Sparkles size={17} />
            <span>İçerik Önerileri</span>
            <span className="strategy-main-nav-badge">
              {totalSuggestedIdeas}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMainTab("series_planner")}
            className={`strategy-main-nav-btn ${mainTab === "series_planner" ? "active" : ""}`}
          >
            <Layers size={17} />
            <span>Seri Planlayıcı</span>
          </button>
        </div>

        {/* Bilgilendirme Rozeti & Fikir Makinesi Butonu */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          {mainTab === "content_ideas" && (
            <>
              <button
                type="button"
                onClick={() => openIdeaMachineModal("all", "")}
                className="button primary text-xs"
                style={{
                  height: "34px",
                  padding: "0 13px",
                  gap: "6px",
                  fontWeight: 700,
                  background: "linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)",
                  boxShadow: "0 2px 8px rgba(99, 102, 241, 0.25)",
                }}
                title="4 kolonda aynı anda tematik içerik fikirleri üretir"
              >
                <Zap size={14} style={{ color: "#fef08a" }} />
                <span>⚡ Fikir Makinesi</span>
              </button>

              {totalSuggestedIdeas > 0 && (
                <button
                  type="button"
                  onClick={handleResetAllIdeas}
                  disabled={resettingIdeas}
                  className="button secondary text-xs"
                  style={{
                    height: "34px",
                    padding: "0 10px",
                    gap: "5px",
                    fontWeight: 600,
                    fontSize: "11.5px",
                    color: "#64748b",
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                  }}
                  title="Tüm içerik önerilerini temizler"
                >
                  {resettingIdeas ? <RefreshCw size={13} className="spin" /> : <RotateCcw size={13} />}
                  <span>{resettingIdeas ? "Temizleniyor..." : "Önerileri Temizle"}</span>
                </button>
              )}
            </>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "11px", color: "var(--muted)" }}>
            {mainTab === "cockpit" ? (
              <span>Marka girdileri, rakip açıkları ve haftalık büyüme rehberi</span>
            ) : (
              <span>4 formatlık içerik fikirleri matrisi (Reels, Karosel, Tekil, Story)</span>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================
          1. ANA SEKME: STRATEJİ KOKPİTİ
      ======================================================== */}
      {mainTab === "cockpit" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {/* Kokpit Alt Sekmeler (Maksimum 2 Kelime) */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
            <div className="cockpit-tabs-bar">
              {tabsConfig.map((tab) => {
                const TabIcon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`cockpit-tab-btn ${isActive ? "active" : ""}`}
                  >
                    <TabIcon size={14} />
                    <span>{tab.label}</span>
                    {tab.badge && <span className="cockpit-tab-badge">{tab.badge}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Alt Sekme 1: Marka & Girdi (Form İçeriği) */}
          {activeTab === "brand_input" && (
            <div className="cockpit-tab-content-panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "14px", paddingBottom: "14px", borderBottom: "1px solid #f0f0f5" }}>
                <div>
                  <h4 style={{ margin: 0, font: "700 14px 'Manrope'", color: "var(--text)" }}>Marka ve Analiz Girdileri</h4>
                  <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--muted)" }}>
                    Sosyal kanalları, rakipleri ve kayıtlı siteden hazırlanan marka açıklamasını düzenleyip stratejiyi üretin.
                  </p>
                </div>

                <div className="strategy-brand-actions">
                  <button
                    type="button"
                    onClick={handleSaveBrandOnly}
                    disabled={busyFullStrategy || !hydrated || !brandName.trim()}
                    className="button secondary text-xs"
                    style={{ fontWeight: "700" }}
                    title="Marka açıklaması, kanallar ve manuel rakipleri kaydeder"
                  >
                    {savingBrand ? <RefreshCw className="spin" size={13} /> : <CheckCircle2 size={13} style={{ color: "#10b981" }} />}
                    <span>{savingBrand ? "Kaydediliyor..." : "Bilgileri Kaydet"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRefreshFromSite}
                    disabled={busyFullStrategy || descriptionJobActive || !hydrated || !brandName.trim()}
                    className="button secondary text-xs"
                    style={{ fontWeight: "700" }}
                    title="Kayıtlı site ve proje bilgilerinden yeni aday marka açıklaması hazırlar"
                  >
                    {descriptionJobActive ? <RefreshCw className="spin" size={13} /> : <FileText size={13} style={{ color: "var(--primary)" }} />}
                    <span>{descriptionJobActive ? "Hazırlanıyor..." : "Siteden Yeniden Hazırla"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleGenerateFullStrategy}
                    disabled={busyFullStrategy || descriptionJobActive || !hydrated || !brandName.trim()}
                    className="button primary text-xs"
                    title={hasCompletedStrategy ? "Mevcut bilgilerle stratejiyi yeniden üretir" : "Marka açıklamasıyla tam stratejiyi üretir"}
                  >
                    {generating ? (
                      <>
                        <RefreshCw className="spin" size={13} />
                        <span>Strateji Üretiliyor...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={13} />
                        <span>Stratejiyi Üret</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="strategy-brand-status-bar">
                {descriptionSource === "ai_generated" ? (
                  <span className="strategy-brand-badge info">AI tarafından hazırlandı</span>
                ) : descriptionSource === "ai_edited" ? (
                  <span className="strategy-brand-badge info">AI tarafından hazırlandı, kullanıcı düzenledi</span>
                ) : descriptionSource === "legacy" ? (
                  <span className="strategy-brand-badge">Mevcut kayıtlı açıklama</span>
                ) : descriptionSource === "manual" ? (
                  <span className="strategy-brand-badge">Elle düzenlendi</span>
                ) : descriptionJobActive ? (
                  <span className="strategy-brand-badge info">Siteden hazırlanıyor...</span>
                ) : (
                  <span className="strategy-brand-badge">Henüz açıklama yok</span>
                )}

                {descriptionJobActive && (
                  <span className="strategy-brand-badge info">
                    {activeDescriptionRun?.mode === "refresh"
                      ? "Yenileme taslağı hazırlanıyor..."
                      : "İlk taslak hazırlanıyor..."}
                  </span>
                )}

                {hasUnsavedChanges && (
                  <span className="strategy-brand-badge warning">Kaydedilmemiş değişiklikler</span>
                )}

                {strategyStale && (
                  <span className="strategy-brand-badge warning">Strateji güncelleme gerekli</span>
                )}

                {latestDescriptionRun?.status === "failed" && !descriptionJobActive && (
                  <button
                    type="button"
                    onClick={handleRetryFailedRun}
                    disabled={busyFullStrategy || !hydrated}
                    className="button secondary text-xs"
                  >
                    Yeniden Dene
                  </button>
                )}
              </div>

              {pendingDirtyPrompt && (
                <div className="strategy-description-notice" role="region" aria-label="Kaydedilmemiş değişiklik onayı">
                  <span>
                    {pendingDirtyPrompt === "strategy"
                      ? "Kaydedilmemiş değişiklikleriniz var. Strateji üretmeden önce değişiklikleri kaydetmek ister misiniz?"
                      : "Kaydedilmemiş değişiklikleriniz var. Siteden yeniden hazırlama kayıtlı veriyi kullanır; önce kaydedip ardından yenilemek ister misiniz?"}
                  </span>
                  <div className="strategy-description-notice-actions">
                    <button
                      type="button"
                      className="button primary text-xs"
                      onClick={
                        pendingDirtyPrompt === "strategy"
                          ? handleConfirmSaveAndProduceStrategy
                          : handleConfirmSaveAndRefresh
                      }
                      disabled={busyFullStrategy}
                    >
                      {pendingDirtyPrompt === "strategy"
                        ? "Kaydet ve Üret"
                        : "Kaydet ve Yeniden Hazırla"}
                    </button>
                    <button
                      type="button"
                      className="button secondary text-xs"
                      onClick={() => setPendingDirtyPrompt(null)}
                      disabled={busyFullStrategy}
                    >
                      Vazgeç
                    </button>
                  </div>
                </div>
              )}

              {availableCandidate && (
                <div className="strategy-description-notice" role="status">
                  <span>
                    Yeni aday marka açıklaması hazır. Mevcut düzenlemeniz korundu.
                  </span>
                  <div className="strategy-description-notice-actions">
                    <button
                      type="button"
                      className="button primary text-xs"
                      onClick={handleApplyAvailableCandidate}
                      disabled={busyFullStrategy}
                    >
                      Yeni Taslağı Uygula
                    </button>
                    <button
                      type="button"
                      className="button secondary text-xs"
                      onClick={handleDismissAvailableCandidate}
                      disabled={busyFullStrategy}
                    >
                      Yoksay
                    </button>
                  </div>
                </div>
              )}

              {remoteChanged && !availableCandidate && (
                <div className="strategy-description-notice" role="status">
                  <span>
                    Sunucuda daha güncel bir marka açıklaması (sürüm {remoteChanged.revision}) kaydedildi; yerel düzenlemeniz korundu.
                  </span>
                  <div className="strategy-description-notice-actions">
                    <button
                      type="button"
                      className="button secondary text-xs"
                      onClick={handleLoadRemoteWorkspace}
                      disabled={busyFullStrategy}
                    >
                      Güncel Sürümü Yükle
                    </button>
                  </div>
                </div>
              )}

              {brandFeedback && (
                <div
                  role={brandFeedback.type === "error" ? "alert" : "status"}
                  className={`strategy-brand-feedback ${brandFeedback.type}`}
                >
                  {brandFeedback.message}
                </div>
              )}

              {generating && (
                <div style={{
                  margin: "0 0 16px 0",
                  padding: "16px 18px",
                  background: "linear-gradient(135deg, rgba(99, 102, 241, 0.08) 0%, rgba(168, 85, 247, 0.08) 100%)",
                  border: "1px solid rgba(99, 102, 241, 0.25)",
                  borderRadius: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px"
                }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <RefreshCw className="spin" size={17} style={{ color: "#6366f1" }} />
                      <span style={{ fontWeight: "700", fontSize: "14px", color: "#1e1b4b" }}>
                        Hermes Agent Strateji & Pazar Araştırması Yürütüyor...
                      </span>
                    </div>
                    <span style={{ fontSize: "12px", color: "#6366f1", fontWeight: "700", background: "rgba(99, 102, 241, 0.12)", padding: "2px 8px", borderRadius: "6px" }}>
                      Aşama {generationPhase} / 3
                    </span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px" }}>
                    <div style={{
                      padding: "8px 10px",
                      borderRadius: "8px",
                      background: generationPhase >= 1 ? "rgba(99, 102, 241, 0.14)" : "rgba(0,0,0,0.03)",
                      border: generationPhase === 1 ? "1px solid #6366f1" : "1px solid transparent",
                      fontSize: "11px",
                      color: generationPhase >= 1 ? "#312e81" : "#94a3b8",
                      fontWeight: generationPhase === 1 ? "700" : "500"
                    }}>
                      1. Pazar & Rakip Taraması
                    </div>
                    <div style={{
                      padding: "8px 10px",
                      borderRadius: "8px",
                      background: generationPhase >= 2 ? "rgba(99, 102, 241, 0.14)" : "rgba(0,0,0,0.03)",
                      border: generationPhase === 2 ? "1px solid #6366f1" : "1px solid transparent",
                      fontSize: "11px",
                      color: generationPhase >= 2 ? "#312e81" : "#94a3b8",
                      fontWeight: generationPhase === 2 ? "700" : "500"
                    }}>
                      2. Değer Vaadi & Kitle (VOC)
                    </div>
                    <div style={{
                      padding: "8px 10px",
                      borderRadius: "8px",
                      background: generationPhase >= 3 ? "rgba(99, 102, 241, 0.14)" : "rgba(0,0,0,0.03)",
                      border: generationPhase === 3 ? "1px solid #6366f1" : "1px solid transparent",
                      fontSize: "11px",
                      color: generationPhase >= 3 ? "#312e81" : "#94a3b8",
                      fontWeight: generationPhase === 3 ? "700" : "500"
                    }}>
                      3. 4 Formatta 12 Viral Fikir
                    </div>
                  </div>

                  <div style={{ fontSize: "11px", color: "#64748b", display: "flex", alignItems: "center", gap: "6px" }}>
                    <Sparkles size={13} style={{ color: "#6366f1", flexShrink: 0 }} />
                    <span>
                      İşlem arka planda kesintisiz çalışmaktadır. Sayfayı yenileseniz dahi devam eder ve tamamlandığında paneller otomatik güncellenir.
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleGenerateFullStrategy}>
                <div className="strategy-form-grid">
                  <div className="strategy-field">
                    <label className="strategy-field-label" htmlFor="strategy-brand-name">Marka / Proje Adı *</label>
                    <input
                      id="strategy-brand-name"
                      type="text"
                      value={brandName}
                      onChange={(e) => {
                        setBrandName(e.target.value);
                        latestStateRef.current.brandName = e.target.value;
                      }}
                      placeholder="Örn: Atölye Hanem"
                      className="strategy-input"
                      disabled={busyFullStrategy || !hydrated}
                      required
                    />
                  </div>

                  <div className="strategy-field">
                    <span id="strategy-channels-label" className="strategy-field-label">Hedef Sosyal Kanallar</span>
                    <div className="channel-tag-group" role="group" aria-labelledby="strategy-channels-label" style={{ minHeight: "40px", alignItems: "center" }}>
                      {["Instagram", "TikTok", "YouTube"].map((ch) => {
                        const isActive = socialChannels.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            disabled={busyFullStrategy || !hydrated}
                            aria-pressed={isActive}
                            onClick={() => {
                              const nextChannels = isActive
                                ? socialChannels.filter((c) => c !== ch)
                                : [...socialChannels, ch];
                              setSocialChannels(nextChannels);
                              latestStateRef.current.socialChannels = nextChannels;
                            }}
                            className={`channel-tag-chip ${isActive ? "active" : ""}`}
                          >
                            {isActive && <CheckCircle2 size={12} />}
                            <span>{ch}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="strategy-field">
                    <label className="strategy-field-label" htmlFor="strategy-competitors">Rakipler / Örnek Hesaplar</label>
                    <input
                      id="strategy-competitors"
                      type="text"
                      value={competitorsText}
                      onChange={(e) => {
                        setCompetitorsText(e.target.value);
                        latestStateRef.current.competitorsText = e.target.value;
                      }}
                      placeholder="@rakip1, @rakip2, @sektor_hesabi"
                      className="strategy-input"
                      disabled={busyFullStrategy || !hydrated}
                    />
                    <p className="strategy-brand-help" style={{ marginTop: "2px" }}>
                      Hesapları elle girin; strateji bu hesapları referans alır. Sistem hesap eklemez.
                    </p>
                  </div>
                </div>

                <BrandDescriptionEditor
                  value={descriptionText}
                  onChange={handleDescriptionChange}
                  editing={editing}
                  onEdit={() => setEditing(true)}
                  onDoneEditing={() => setEditing(false)}
                  disabled={busyFullStrategy || !hydrated}
                  placeholderText={
                    descriptionJobActive
                      ? "Marka açıklaması hazırlanıyor…"
                      : loadError
                      ? "Strateji bilgileri yüklenemedi."
                      : "Marka açıklaması henüz eklenmedi. Düzenle butonuna basarak serbestçe yazabilir veya Siteden Yeniden Hazırla ile üretebilirsiniz."
                  }
                  provenance={descriptionProvenance}
                  sources={descriptionSources}
                  warnings={descriptionWarnings}
                />
              </form>
            </div>
          )}

          {/* Alt Sekme 2: Marka Kimliği */}
          {activeTab === "brand_identity" && (
            <div className="cockpit-tab-content-panel">
              {overview?.brandIdentity ? (
                <div className="cockpit-detail-grid">
                  <div className="cockpit-detail-card highlight">
                    <div className="cockpit-detail-title">
                      <Tag size={15} style={{ color: "var(--primary)" }} />
                      <span>İletişim Tonu &amp; Üslup</span>
                    </div>
                    <div className="cockpit-detail-body">
                      <span className="cockpit-pill-tag" style={{ background: "#eef2ff", color: "#4338ca", borderColor: "#c7d2fe", fontWeight: "700" }}>
                        {overview.brandIdentity.tone}
                      </span>
                    </div>
                  </div>

                  <div className="cockpit-detail-card">
                    <div className="cockpit-detail-title">
                      <span>💡</span>
                      <span>Temel Değer Vaadi</span>
                    </div>
                    <div className="cockpit-detail-body">
                      {overview.brandIdentity.valueProposition}
                    </div>
                  </div>

                  <div className="cockpit-detail-card">
                    <div className="cockpit-detail-title">
                      <span>📍</span>
                      <span>Stratejik Konumlandırma</span>
                    </div>
                    <div className="cockpit-detail-body">
                      {overview.brandIdentity.positioning || "Belirtilmedi"}
                    </div>
                  </div>

                  <div className="cockpit-detail-card" style={{ gridColumn: "1 / -1", background: "#f8fafc" }}>
                    <div className="cockpit-detail-title">
                      <span>📢</span>
                      <span>Kilit Mesaj &amp; Slogan</span>
                    </div>
                    <div className="cockpit-detail-body" style={{ fontStyle: "italic", fontWeight: "600", color: "#1e293b" }}>
                      &ldquo;{overview.brandIdentity.keyMessaging}&rdquo;
                    </div>
                  </div>

                  {overview.brandIdentity.brandArchetype && (
                    <div className="cockpit-detail-card highlight" style={{ background: "#fefce8", borderColor: "#fef08a" }}>
                      <div className="cockpit-detail-title" style={{ color: "#854d0e" }}>
                        <span>🛡️</span>
                        <span>Marka Arketipi (Agency Brand Guardian)</span>
                      </div>
                      <div className="cockpit-detail-body" style={{ color: "#713f12", fontWeight: 700, fontSize: "13px" }}>
                        {overview.brandIdentity.brandArchetype}
                      </div>
                    </div>
                  )}

                  {overview.brandIdentity.visualDirectives && (
                    <div className="cockpit-detail-card" style={{ gridColumn: "1 / -1", background: "#f8fafc" }}>
                      <div className="cockpit-detail-title">
                        <span>🎨</span>
                        <span>Görsel Kimlik &amp; Tasarım Direktifleri</span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12px", marginTop: "4px" }}>
                        <div>
                          <strong>Estetik Yaklaşım:</strong> {overview.brandIdentity.visualDirectives.primaryAesthetic}
                        </div>
                        <div>
                          <strong>Fotoğrafik Stil:</strong> {overview.brandIdentity.visualDirectives.photoStyle}
                        </div>
                        {overview.brandIdentity.visualDirectives.forbiddenCliches?.length > 0 && (
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginTop: "2px" }}>
                            <span style={{ fontSize: "11px", color: "#dc2626", fontWeight: 700 }}>⛔ Kaçınılacak Klişeler:</span>
                            {overview.brandIdentity.visualDirectives.forbiddenCliches.map((cliche, cIdx) => (
                              <span key={cIdx} style={{ fontSize: "10.5px", background: "#fee2e2", color: "#991b1b", padding: "1px 6px", borderRadius: "4px", border: "1px solid #fecaca" }}>
                                {cliche}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8 text-sm text-gray-500">
                  Henüz strateji üretilmedi. Lütfen <strong>Marka &amp; Girdi</strong> sekmesinden stratejiyi başlatın.
                </div>
              )}
            </div>
          )}

          {/* Alt Sekme 3: Rakip Analizi (⚡ Fikir Üret Destekli) */}
          {activeTab === "competitor_analysis" && (
            <div className="cockpit-tab-content-panel">
              {overview?.competitorAnalysis ? (
                <div className="cockpit-detail-grid">
                  {/* Rakip Açıkları */}
                  <div className="cockpit-detail-card">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                      <div className="cockpit-detail-title">
                        <Swords size={15} style={{ color: "#7c3aed" }} />
                        <span>Sektör &amp; Rakip İçerik Açıkları</span>
                      </div>
                      {overview.competitorAnalysis.liveOutlierCount ? (
                        <span style={{ fontSize: "10px", fontWeight: 700, padding: "2px 7px", borderRadius: "99px", background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0" }}>
                          ✓ {overview.competitorAnalysis.liveOutlierCount} Yüksek İzlenimli Kayıt
                        </span>
                      ) : null}
                    </div>
                    {overview.competitorAnalysis.liveOutlierSummary && (
                      <p style={{ margin: "4px 0 8px", fontSize: "11px", color: "#64748b", fontStyle: "italic" }}>
                        {overview.competitorAnalysis.liveOutlierSummary}
                      </p>
                    )}
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      {(overview.competitorAnalysis.contentGaps || []).map((gap, i) => (
                        <div key={i} className="cockpit-interactive-item">
                          <span style={{ fontSize: "11.5px", color: "#334155" }}>• {gap}</span>
                          <button
                            type="button"
                            disabled={topicLoading === gap}
                            onClick={() => openIdeaMachineModal("vertical_video", gap)}
                            className="btn-topic-generate"
                            title="Bu açığa özel Fikir Makinesi'ni aç"
                          >
                            <Zap size={10} />
                            <span>Fikir Üret</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Uyarlanacak Viral Modeller */}
                  <div className="cockpit-detail-card">
                    <div className="cockpit-detail-title">
                      <Zap size={15} style={{ color: "#d97706" }} />
                      <span>Uyarlanacak Viral Modeller</span>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      {(overview.competitorAnalysis.viralPatternsToAdapt || []).length > 0 ? (
                        overview.competitorAnalysis.viralPatternsToAdapt.map((pat, i) => (
                          <div key={i} className="cockpit-interactive-item">
                            <span style={{ fontSize: "11.5px", color: "#334155" }}>✦ {pat}</span>
                            <button
                              type="button"
                              onClick={() => openIdeaMachineModal("carousel", pat)}
                              className="btn-topic-generate"
                              title="Bu viral modeli kullanarak Fikir Makinesi'ni aç"
                            >
                              <Zap size={10} />
                              <span>Fikir Üret</span>
                            </button>
                          </div>
                        ))
                      ) : (
                        <div className="text-xs text-gray-500">Ters köşe kancalar ve adım adım dönüşüm formatları.</div>
                      )}
                    </div>
                  </div>

                  {/* Farklılaşma Açısı */}
                  <div className="cockpit-detail-card highlight" style={{ gridColumn: "1 / -1", background: "#faf5ff", borderColor: "#f3e8ff" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                      <div className="cockpit-detail-title" style={{ color: "#6d28d9" }}>
                        <span>✦</span>
                        <span>Markanın Farklılaşma Açısı (Unfair Advantage)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openIdeaMachineModal("single_post", overview.competitorAnalysis.differentiationAngle)}
                        className="btn-topic-generate"
                        title="Bu farklılaşma açısıyla Fikir Makinesi'ni aç"
                      >
                        <Zap size={10} />
                        <span>Bu Açıyla Fikir Üret</span>
                      </button>
                    </div>
                    <div className="cockpit-detail-body" style={{ color: "#5b21b6", fontWeight: "600", fontSize: "13px" }}>
                      {overview.competitorAnalysis.differentiationAngle}
                    </div>
                  </div>

                  {overview.competitorAnalysis.competitorWeaknesses && overview.competitorAnalysis.competitorWeaknesses.length > 0 && (
                    <div className="cockpit-detail-card" style={{ gridColumn: "1 / -1", background: "#fff1f2", borderColor: "#fecdd3" }}>
                      <div className="cockpit-detail-title" style={{ color: "#9f1239" }}>
                        <span>⚠️</span>
                        <span>Rakiplerin En Çok Eleştirilen Eksiklikleri (Comment Mining)</span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "5px", marginTop: "4px" }}>
                        {overview.competitorAnalysis.competitorWeaknesses.map((weakness, wIdx) => (
                          <div key={wIdx} style={{ fontSize: "12px", color: "#881337" }}>
                            • {weakness}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8 text-sm text-gray-500">
                  Henüz rakip analizi üretilmedi. Lütfen <strong>Marka &amp; Girdi</strong> sekmesinden stratejiyi başlatın.
                </div>
              )}
            </div>
          )}

          {/* Alt Sekme 4: Hedef Kitle (VOC, Acı Noktaları & Kanca Laboratuvarı) */}
          {activeTab === "target_audience" && (
            <div className="cockpit-tab-content-panel">
              {overview?.audienceVoc ? (
                <div className="cockpit-detail-grid">
                  {/* Persona */}
                  <div className="cockpit-detail-card highlight" style={{ background: "#fffdfa", borderColor: "#fef3c7" }}>
                    <div className="cockpit-detail-title" style={{ color: "#b45309" }}>
                      <Target size={15} />
                      <span>Hedef Persona Profili</span>
                    </div>
                    <div className="cockpit-detail-body" style={{ color: "#78350f" }}>
                      {overview.audienceVoc.targetPersona}
                    </div>
                  </div>

                  {/* Acı Noktaları (VOC) */}
                  <div className="cockpit-detail-card">
                    <div className="cockpit-detail-title">
                      <span>⚡</span>
                      <span>Müşteri Acı Noktaları (VOC)</span>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      {(overview.audienceVoc.painPoints || []).map((pain, i) => (
                        <div key={i} className="cockpit-interactive-item">
                          <span style={{ fontSize: "11.5px", color: "#334155" }}>• {pain}</span>
                          <button
                            type="button"
                            onClick={() => openIdeaMachineModal("vertical_video", pain)}
                            className="btn-topic-generate"
                            title="Bu acı noktasına çözüm getiren Fikir Makinesi'ni aç"
                          >
                            <Zap size={10} />
                            <span>Fikir Üret</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Sıkça Sorulan Sorular / İtirazlar */}
                  <div className="cockpit-detail-card" style={{ gridColumn: "1 / -1" }}>
                    <div className="cockpit-detail-title">
                      <HelpCircle size={15} style={{ color: "#0284c7" }} />
                      <span>Sıkça Sorulan Sorular / İtirazlar</span>
                    </div>
                    <ul className="cockpit-bullet-list">
                      {(overview.audienceVoc.frequentQuestions || []).length > 0 ? (
                        overview.audienceVoc.frequentQuestions.map((q, i) => (
                          <li key={i}>{q}</li>
                        ))
                      ) : (
                        <li>Eğitim/atölye süresi ve çocuğun yaş grubuna uygunluk endişeleri.</li>
                      )}
                    </ul>
                  </div>

                  {/* Kanca (Hook) Laboratuvarı */}
                  <div className="cockpit-detail-card" style={{ gridColumn: "1 / -1", background: "#f8fafc" }}>
                    <div className="cockpit-detail-title">
                      <span>🪝</span>
                      <span>Kazanan Kanca (Hook) Laboratuvarı &amp; Psikolojik Açıları</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "8px", marginTop: "4px" }}>
                      {(overview.audienceVoc.winningHooks || []).map((hook, i) => {
                        const cleanH = hook.replace(/^["'“”]+|["'“”]+$/g, "");
                        const cat = hookCategories[i % hookCategories.length];
                        const isCopied = copiedId === cleanH;
                        return (
                          <div key={i} className="cockpit-hook-item">
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                              <span
                                className="cockpit-hook-category"
                                style={{ background: cat.bg, color: cat.color, border: `1px solid ${cat.border}`, width: "fit-content" }}
                              >
                                {cat.category}
                              </span>
                              <span style={{ fontSize: "11.5px", color: "#1e293b", fontWeight: "600" }}>
                                &ldquo;{cleanH}&rdquo;
                              </span>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                              <button
                                type="button"
                                onClick={() => openIdeaMachineModal("all", cleanH)}
                                className="btn-topic-generate"
                                style={{ padding: "3px 6px" }}
                                title="Bu kancadan Fikir Makinesi ile 4 kolonda içerik üret"
                              >
                                <Zap size={10} />
                                <span>Fikir Üret</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(cleanH);
                                  setCopiedId(cleanH);
                                  setTimeout(() => setCopiedId(null), 2000);
                                }}
                                className="btn-card-action icon-only"
                                title="Kancayı Kopyala"
                              >
                                {isCopied ? <CheckCircle2 size={12} style={{ color: "#10b981" }} /> : <Copy size={12} />}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {overview.audienceVoc.unspokenDesires && overview.audienceVoc.unspokenDesires.length > 0 && (
                    <div className="cockpit-detail-card highlight" style={{ gridColumn: "1 / -1", background: "#f0fdf4", borderColor: "#bbf7d0" }}>
                      <div className="cockpit-detail-title" style={{ color: "#166534" }}>
                        <span>💎</span>
                        <span>Dile Getirilmeyen Derin Müşteri Arzuları (Statü &amp; Duygu Tetikleyicileri)</span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "5px", marginTop: "4px" }}>
                        {overview.audienceVoc.unspokenDesires.map((desire, dIdx) => (
                          <div key={dIdx} style={{ fontSize: "12px", color: "#14532d", fontWeight: 600 }}>
                            ✦ {desire}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8 text-sm text-gray-500">
                  Henüz hedef kitle verisi üretilmedi. Lütfen <strong>Marka &amp; Girdi</strong> sekmesinden stratejiyi başlatın.
                </div>
              )}
            </div>
          )}

          {/* Alt Sekme 5: Büyüme Planı (Haftalık Şablon & Hashtag Bankası) */}
          {activeTab === "growth_plan" && (
            <div className="cockpit-tab-content-panel">
              {overview?.growthStrategy ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <div className="cockpit-detail-grid">
                    {/* Haftalık Hacim */}
                    <div className="cockpit-detail-card highlight" style={{ background: "#f0fdf4", borderColor: "#bbf7d0" }}>
                      <div className="cockpit-detail-title" style={{ color: "#166534" }}>
                        <TrendingUp size={15} />
                        <span>Haftalık Paylaşım Hacmi</span>
                      </div>
                      <div className="cockpit-detail-body" style={{ color: "#14532d", fontWeight: "600" }}>
                        {overview.growthStrategy.weeklyPostingPlan}
                      </div>
                    </div>

                    {/* İçerik Sütunları */}
                    <div className="cockpit-detail-card">
                      <div className="cockpit-detail-title">
                        <span>🏛️</span>
                        <span>Ana İçerik Sütunları (Pillars)</span>
                      </div>
                      <div className="cockpit-tags-list">
                        {(overview.growthStrategy.primaryPillars || []).map((pil, idx) => (
                          <span key={idx} className="cockpit-pill-tag" style={{ background: "#f0fdf4", color: "#166534", borderColor: "#bbf7d0" }}>
                            #{pil}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Kanal Öncelikleri */}
                    <div className="cockpit-detail-card">
                      <div className="cockpit-detail-title">
                        <span>📱</span>
                        <span>Kanal Öncelikleri</span>
                      </div>
                      <div className="cockpit-tags-list">
                        {(overview.growthStrategy.channelPriorities || socialChannels).map((ch, idx) => (
                          <span key={idx} className="cockpit-pill-tag" style={{ background: "#eff6ff", color: "#1e40af", borderColor: "#dbeafe" }}>
                            {idx + 1}. {ch}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Karşı Konulamaz Teklif (Lead Magnet) & AEO Bilgisi */}
                  {overview.growthStrategy.leadMagnetOffer && (
                    <div className="cockpit-detail-card highlight" style={{ background: "#fefce8", borderColor: "#fef08a" }}>
                      <div className="cockpit-detail-title" style={{ color: "#854d0e" }}>
                        <span>🧲</span>
                        <span>Karşı Konulamaz Teklif (Agency Lead Magnet Kurgusu)</span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12px", color: "#713f12" }}>
                        <div><strong>Teklif Kancası:</strong> &ldquo;{overview.growthStrategy.leadMagnetOffer.hook}&rdquo;</div>
                        <div><strong>Teslim Edilecek Değer:</strong> {overview.growthStrategy.leadMagnetOffer.deliverable}</div>
                        <div style={{ background: "#fef08a", padding: "4px 8px", borderRadius: "6px", fontWeight: 700, width: "fit-content" }}>
                          DM / Yorum Tetikleyici: {overview.growthStrategy.leadMagnetOffer.ctaTrigger}
                        </div>
                      </div>
                    </div>
                  )}

                  {overview.growthStrategy.contentDistributionRatio && (
                    <div className="cockpit-detail-card" style={{ background: "#f8fafc" }}>
                      <div className="cockpit-detail-title">
                        <span>📊</span>
                        <span>İçerik Dağıtım Matrisi (ToFu / MoFu / BoFu)</span>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "8px", marginTop: "6px" }}>
                        <div style={{ padding: "8px", background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "6px" }}>
                          <div style={{ fontSize: "10px", fontWeight: 700, color: "#166534" }}>TOFU (KEŞFET &amp; VİRAL)</div>
                          <div style={{ fontSize: "11.5px", fontWeight: 600, color: "#14532d", marginTop: "2px" }}>
                            {overview.growthStrategy.contentDistributionRatio.tofuAwareness}
                          </div>
                        </div>
                        <div style={{ padding: "8px", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "6px" }}>
                          <div style={{ fontSize: "10px", fontWeight: 700, color: "#1e40af" }}>MOFU (GÜVEN &amp; REHBER)</div>
                          <div style={{ fontSize: "11.5px", fontWeight: 600, color: "#1e3a8a", marginTop: "2px" }}>
                            {overview.growthStrategy.contentDistributionRatio.mofuTrust}
                          </div>
                        </div>
                        <div style={{ padding: "8px", background: "#faf5ff", border: "1px solid #e9d5ff", borderRadius: "6px" }}>
                          <div style={{ fontSize: "10px", fontWeight: 700, color: "#6b21a8" }}>BOFU (SATIŞ &amp; DÖNÜŞÜM)</div>
                          <div style={{ fontSize: "11.5px", fontWeight: 600, color: "#581c87", marginTop: "2px" }}>
                            {overview.growthStrategy.contentDistributionRatio.bofuConversion}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {overview.growthStrategy.aiSearchAeoDirective && (
                    <div className="cockpit-detail-card" style={{ gridColumn: "1 / -1", background: "#eff6ff", borderColor: "#bfdbfe" }}>
                      <div className="cockpit-detail-title" style={{ color: "#1e40af" }}>
                        <span>🌐</span>
                        <span>Yapay Zeka Arama Motoru Görünürlüğü (Agency AEO Stratejisi)</span>
                      </div>
                      <div style={{ fontSize: "12px", color: "#1e3a8a", lineHeight: "1.5" }}>
                        {overview.growthStrategy.aiSearchAeoDirective}
                      </div>
                    </div>
                  )}

                  {/* 7 Günlük Paylaşım Rutini Şablonu */}
                  <div className="cockpit-detail-card" style={{ background: "#fbfbfd" }}>
                    <div className="cockpit-detail-title">
                      <CalendarDays size={15} style={{ color: "var(--primary)" }} />
                      <span>7 Günlük Örnek İçerik Akış Rutini (Pazartesi - Pazar)</span>
                    </div>
                    <div className="cockpit-schedule-grid" style={{ marginTop: "6px" }}>
                      {defaultWeeklySchedule.map((item, idx) => (
                        <div key={idx} className="cockpit-schedule-card">
                          <div className="cockpit-schedule-day">
                            <span>{item.day}</span>
                          </div>
                          <span className="cockpit-schedule-format">{item.format}</span>
                          <p className="cockpit-schedule-focus">{item.focus}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Hashtag Bankası */}
                  <div className="cockpit-detail-card" style={{ background: "#fbfbfd" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                      <div className="cockpit-detail-title">
                        <Hash size={15} style={{ color: "#0284c7" }} />
                        <span>Sektörel Niş &amp; Keşfet Hashtag Bankası</span>
                      </div>
                      <button
                        type="button"
                        onClick={copyAllHashtags}
                        className="btn-card-action primary"
                        title="Tüm hashtagleri tek tıkla kopyala"
                      >
                        {copiedHashtags ? <CheckCircle2 size={12} style={{ color: "#10b981" }} /> : <Copy size={12} />}
                        <span>{copiedHashtags ? "Kopyalandı!" : "Tüm Etiketleri Kopyala"}</span>
                      </button>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "10px", marginTop: "8px" }}>
                      {hashtagGroups.map((group, gIdx) => (
                        <div key={gIdx} className="cockpit-hashtag-group">
                          <span className="cockpit-hashtag-group-title">{group.title}</span>
                          <div className="cockpit-hashtag-pills">
                            {group.tags.map((tag, tIdx) => (
                              <span key={tIdx} className="cockpit-hashtag-pill">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Dönüşüm Hunisi */}
                  <div className="cockpit-detail-card" style={{ background: "#f8fafc" }}>
                    <div className="cockpit-detail-title">
                      <span>🎯</span>
                      <span>Dönüşüm Hunisi (Conversion Funnel)</span>
                    </div>
                    <div className="cockpit-detail-body">
                      {overview.growthStrategy.conversionFunnel || "Farkındalık (Reels) → İlgi (Karosel/Rehber) → Güven (Story/DM) → Kayıt"}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-sm text-gray-500">
                  Henüz büyüme planı üretilmedi. Lütfen <strong>Marka &amp; Girdi</strong> sekmesinden stratejiyi başlatın.
                </div>
              )}
            </div>
          )}

          {/* Alt Sekme 6: Platform Büyümesi (Agency Swarm) */}
          {activeTab === "platform_growth" && (
            <PlatformGrowthPanel key={projectId} projectId={projectId} />
          )}
        </section>
      )}

      {/* ========================================================
          2. ANA SEKME: İÇERİK ÖNERİLERİ (İÇERİK TÜRÜ KOLON MATRİSİ)
      ======================================================== */}
      {mainTab === "content_ideas" && columns && (
        <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {/* MOBİL FORMAT SEÇİCİ BAR (Hızlı İçerik Önerileri Tarzı) */}
          <div className="ideas-mobile-format-bar">
            {(Object.keys(COLUMN_CONFIG) as ColumnType[]).map((colType) => {
              const conf = COLUMN_CONFIG[colType];
              const isSelected = mobileActiveCol === colType;
              const Icon = conf.icon;
              const count = (columns[colType]?.suggested || []).length;
              return (
                <button
                  key={colType}
                  type="button"
                  onClick={() => setMobileActiveCol(colType)}
                  className={`ideas-mobile-format-btn ${isSelected ? "selected" : ""}`}
                  style={{
                    border: isSelected ? `2px solid ${conf.iconColor}` : "1px solid #e2e8f0",
                    background: isSelected ? conf.iconBg : "#ffffff",
                    color: isSelected ? conf.iconColor : "#64748b",
                  }}
                >
                  <Icon size={16} />
                  <span style={{ fontSize: "11px", fontWeight: isSelected ? 800 : 600 }}>
                    {conf.title.split(" ")[0]}
                  </span>
                  <span
                    className="ideas-mobile-badge"
                    style={{
                      background: isSelected ? conf.iconColor : "#e2e8f0",
                      color: isSelected ? "#ffffff" : "#475569",
                    }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="kanban-grid">
            {(Object.keys(COLUMN_CONFIG) as ColumnType[]).map((colType) => {
              const conf = COLUMN_CONFIG[colType];
              const activeColTab = colTabs[colType];
              const colData = columns[colType] || { suggested: [], hidden: [] };
              const displayList = activeColTab === "suggested" ? colData.suggested : colData.hidden;
              const isColLoading = colLoading[colType];
              const IconComponent = conf.icon;
              const isMobileHidden = mobileActiveCol !== colType;

              return (
                <div key={colType} className={`kanban-column ${isMobileHidden ? "mobile-hidden-col" : ""}`}>
                  {/* Kolon Başlığı */}
                  <div className="kanban-column-header">
                    <div className="kanban-col-title-wrap">
                      <div
                        className="kanban-col-icon"
                        style={{ background: conf.iconBg, color: conf.iconColor }}
                      >
                        <IconComponent size={15} />
                      </div>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <h4 className="kanban-col-title">{conf.title}</h4>
                          <span
                            style={{
                              fontSize: "9px",
                              fontWeight: 700,
                              background: conf.iconBg,
                              color: conf.iconColor,
                              padding: "1px 5px",
                              borderRadius: "4px",
                              border: `1px solid ${conf.iconColor}33`,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {conf.agentBadge}
                          </span>
                        </div>
                        <p className="kanban-col-subtitle">{conf.subtitle}</p>
                      </div>
                    </div>
                  </div>

                  {/* Çift Sekme: Öneri vs Gizlenmiş */}
                  <div className="col-subtabs">
                    <button
                      type="button"
                      onClick={() => setColTabs((prev) => ({ ...prev, [colType]: "suggested" }))}
                      className={`col-subtab-btn ${activeColTab === "suggested" ? "active" : ""}`}
                    >
                      <span>Öneri</span>
                      <span className="col-subtab-badge">{colData.suggested.length}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setColTabs((prev) => ({ ...prev, [colType]: "hidden" }))}
                      className={`col-subtab-btn ${activeColTab === "hidden" ? "active" : ""}`}
                    >
                      <span>Gizlenmiş</span>
                      <span className="col-subtab-badge">{colData.hidden.length}</span>
                    </button>
                  </div>

                  {/* Yeni Fikir İste Butonu & Kolon Sıfırla */}
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <button
                      type="button"
                      onClick={() => handleGenerateMoreForColumn(colType)}
                      disabled={isColLoading || !brandName.trim()}
                      className="btn-request-idea"
                      style={{ flex: 1 }}
                    >
                      {isColLoading ? (
                        <>
                          <RefreshCw className="spin" size={13} />
                          <span>Yeni Fikirler Üretiliyor...</span>
                        </>
                      ) : (
                        <>
                          <Plus size={14} />
                          <span>Yeni Fikir İste</span>
                        </>
                      )}
                    </button>
                    {colData.suggested.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleResetColumnIdeas(colType)}
                        disabled={isColLoading}
                        title={`${conf.title} önerilerini temizle`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: "34px",
                          height: "34px",
                          borderRadius: "8px",
                          border: "1px solid #e2e8f0",
                          background: "#ffffff",
                          color: "#94a3b8",
                          cursor: "pointer",
                          transition: "all 0.15s ease",
                          flexShrink: 0,
                        }}
                      >
                        <RotateCcw size={12} />
                      </button>
                    )}
                  </div>

                  {/* Fikir Kartları Listesi */}
                  <div className="kanban-cards-stack">
                    {displayList.length === 0 ? (
                      <div style={{ textAlign: "center", padding: "24px 12px", background: "white", borderRadius: "10px", border: "1px dashed #cbd5e1" }}>
                        <small style={{ color: "var(--muted)", fontSize: "11px" }}>
                          {activeColTab === "suggested"
                            ? "Henüz öneri yok. Yukarıdaki butondan yeni fikir isteyebilirsiniz."
                            : "Gizlenmiş içerik bulunmuyor."}
                        </small>
                      </div>
                    ) : (
                      displayList.map((idea) => {
                        const isHidden = idea.status === "hidden";
                        const isCopied = copiedId === (idea.id || idea.title);
                        const cleanHook = (idea.hook || "").replace(/^["'“”]+|["'“”]+$/g, "");
                        return (
                          <div
                            key={idea.id || idea.title}
                            className={`kanban-card ${isHidden ? "is-hidden" : ""}`}
                          >
                            {/* Kart Başlığı */}
                            <div className="kanban-card-head">
                              <h5 className={`kanban-card-title ${isHidden ? "crossed" : ""}`}>{idea.title}</h5>
                              {idea.ideaType && (IDEA_TYPE_LABELS as any)[idea.ideaType] && (
                                <span
                                  className="kanban-type-badge"
                                  style={{
                                    background: (IDEA_TYPE_LABELS as any)[idea.ideaType].bg,
                                    color: (IDEA_TYPE_LABELS as any)[idea.ideaType].color,
                                    borderColor: (IDEA_TYPE_LABELS as any)[idea.ideaType].color + "33",
                                  }}
                                  title={(IDEA_TYPE_LABELS as any)[idea.ideaType].label}
                                >
                                  <span>{(IDEA_TYPE_LABELS as any)[idea.ideaType].icon}</span>
                                  <span>{(IDEA_TYPE_LABELS as any)[idea.ideaType].badge}</span>
                                </span>
                              )}
                            </div>

                            {/* Kanca Kutusu */}
                            <div className="kanban-hook-box">
                              <span className="kanban-hook-tag">Kanca (Hook)</span>
                              <p className="kanban-hook-quote">&ldquo;{cleanHook}&rdquo;</p>
                            </div>

                            {/* Açıklama */}
                            <p className="kanban-card-desc">{idea.description}</p>

                            {/* Akış İskeleti: Etkileşim & Story için Seçilebilir Radio Liste, Diğerleri için Accordion */}
                            {idea.structure && idea.structure.length > 0 && (
                              colType === "engagement" ? (
                                <div className="story-picker-wrap">
                                  <div className="story-picker-label">
                                    <span>Üretilecek Story (1 Adet 9:16)</span>
                                    <span style={{ fontSize: "9px", color: "#64748b", textTransform: "none", fontWeight: "normal" }}>
                                      Seçili olan Canva&apos;ya aktarılır
                                    </span>
                                  </div>
                                  <div className="story-picker-list">
                                    {idea.structure.map((storyStep, sIdx) => {
                                      const cardKey = idea.id || idea.title;
                                      const isSelected = (selectedStoryIndex[cardKey] ?? 0) === sIdx;
                                      return (
                                        <button
                                          key={sIdx}
                                          type="button"
                                          onClick={() => setSelectedStoryIndex((prev) => ({ ...prev, [cardKey]: sIdx }))}
                                          className={`story-picker-option ${isSelected ? "selected" : ""}`}
                                        >
                                          <div className="story-picker-radio" />
                                          <span className="story-picker-text">{storyStep}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ) : (
                                <details className="kanban-steps-details">
                                  <summary className="kanban-steps-summary">
                                    <span>Akış İskeleti ({idea.structure.length} Adım)</span>
                                  </summary>
                                  <ul className="kanban-steps-list">
                                    {idea.structure.map((st, sIdx) => (
                                      <li key={sIdx}>{st}</li>
                                    ))}
                                  </ul>
                                </details>
                              )
                            )}

                            {/* Alt Çubuk: Hedef Kanal, Agency Ajanı Rozeti & Aksiyon Butonları */}
                            <div className="kanban-card-footer">
                              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                <span className="kanban-channel-badge" title={idea.targetChannel}>
                                  {idea.nativeFormat === 'long_video' ? 'YouTube · Uzun video' : idea.targetChannel}
                                </span>
                                {idea.skillSource && (
                                  <span
                                    style={{
                                      fontSize: "9px",
                                      fontWeight: 700,
                                      padding: "1px 6px",
                                      borderRadius: "4px",
                                      background: "#f1f5f9",
                                      color: "#334155",
                                      border: "1px solid #cbd5e1",
                                    }}
                                    title={`Üreten Agency Uzmanı: ${idea.skillSource}`}
                                  >
                                    {idea.skillSource === "marketing-tiktok-strategist"
                                      ? "⚡ TikTok Strategist"
                                      : idea.skillSource === "marketing-carousel-growth-engine"
                                      ? "📚 Carousel Engine"
                                      : idea.skillSource === "marketing-content-creator"
                                      ? "🎨 Content Creator"
                                      : idea.skillSource === "marketing-twitter-engager"
                                      ? "💬 Community Engager"
                                      : "Agency Specialist"}
                                  </span>
                                )}
                              </div>

                              <div className="kanban-card-actions" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "6px" }}>
                                {/* Sol: İçerik türü ve Canva ön ayar rozeti */}
                                <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                  {(() => {
                                    const preset = getCanvaPresetBadge(colType, idea);
                                    return (
                                      <span
                                        style={{
                                          fontSize: "10px",
                                          fontWeight: 700,
                                          padding: "2px 6px",
                                          borderRadius: "6px",
                                          background: preset.bg,
                                          color: preset.color,
                                          border: `1px solid ${preset.border}`,
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "3px",
                                        }}
                                        title={`Canva Ön Ayarı: ${preset.label} (${preset.detail})`}
                                      >
                                        {preset.label}
                                        <small style={{ opacity: 0.8, fontWeight: 500 }}>• {preset.detail}</small>
                                      </span>
                                    );
                                  })()}
                                </div>

                                {/* Sağ: Aksiyon butonları */}
                                <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                                  <button
                                    type="button"
                                    onClick={() => idea.id && handleToggleHideIdea(idea.id)}
                                    className="btn-card-action icon-only"
                                    title={isHidden ? "Görünür Yap (Önerilere Taşı)" : "Gizle (Kullanıldı / Reddedildi)"}
                                  >
                                    {isHidden ? <Eye size={12} /> : <EyeOff size={12} />}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => copyIdeaText(idea)}
                                    className="btn-card-action icon-only"
                                    title={isCopied ? "Panoya Kopyalandı!" : "Fikri ve Akış Planını Kopyala"}
                                    style={isCopied ? { background: "#ecfdf5", borderColor: "#a7f3d0", color: "#059669" } : undefined}
                                  >
                                    {isCopied ? (
                                      <CheckCircle2 size={12} style={{ color: "#10b981" }} />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                  </button>

                                  {/* Faz 1: Dikey Video için Google Vids AI Video Stüdyosu Köprüsü */}
                                  {colType === "vertical_video" && (
                                    <button
                                      type="button"
                                      onClick={() => handleSendToGoogleVids(idea)}
                                      className="btn-card-action"
                                      style={{ background: "#fdf2f8", borderColor: "#fbcfe8", color: "#db2777", fontWeight: 700 }}
                                      title="Google Vids AI Video Stüdyosu'na Aktar (Otomatik Gizlenene Taşınır)"
                                    >
                                      <Clapperboard size={12} />
                                      <span>Vids</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleSendToCanva(idea)}
                                    className="btn-card-action primary"
                                    title={`Canva Stüdyosuna Ön Ayarlı Aktar (${getCanvaPresetBadge(colType, idea).label})`}
                                    style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "4px 8px" }}
                                  >
                                    <Palette size={12} />
                                    <span>Canva&apos;ya Aktar</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ========================================================
          3. ANA SEKME: SERİ PLANLAYICI (PROJEYE ÖZEL İÇERİK SERİSİ)
      ======================================================== */}
      {mainTab === "series_planner" && (
        <section className="cockpit-tab-content-panel">
          <SeriesPlanner projectId={projectId} />
        </section>
      )}

      {/* ========================================================
          FİKİR MAKİNESİ / TİPLEŞTİRİLMİŞ İÇERİK ÖNERİSİ MODALI
      ======================================================== */}
      {ideaModalOpen && (
        <div className="idea-machine-backdrop" onClick={() => !modalSubmitting && setIdeaModalOpen(false)}>
          <div className="idea-machine-modal" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="idea-machine-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "#f5f3ff", color: "#7c3aed", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Zap size={18} />
                </div>
                <div>
                  <h4 style={{ margin: 0, font: "700 15px 'Manrope'", color: "var(--text)" }}>
                    {modalTargetCol === "all"
                      ? "⚡ Fikir Makinesi (Tüm Kolonlar)"
                      : `${COLUMN_CONFIG[modalTargetCol].title} İçin Yeni Fikir`}
                  </h4>
                  <p style={{ margin: "2px 0 0", fontSize: "11.5px", color: "var(--muted)" }}>
                    {modalTargetCol === "all"
                      ? "4 formatta (Video, Karosel, Tekil, Story) aynı anda içerik üretin"
                      : `Sadece ${COLUMN_CONFIG[modalTargetCol].title} formatına özel 3 yeni fikir üretin`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="icon-button"
                disabled={modalSubmitting}
                onClick={() => setIdeaModalOpen(false)}
                title="Kapat"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleIdeaMachineSubmit}>
              <div className="idea-machine-body">
                {/* 1. İçerik Tipi Seçimi */}
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "var(--text)", marginBottom: "6px" }}>
                    Ne tip içerik önerisi istiyorsunuz? <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: "11px" }}>(İsteğe bağlı)</span>
                  </label>
                  <div className="idea-machine-type-grid">
                    {(Object.keys(IDEA_TYPE_LABELS) as IdeaType[]).map((tKey) => {
                      const tInfo = IDEA_TYPE_LABELS[tKey];
                      const isSelected = modalIdeaType === tKey;
                      return (
                        <button
                          key={tKey}
                          type="button"
                          disabled={modalSubmitting}
                          onClick={() => setModalIdeaType(isSelected ? "" : tKey)}
                          className={`idea-machine-type-btn ${isSelected ? "active" : ""}`}
                          style={{
                            borderColor: isSelected ? tInfo.color : "#e2e8f0",
                            background: isSelected ? tInfo.bg : "#ffffff",
                            color: isSelected ? tInfo.color : "#334155",
                          }}
                        >
                          <span style={{ fontSize: "14px" }}>{tInfo.icon}</span>
                          <span style={{ fontWeight: isSelected ? 800 : 600 }}>{tInfo.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Özel Konu / Bağlam Kutusu */}
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                    <label style={{ fontSize: "12px", fontWeight: 700, color: "var(--text)" }}>
                      Özel Konu / Anahtar Kelime <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: "11px" }}>(İsteğe bağlı)</span>
                    </label>
                    {modalTopic && (
                      <button
                        type="button"
                        onClick={() => setModalTopic("")}
                        style={{ background: "none", border: "none", color: "var(--muted)", fontSize: "11px", cursor: "pointer" }}
                      >
                        Temizle
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={modalTopic}
                    onChange={(e) => setModalTopic(e.target.value)}
                    placeholder={
                      modalIdeaType === "campaign_discount"
                        ? "Örn: Hafta sonu atölye kayıtlarında %20 erken kayıt indirimi..."
                        : modalIdeaType === "problem_solution"
                        ? "Örn: Tablet kullanımı ve çocuklarda ekran bağımlılığı..."
                        : "Örn: Tablet kullanımı, ahşap STEM robot, okul öncesi odaklanma..."
                    }
                    className="strategy-input"
                    disabled={modalSubmitting}
                    style={{ width: "100%", height: "38px", fontSize: "12.5px" }}
                  />
                  <p style={{ margin: "5px 0 0", fontSize: "11px", color: "var(--muted)", lineHeight: 1.4 }}>
                    {!modalIdeaType && !modalTopic.trim() && (
                      <span>💡 <strong>Boş bırakılırsa:</strong> Mevcut strateji ve kitle verilerine göre genel taze fikirler üretilir.</span>
                    )}
                    {modalIdeaType && !modalTopic.trim() && (
                      <span>🎯 <strong>Yalnızca tip seçildi:</strong> Seçtiğiniz tipe uygun konuları yapay zeka belirleyerek fikir üretecek.</span>
                    )}
                    {!modalIdeaType && modalTopic.trim() && (
                      <span>📝 <strong>Yalnızca konu yazıldı:</strong> Bu konuda her tipte (fayda, problem-çözüm, bilinirlik vb.) çok yönlü fikirler üretilecek.</span>
                    )}
                    {modalIdeaType && modalTopic.trim() && (
                      <span>⚡ <strong>Hem tip hem konu seçildi:</strong> Belirttiğiniz konuda doğrudan seçtiğiniz amaca yönelik nokta atışı fikirler üretilecek.</span>
                    )}
                  </p>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="idea-machine-footer" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: modalResetFirst ? "#7c3aed" : "#64748b",
                    cursor: "pointer",
                    userSelect: "none",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={modalResetFirst}
                    onChange={(e) => setModalResetFirst(e.target.checked)}
                    disabled={modalSubmitting}
                    style={{ accentColor: "#7c3aed", cursor: "pointer", width: "14px", height: "14px" }}
                  />
                  <span>{modalTargetCol === "all" ? "Mevcut önerileri sıfırla ve baştan üret" : "Bu kolondaki mevcut fikirleri sıfırla"}</span>
                </label>

                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setIdeaModalOpen(false)}
                    disabled={modalSubmitting}
                    className="button secondary text-xs"
                    style={{ height: "34px", padding: "0 12px" }}
                  >
                    Vazgeç
                  </button>

                  <button
                    type="submit"
                    disabled={modalSubmitting}
                    className="button primary text-xs"
                    style={{
                      height: "34px",
                      padding: "0 16px",
                      fontWeight: 700,
                      gap: "6px",
                      background: "linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)",
                    }}
                  >
                    {modalSubmitting ? (
                      <>
                        <RefreshCw className="spin" size={13} />
                        <span>Fikirler Üretiliyor...</span>
                      </>
                    ) : (
                      <>
                        <Zap size={13} style={{ color: "#fef08a" }} />
                        <span>
                          {modalResetFirst
                            ? (modalTargetCol === "all" ? "Sıfırla & Baştan Üret" : "Sıfırla & Yeni Üret")
                            : (modalTargetCol === "all" ? "Fikir Makinesini Çalıştır" : "Yeni Fikirleri Üret")}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
