"use client";

import { useState, useRef, useEffect } from "react";
import {
  Clapperboard,
  Clock,
  Pencil,
  Copy,
  Check,
  RefreshCw,
  LoaderCircle,
  Sparkles,
  Trash2,
  Upload,
  User,
  MapPin,
  Cpu,
  ChevronDown,
  ChevronUp,
  X,
  ExternalLink,
  ZoomIn,
  Film,
} from "lucide-react";
import {
  ensureVisualAnchors,
  type StoryboardResponse,
  type VisualMoodOption,
  type NarrativeModeOption,
  type ActiveJob,
} from "../types";
import { MAX_SCENES, SCENE_LIMITS } from "../scene-timing";

interface VidsStoryboardDeckProps {
  storyboard: StoryboardResponse | null;
  visualMood: VisualMoodOption["key"];
  narrativeMode: NarrativeModeOption;
  message?: string;
  activeAnchorGenerations?: Record<string, boolean>;
  rerollingIndex: number | null;
  revising: boolean;
  enqueueing: boolean;
  planning: boolean;
  revisionNote: string;
  setRevisionNote: (note: string) => void;
  onGenerateCharacterImage: () => void;
  onGenerateVisualAnchor?: (type: "person" | "location" | "object") => void;
  onGenerateAllVisualAnchors?: () => void;
  onUploadVisualAnchor?: (type: "person" | "location" | "object", file: File) => void;
  onRerollScene: (sceneIndex: number) => void;
  onUpdateScenePrompt: (
    sceneIndex: number,
    field: "summaryTr" | "voiceoverTr" | "dialogueTr" | "promptEn" | "onScreenTextTr",
    value: string
  ) => void;
  onUpdateSceneDuration?: (sceneIndex: number, durationSeconds: number) => void;
  onAddScene?: (afterIndex: number) => void;
  onRemoveScene?: (index: number) => void;
  engine?: "vids" | "flow";
  onUpdateMusicPrompt: (value: string) => void;
  onGenerateRevision: () => void;
  onConfirmAndEnqueue: () => void;
  onClearStoryboard: () => void;
  projectId?: string;
  activeJob?: ActiveJob | null;
}

export function VidsStoryboardDeck({
  storyboard,
  visualMood,
  narrativeMode,
  message,
  activeAnchorGenerations,
  onGenerateAllVisualAnchors,
  rerollingIndex,
  revising,
  enqueueing,
  planning,
  revisionNote,
  setRevisionNote,
  onGenerateCharacterImage,
  onGenerateVisualAnchor,
  onUploadVisualAnchor,
  onRerollScene,
  onUpdateScenePrompt,
  onUpdateSceneDuration,
  onAddScene,
  onRemoveScene,
  engine = "flow",
  onUpdateMusicPrompt,
  onGenerateRevision,
  onConfirmAndEnqueue,
  onClearStoryboard,
  projectId,
  activeJob,
}: VidsStoryboardDeckProps) {
  const [activeSceneTabIdx, setActiveSceneTabIdx] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showPromptAccordion, setShowPromptAccordion] = useState(false);
  const [lightboxAnchor, setLightboxAnchor] = useState<{
    type: "person" | "location" | "object";
    name: string;
    label: string;
    descriptionTr: string;
    visualPromptEn?: string;
    imageUrl: string;
  } | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setLightboxAnchor(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Dosya yükleme referansları
  const personFileInputRef = useRef<HTMLInputElement>(null);
  const locationFileInputRef = useRef<HTMLInputElement>(null);
  const objectFileInputRef = useRef<HTMLInputElement>(null);

  function handleCopy(text: string | undefined, key: string) {
    if (!text) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  }

  function handleFileSelected(type: "person" | "location" | "object", e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file && onUploadVisualAnchor) {
      onUploadVisualAnchor(type, file);
    }
    e.target.value = "";
  }

  const enrichedStoryboard = storyboard ? ensureVisualAnchors(storyboard) : null;
  const visualAnchors = enrichedStoryboard?.visualAnchors || {};
  const currentScene = enrichedStoryboard?.scenes?.[activeSceneTabIdx];
  const currentIdx = activeSceneTabIdx;
  const hasActiveGeneration = Boolean(activeAnchorGenerations && Object.keys(activeAnchorGenerations).length > 0);

  return (
    <section className="generation-results" style={{ width: "100%", maxWidth: "100%", boxSizing: "border-box" }}>
      <div className="results-toolbar" style={{ flexWrap: "wrap", gap: "10px" }}>
        <div>
          <h2 style={{ fontSize: "16px", margin: 0, fontWeight: 700 }}>Senaryo &amp; Sahne Planı</h2>
          <span style={{ fontSize: "12px", color: "#64748b" }}>Türkçe sahne akışını inceleyin ve üretimi onaylayın</span>
        </div>
        {storyboard && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span
              style={{
                fontSize: "12px",
                fontWeight: 700,
                padding: "4px 10px",
                borderRadius: "999px",
                background: "rgba(97, 43, 211, 0.08)",
                color: "#612bd3",
              }}
            >
              {storyboard.scenes.length} Sahne • {storyboard.totalDurationSeconds} sn
            </span>
            <button
              type="button"
              onClick={onClearStoryboard}
              style={{
                background: "none",
                border: "none",
                color: "#dc2626",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",                gap: "4px",
                padding: "4px 8px",
                borderRadius: "6px",
              }}
              title="Mevcut senaryoyu tuvalden temizler"
            >
              <Trash2 size={13} />
              <span>Sıfırla</span>
            </button>
          </div>
        )}
      </div>

      {storyboard ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px", padding: "6px 0", width: "100%" }}>
          {/* 1. Başlık & Kısa Özet Kartı */}
          <div
            style={{
              padding: "14px 16px",
              borderRadius: "12px",
              border: "1px solid #e2e8f0",
              background: "#f8fafc",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "14.5px", color: "#0f172a" }}>{storyboard.title}</strong>
              <button
                type="button"
                onClick={() => handleCopy(`${storyboard.title}\n\n${storyboard.narrativeTr}`, "story-summary")}
                style={{
                  background: copiedKey === "story-summary" ? "#ecfdf5" : "transparent",
                  border: "none",
                  color: copiedKey === "story-summary" ? "#059669" : "#64748b",
                  cursor: "pointer",
                  padding: "4px",
                  borderRadius: "6px",
                }}
                title="Başlık ve özeti kopyala"
              >
                {copiedKey === "story-summary" ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            <p style={{ margin: 0, fontSize: "13px", color: "#475569", lineHeight: 1.5 }}>
              {storyboard.narrativeTr}
            </p>
          </div>

          {/* 2. 3 Boyutlu Referans Çıpaları Paneli (Kişi • Mekan • Obje) */}
          <div
            style={{
              padding: "14px",
              borderRadius: "12px",
              border: "1px solid #e0e7ff",
              background: "#faf5ff",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <span style={{ fontSize: "13px", fontWeight: 700, color: "#581c87", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <Sparkles size={14} color="#7e22ce" />
                  Referans Görseller (Google Vids Omni Çipleri)
                </span>
                <span style={{ fontSize: "11px", color: "#6b21a8", fontWeight: 500, display: "block", marginTop: "2px" }}>
                  Kişi, ortam ve maket düzenini kilitler (Maks. 3 çip)
                </span>
              </div>
              {onGenerateAllVisualAnchors && (
                <button
                  type="button"
                  onClick={onGenerateAllVisualAnchors}
                  disabled={hasActiveGeneration}
                  style={{
                    fontSize: "11.5px",
                    fontWeight: 700,
                    padding: "5px 12px",
                    borderRadius: "7px",
                    border: "1px solid #a855f7",
                    background: hasActiveGeneration ? "#f3e8ff" : "#7e22ce",
                    color: hasActiveGeneration ? "#7e22ce" : "#ffffff",
                    cursor: hasActiveGeneration ? "not-allowed" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    boxShadow: "0 1px 3px rgba(126, 34, 206, 0.2)",
                  }}
                  title="3 referans görselini de aynı anda paralel üretir"
                >
                  {hasActiveGeneration ? <LoaderCircle size={12} className="spin" /> : <Sparkles size={12} />}
                  {hasActiveGeneration ? "Üretiliyor..." : "✨ 3 Referansı da Üret"}
                </button>
              )}
            </div>

            {message && (
              <div
                style={{
                  fontSize: "12px",
                  padding: "7px 12px",
                  borderRadius: "8px",
                  background: message.includes("hata") || message.includes("Hata") || message.includes("bulunamadı") ? "#fee2e2" : "#f0fdf4",
                  color: message.includes("hata") || message.includes("Hata") || message.includes("bulunamadı") ? "#991b1b" : "#166534",
                  border: `1px solid ${message.includes("hata") || message.includes("Hata") || message.includes("bulunamadı") ? "#fecaca" : "#bbf7d0"}`,
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontWeight: 600,
                }}
              >
                {hasActiveGeneration ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
                <span>{message}</span>
              </div>
            )}

            {/* Gizli Dosya Girişleri */}
            <input type="file" ref={personFileInputRef} accept="image/*" style={{ display: "none" }} onChange={(e) => handleFileSelected("person", e)} />
            <input type="file" ref={locationFileInputRef} accept="image/*" style={{ display: "none" }} onChange={(e) => handleFileSelected("location", e)} />
            <input type="file" ref={objectFileInputRef} accept="image/*" style={{ display: "none" }} onChange={(e) => handleFileSelected("object", e)} />

            {/* 3 Sütunlu Responsive Grid */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                gap: "10px",
                width: "100%",
              }}
            >
              {/* Kart A: Kişi / Karakter */}
              {(() => {
                const person = visualAnchors.person || (storyboard.characterAnchor ? {
                  name: storyboard.characterAnchor.name,
                  descriptionTr: storyboard.characterAnchor.archetypeTr,
                  visualPromptEn: storyboard.characterAnchor.masterVisualPromptEn,
                  imageUrl: storyboard.characterAnchor.referenceImageUrl,
                } : null);
                const isGen = Boolean(activeAnchorGenerations?.person);
                return (
                  <div style={{ background: "#ffffff", padding: "10px 12px", borderRadius: "10px", border: "1px solid #e9d5ff", display: "flex", gap: "10px", alignItems: "center" }}>
                    <div
                      onClick={() => {
                        if (person?.imageUrl) {
                          setLightboxAnchor({
                            type: "person",
                            name: person.name || "Kişi / Karakter",
                            label: "Kişi • 3 Açılı Turnaround",
                            descriptionTr: person.descriptionTr || "Karakter DNA'sı",
                            visualPromptEn: person.visualPromptEn,
                            imageUrl: person.imageUrl,
                          });
                        }
                      }}
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "8px",
                        overflow: "hidden",
                        background: "#f3e8ff",
                        border: "1px solid #d8b4fe",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: person?.imageUrl ? "zoom-in" : "default",
                        position: "relative",
                      }}
                      title={person?.imageUrl ? "Tam ekran incelemek için tıklayın" : undefined}
                    >
                      {person?.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={person.imageUrl} alt="Kişi" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      ) : (
                        <User size={22} color="#9333ea" />
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                        <strong style={{ fontSize: "12px", color: "#1e1b4b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {person?.name || "Kişi / Karakter"}
                        </strong>
                        {person?.imageUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onGenerateVisualAnchor) onGenerateVisualAnchor("person");
                              else onGenerateCharacterImage();
                            }}
                            disabled={isGen}
                            title="Prompt özelliklerini koruyarak farklı bir varyasyon üret (Yenile)"
                            style={{
                              padding: "2px 4px",
                              borderRadius: "4px",
                              border: "1px solid #e9d5ff",
                              background: isGen ? "#f3e8ff" : "#faf5ff",
                              color: "#7e22ce",
                              cursor: isGen ? "not-allowed" : "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <RefreshCw size={11} className={isGen ? "spin" : ""} />
                          </button>
                        )}
                      </div>
                      <span style={{ fontSize: "11px", color: "#6b7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {person?.descriptionTr || "Karakter DNA'sı"}
                      </span>
                      <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                        <button
                          type="button"
                          onClick={() => {
                            if (onGenerateVisualAnchor) onGenerateVisualAnchor("person");
                            else onGenerateCharacterImage();
                          }}
                          disabled={isGen}
                          style={{ fontSize: "10.5px", padding: "2px 6px", borderRadius: "5px", border: "1px solid #c084fc", background: "#fdf4ff", color: "#7e22ce", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px" }}
                        >
                          {isGen ? <LoaderCircle size={10} className="spin" /> : <Sparkles size={10} />}
                          {person?.imageUrl ? "Yenile" : "Üret"}
                        </button>
                        <button
                          type="button"
                          onClick={() => personFileInputRef.current?.click()}
                          style={{ fontSize: "10.5px", padding: "2px 6px", borderRadius: "5px", border: "1px solid #cbd5e1", background: "#f8fafc", color: "#475569", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px" }}
                        >
                          <Upload size={10} /> Yükle
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Kart B: Mekan / Ortam */}
              {(() => {
                const loc = visualAnchors.location;
                const isGen = Boolean(activeAnchorGenerations?.location);
                return (
                  <div style={{ background: "#ffffff", padding: "10px 12px", borderRadius: "10px", border: "1px solid #e9d5ff", display: "flex", gap: "10px", alignItems: "center" }}>
                    <div
                      onClick={() => {
                        if (loc?.imageUrl) {
                          setLightboxAnchor({
                            type: "location",
                            name: loc.name || "Mekan / Atölye",
                            label: "Mekan • Atölye İstasyonu",
                            descriptionTr: loc.descriptionTr || "Ortam ve Işık (İnsansız)",
                            visualPromptEn: loc.visualPromptEn,
                            imageUrl: loc.imageUrl,
                          });
                        }
                      }}
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "8px",
                        overflow: "hidden",
                        background: "#f3e8ff",
                        border: "1px solid #d8b4fe",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: loc?.imageUrl ? "zoom-in" : "default",
                        position: "relative",
                      }}
                      title={loc?.imageUrl ? "Tam ekran incelemek için tıklayın" : undefined}
                    >
                      {loc?.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={loc.imageUrl} alt="Mekan" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      ) : (
                        <MapPin size={22} color="#9333ea" />
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                        <strong style={{ fontSize: "12px", color: "#1e1b4b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {loc?.name || "Mekan / Atölye"}
                        </strong>
                        {loc?.imageUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onGenerateVisualAnchor) onGenerateVisualAnchor("location");
                            }}
                            disabled={isGen}
                            title="Prompt özelliklerini koruyarak farklı bir varyasyon üret (Yenile)"
                            style={{
                              padding: "2px 4px",
                              borderRadius: "4px",
                              border: "1px solid #e9d5ff",
                              background: isGen ? "#f3e8ff" : "#faf5ff",
                              color: "#7e22ce",
                              cursor: isGen ? "not-allowed" : "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <RefreshCw size={11} className={isGen ? "spin" : ""} />
                          </button>
                        )}
                      </div>
                      <span style={{ fontSize: "11px", color: "#6b7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {loc?.descriptionTr || "Ortam ve Işık"}
                      </span>
                      <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                        <button
                          type="button"
                          onClick={() => onGenerateVisualAnchor && onGenerateVisualAnchor("location")}
                          disabled={isGen}
                          style={{ fontSize: "10.5px", padding: "2px 6px", borderRadius: "5px", border: "1px solid #c084fc", background: "#fdf4ff", color: "#7e22ce", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px" }}
                        >
                          {isGen ? <LoaderCircle size={10} className="spin" /> : <Sparkles size={10} />}
                          {loc?.imageUrl ? "Yenile" : "Üret"}
                        </button>
                        <button
                          type="button"
                          onClick={() => locationFileInputRef.current?.click()}
                          style={{ fontSize: "10.5px", padding: "2px 6px", borderRadius: "5px", border: "1px solid #cbd5e1", background: "#f8fafc", color: "#475569", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px" }}
                        >
                          <Upload size={10} /> Yükle
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Kart C: Obje / Maket (Fiziksel Düzenek) */}
              {(() => {
                const obj = visualAnchors.object;
                const isGen = Boolean(activeAnchorGenerations?.object);
                return (
                  <div style={{ background: "#ffffff", padding: "10px 12px", borderRadius: "10px", border: "1px solid #e9d5ff", display: "flex", gap: "10px", alignItems: "center" }}>
                    <div
                      onClick={() => {
                        if (obj?.imageUrl) {
                          setLightboxAnchor({
                            type: "object",
                            name: obj.name || "Maket / Proje",
                            label: "Maket • 3 Açılı Teknik Montaj",
                            descriptionTr: obj.descriptionTr || "Hatasız Fiziksel Düzenek",
                            visualPromptEn: obj.visualPromptEn,
                            imageUrl: obj.imageUrl,
                          });
                        }
                      }}
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "8px",
                        overflow: "hidden",
                        background: "#f3e8ff",
                        border: "1px solid #d8b4fe",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: obj?.imageUrl ? "zoom-in" : "default",
                        position: "relative",
                      }}
                      title={obj?.imageUrl ? "Tam ekran incelemek için tıklayın" : undefined}
                    >
                      {obj?.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={obj.imageUrl} alt="Maket" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      ) : (
                        <Cpu size={22} color="#9333ea" />
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                        <strong style={{ fontSize: "12px", color: "#1e1b4b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {obj?.name || "Maket / Proje"}
                        </strong>
                        {obj?.imageUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onGenerateVisualAnchor) onGenerateVisualAnchor("object");
                            }}
                            disabled={isGen}
                            title="Prompt özelliklerini koruyarak farklı bir varyasyon üret (Yenile)"
                            style={{
                              padding: "2px 4px",
                              borderRadius: "4px",
                              border: "1px solid #e9d5ff",
                              background: isGen ? "#f3e8ff" : "#faf5ff",
                              color: "#7e22ce",
                              cursor: isGen ? "not-allowed" : "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <RefreshCw size={11} className={isGen ? "spin" : ""} />
                          </button>
                        )}
                      </div>
                      <span style={{ fontSize: "11px", color: "#6b7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {obj?.descriptionTr || "Hatasız Fiziksel Düzenek"}
                      </span>
                      <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                        <button
                          type="button"
                          onClick={() => onGenerateVisualAnchor && onGenerateVisualAnchor("object")}
                          disabled={isGen}
                          style={{ fontSize: "10.5px", padding: "2px 6px", borderRadius: "5px", border: "1px solid #c084fc", background: "#fdf4ff", color: "#7e22ce", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px" }}
                        >
                          {isGen ? <LoaderCircle size={10} className="spin" /> : <Sparkles size={10} />}
                          {obj?.imageUrl ? "Yenile" : "Üret"}
                        </button>
                        <button
                          type="button"
                          onClick={() => objectFileInputRef.current?.click()}
                          style={{ fontSize: "10.5px", padding: "2px 6px", borderRadius: "5px", border: "1px solid #cbd5e1", background: "#f8fafc", color: "#475569", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px" }}
                        >
                          <Upload size={10} /> Yükle
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* 3. Sahneler Sekmeli Gezinti */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px", width: "100%" }}>
            {/* Sekme Butonları (Yatay Kaydırılabilir) */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                overflowX: "auto",
                paddingBottom: "6px",
                borderBottom: "1px solid #e2e8f0",
                width: "100%",
              }}
            >
              {storyboard.scenes.map((s, idx) => {
                const isSelected = idx === activeSceneTabIdx;
                return (
                  <button
                    key={s.sceneIndex}
                    type="button"
                    onClick={() => setActiveSceneTabIdx(idx)}
                    style={{
                      padding: "7px 14px",
                      borderRadius: "8px",
                      border: isSelected ? "2px solid #612bd3" : "1px solid #cbd5e1",
                      background: isSelected ? "rgba(97, 43, 211, 0.08)" : "#ffffff",
                      color: isSelected ? "#612bd3" : "#475569",
                      fontWeight: isSelected ? 700 : 500,
                      fontSize: "12.5px",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span>Sahne {s.sceneIndex}</span>
                    <span style={{ fontSize: "11px", opacity: 0.8 }}>({s.durationSeconds}s)</span>
                  </button>
                );
              })}
            </div>

            {/* Aktif Sahne İçeriği */}
            {currentScene && (
              <div
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "12px",
                  padding: "16px",
                  background: "#ffffff",
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                  width: "100%",
                  boxSizing: "border-box",
                }}
              >
                {/* Sahne Başlık Çubuğu */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "13px", fontWeight: 700, color: "#1e293b" }}>
                      Sahne {currentIdx + 1}
                    </span>
                    <span style={{ color: "#cbd5e1" }}>•</span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                      <Clock size={12} color="#64748b" />
                      <span style={{ fontSize: "12px", color: "#64748b" }}>Süre:</span>
                      <select
                        value={currentScene.durationSeconds || 5}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          if (onUpdateSceneDuration) onUpdateSceneDuration(currentIdx, val);
                        }}
                        style={{ padding: "2px 6px", borderRadius: "4px", border: "1px solid #cbd5e1", fontSize: "11.5px", fontWeight: 600, background: "#ffffff" }}
                      >
                        {Array.from(
                          { length: SCENE_LIMITS[engine].max - SCENE_LIMITS[engine].min + 1 },
                          (_, k) => SCENE_LIMITS[engine].min + k
                        ).map((sec) => (
                          <option key={sec} value={sec}>{sec} sn</option>
                        ))}
                      </select>
                    </div>
                    {onAddScene && (
                      <button
                        type="button"
                        onClick={() => {
                          onAddScene(currentIdx);
                          setActiveSceneTabIdx(currentIdx + 1);
                        }}
                        disabled={storyboard.scenes.length >= MAX_SCENES}
                        title="Bu sahnenin kopyasını arkasına ekle (içeriği 'Yeniden kurgula' ile değiştirebilirsiniz)"
                        style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "2px 8px", fontSize: "11.5px", fontWeight: 600, color: "#475569", cursor: "pointer" }}
                      >
                        + Sahne
                      </button>
                    )}
                    {onRemoveScene && storyboard.scenes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveScene(currentIdx);
                          setActiveSceneTabIdx(Math.max(0, currentIdx - 1));
                        }}
                        title="Bu sahneyi sil"
                        style={{ background: "#fff", border: "1px solid #fecaca", borderRadius: "6px", padding: "2px 8px", fontSize: "11.5px", fontWeight: 600, color: "#b91c1c", cursor: "pointer" }}
                      >
                        Sil
                      </button>
                    )}
                    <span style={{ fontSize: "11.5px", color: "#64748b" }}>
                      Toplam {storyboard.scenes.reduce((a, s) => a + (s.durationSeconds || 0), 0)} sn
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRerollScene(currentScene.sceneIndex)}
                    disabled={rerollingIndex === currentScene.sceneIndex}
                    style={{
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      padding: "4px 8px",
                      borderRadius: "6px",
                      cursor: "pointer",
                      fontSize: "11.5px",
                      fontWeight: 600,
                      color: "#475569",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                    }}
                    title="Sahneyi yapay zeka ile yeniden kurgula"
                  >
                    {rerollingIndex === currentScene.sceneIndex ? <LoaderCircle size={12} className="spin" /> : <RefreshCw size={12} />}
                    <span>{rerollingIndex === currentScene.sceneIndex ? "Yenileniyor..." : "Sahneyi Yenile"}</span>
                  </button>
                </div>

                {/* 1. Türkçe Sahne Özeti */}
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                    <label style={{ fontSize: "11.5px", fontWeight: 600, color: "#475569" }}>
                      Sahne Özeti
                    </label>
                    <button
                      type="button"
                      onClick={() => handleCopy(currentScene.summaryTr, `scene-${currentIdx}-summary`)}
                      style={{ background: "transparent", border: "none", color: copiedKey === `scene-${currentIdx}-summary` ? "#059669" : "#94a3b8", cursor: "pointer", padding: "2px" }}
                      title="Kopyala"
                    >
                      {copiedKey === `scene-${currentIdx}-summary` ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={currentScene.summaryTr}
                    onChange={(e) => onUpdateScenePrompt(currentIdx, "summaryTr", e.target.value)}
                    placeholder="Sahne özeti..."
                    style={{ width: "100%", padding: "8px 10px", fontSize: "12.5px", borderRadius: "6px", border: "1px solid #e2e8f0", background: "#f8fafc", boxSizing: "border-box", resize: "vertical" }}
                  />
                </div>

                {/* 2. Ekranda Görünecek Büyük Metin (On-Screen Hook) */}
                {(narrativeMode === "silent_captions" || currentScene.onScreenTextTr) && (
                  <div>
                    <label style={{ fontSize: "11.5px", fontWeight: 600, color: "#d97706", display: "block", marginBottom: "4px" }}>
                      Ekran Metni (Kanca / Vurgu)
                    </label>
                    <input
                      type="text"
                      value={currentScene.onScreenTextTr || ""}
                      onChange={(e) => onUpdateScenePrompt(currentIdx, "onScreenTextTr", e.target.value)}
                      placeholder="Örn: 800 YILLIK ŞİFRE ÇÖZÜLDÜ!"
                      style={{ width: "100%", padding: "7px 10px", fontSize: "12.5px", fontWeight: 600, borderRadius: "6px", border: "1px solid #e2e8f0", borderLeft: "3px solid #f59e0b", background: "#ffffff", boxSizing: "border-box" }}
                    />
                  </div>
                )}

                {/* 3. Eylem Sesleri (Foley / ASMR) VEYA Dış Ses */}
                {narrativeMode === "diy_asmr" ? (
                  <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderLeft: "3px solid #10b981", padding: "8px 10px", borderRadius: "6px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: "#047857", display: "block", marginBottom: "2px" }}>
                      Veo Eylem Sesleri &amp; Foley (Ortam Sesi)
                    </span>
                    <span style={{ fontSize: "12px", color: "#334155" }}>
                      {currentScene.audioCueEn || currentScene.sfxCueEn || "Mekanik eylem, parmak dokunuşu ve atölye sesleri"}
                    </span>
                  </div>
                ) : narrativeMode !== "dialogue_only" && narrativeMode !== "silent_captions" ? (
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                      <label style={{ fontSize: "11.5px", fontWeight: 600, color: "#0284c7" }}>
                        Türkçe Dış Ses / Diyalog
                      </label>
                      <button
                        type="button"
                        onClick={() => handleCopy(currentScene.voiceoverTr, `scene-${currentIdx}-vo`)}
                        style={{ background: "transparent", border: "none", color: copiedKey === `scene-${currentIdx}-vo` ? "#059669" : "#94a3b8", cursor: "pointer", padding: "2px" }}
                        title="Kopyala"
                      >
                        {copiedKey === `scene-${currentIdx}-vo` ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={currentScene.voiceoverTr || ""}
                      onChange={(e) => onUpdateScenePrompt(currentIdx, "voiceoverTr", e.target.value)}
                      placeholder="Türkçe seslendirme / diyalog metni..."
                      style={{ width: "100%", padding: "7px 10px", fontSize: "12.5px", borderRadius: "6px", border: "1px solid #e2e8f0", borderLeft: "3px solid #0284c7", background: "#ffffff", boxSizing: "border-box", resize: "vertical" }}
                    />
                  </div>
                ) : null}

                {/* 4. Google Vids Omni Promptu (İngilizce - Katlanabilir Accordion) */}
                <div style={{ marginTop: "4px", border: "1px solid #e2e8f0", borderRadius: "8px", overflow: "hidden" }}>
                  <button
                    type="button"
                    onClick={() => setShowPromptAccordion(!showPromptAccordion)}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      background: "#f8fafc",
                      border: "none",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      cursor: "pointer",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "#475569",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <Pencil size={12} color="#6366f1" />
                      Teknik Omni Promptunu Düzenle (İngilizce)
                    </span>
                    <span style={{ fontSize: "11px", color: "#6366f1", display: "inline-flex", alignItems: "center", gap: "2px" }}>
                      {showPromptAccordion ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      {showPromptAccordion ? "Gizle" : "Göster"}
                    </span>
                  </button>

                  {showPromptAccordion && (
                    <div style={{ padding: "10px", background: "#ffffff", borderTop: "1px solid #e2e8f0" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                        <span style={{ fontSize: "11px", color: "#64748b" }}>
                          {currentScene.promptEn.length} karakter
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(currentScene.promptEn, `scene-${currentIdx}-prompt`)}
                          style={{ background: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: "5px", padding: "2px 6px", fontSize: "11px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "3px" }}
                        >
                          {copiedKey === `scene-${currentIdx}-prompt` ? <Check size={11} color="#059669" /> : <Copy size={11} />}
                          Kopyala
                        </button>
                      </div>
                      <textarea
                        rows={5}
                        value={currentScene.promptEn}
                        onChange={(e) => onUpdateScenePrompt(currentIdx, "promptEn", e.target.value)}
                        placeholder="Google Vids Omni İngilizce promptu..."
                        style={{
                          width: "100%",
                          minHeight: "150px",
                          padding: "8px 10px",
                          fontSize: "12px",
                          fontFamily: "monospace",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          boxSizing: "border-box",
                          lineHeight: 1.45,
                          resize: "vertical",
                        }}
                      />
                    </div>
                  )}
                </div>

                {/* 5. Google Flow Sahne Klibi Önizleme & Oynatıcı */}
                {(() => {
                  const isJobMatching = Boolean(
                    activeJob &&
                    activeJob.request?.engine === "flow" &&
                    (activeJob.status === "running" ||
                     activeJob.status === "queued" ||
                     activeJob.status === "rendering" ||
                     (activeJob.status === "complete" &&
                      (activeJob.request?.title === storyboard.title ||
                       activeJob.request?.topic === storyboard.title)))
                  );
                  if (!isJobMatching || !activeJob) return null;

                  return (
                    <div
                      style={{
                        marginTop: "4px",
                        padding: "12px",
                        borderRadius: "10px",
                        background: "#fbfbfe",
                        border: "1px solid #e0e7ff",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#6d28d9", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          <span>🌌</span>
                          <span>Flow Sahne {currentScene.sceneIndex} Klibi</span>
                        </span>
                        {activeJob.status === "running" ? (
                          <span style={{ fontSize: "11px", color: "#6366f1", display: "inline-flex", alignItems: "center", gap: "4px", background: "#eef2ff", padding: "2px 8px", borderRadius: "12px", fontWeight: 600 }}>
                            <LoaderCircle size={11} className="spin" />
                            {activeJob.progress?.detail || "Üretim devam ediyor..."}
                          </span>
                        ) : activeJob.status === "complete" ? (
                          <span style={{ fontSize: "11px", color: "#166534", background: "#dcfce7", padding: "2px 8px", borderRadius: "12px", fontWeight: 600 }}>
                            ✓ Sahne Hazır
                          </span>
                        ) : null}
                      </div>

                      {projectId && (
                        <div style={{ position: "relative", width: "100%", borderRadius: "8px", overflow: "hidden", background: "#0f172a", display: "flex", justifyContent: "center", alignItems: "center" }}>
                          <video
                            key={`${activeJob.id}-${currentScene.sceneIndex}`}
                            controls
                            playsInline
                            preload="metadata"
                            src={`/api/projects/${encodeURIComponent(projectId)}/flow-engine/scenes/${activeJob.id}/${currentScene.sceneIndex}`}
                            poster={`/api/projects/${encodeURIComponent(projectId)}/flow-engine/scenes/${activeJob.id}/${currentScene.sceneIndex}?thumb=1`}
                            style={{ maxHeight: "360px", maxWidth: "100%", height: "auto", display: "block", borderRadius: "6px" }}
                          />
                        </div>
                      )}

                      {projectId && (
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "2px" }}>
                          <a
                            href={`/api/projects/${encodeURIComponent(projectId)}/flow-engine/scenes/${activeJob.id}/${currentScene.sceneIndex}`}
                            download={`flow_sahne_${currentScene.sceneIndex}.mp4`}
                            style={{
                              fontSize: "11px",
                              color: "#4f46e5",
                              fontWeight: 600,
                              textDecoration: "none",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              background: "#ffffff",
                              border: "1px solid #c7d2fe",
                              padding: "4px 10px",
                              borderRadius: "6px",
                            }}
                          >
                            ⬇️ Sahne Klibini İndir (.mp4)
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 6. Birleştirilmiş Master Video (Reels / Shorts) */}
                {(() => {
                  const isJobMatching = Boolean(
                    activeJob &&
                    activeJob.request?.engine === "flow" &&
                    activeJob.status === "complete" &&
                    (activeJob.request?.title === storyboard.title ||
                     activeJob.request?.topic === storyboard.title)
                  );
                  if (!isJobMatching || !activeJob || !projectId) return null;

                  return (
                    <div
                      style={{
                        marginTop: "12px",
                        padding: "14px",
                        borderRadius: "10px",
                        background: "linear-gradient(135deg, #faf5ff 0%, #f5f3ff 100%)",
                        border: "1px solid #d8b4fe",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", fontWeight: 700, color: "#581c87", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          <Film size={15} color="#7c3aed" />
                          <span>Birleştirilmiş Master Video (Reels / Shorts)</span>
                        </span>
                        <a
                          href={`/api/projects/${encodeURIComponent(projectId)}/flow-engine/scenes/${activeJob.id}/master`}
                          download="master_video_tam.mp4"
                          style={{
                            fontSize: "11.5px",
                            color: "#ffffff",
                            background: "#7c3aed",
                            fontWeight: 600,
                            textDecoration: "none",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "5px 12px",
                            borderRadius: "6px",
                            boxShadow: "0 1px 3px rgba(124, 58, 237, 0.3)",
                          }}
                        >
                          Tam Filmi İndir (.mp4)
                        </a>
                      </div>
                      <div style={{ position: "relative", width: "100%", borderRadius: "8px", overflow: "hidden", background: "#0f172a", display: "flex", justifyContent: "center", alignItems: "center" }}>
                        <video
                          key={`${activeJob.id}-master`}
                          controls
                          playsInline
                          preload="metadata"
                          src={`/api/projects/${encodeURIComponent(projectId)}/flow-engine/scenes/${activeJob.id}/master`}
                          style={{ maxHeight: "380px", maxWidth: "100%", height: "auto", display: "block", borderRadius: "6px" }}
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* Sahneler Arası Gezinme Alt Butonları */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "4px" }}>
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setActiveSceneTabIdx(currentIdx - 1)}
                    style={{
                      padding: "5px 12px",
                      borderRadius: "6px",
                      border: "1px solid #cbd5e1",
                      background: currentIdx === 0 ? "#f8fafc" : "#ffffff",
                      color: currentIdx === 0 ? "#94a3b8" : "#334155",
                      fontSize: "12px",
                      cursor: currentIdx === 0 ? "not-allowed" : "pointer",
                    }}
                  >
                    ← Önceki Sahne
                  </button>
                  <span style={{ fontSize: "11.5px", color: "#64748b" }}>
                    {currentIdx + 1} / {storyboard.scenes.length}
                  </span>
                  <button
                    type="button"
                    disabled={currentIdx === storyboard.scenes.length - 1}
                    onClick={() => setActiveSceneTabIdx(currentIdx + 1)}
                    style={{
                      padding: "5px 12px",
                      borderRadius: "6px",
                      border: "1px solid #cbd5e1",
                      background: currentIdx === storyboard.scenes.length - 1 ? "#f8fafc" : "#ffffff",
                      color: currentIdx === storyboard.scenes.length - 1 ? "#94a3b8" : "#334155",
                      fontSize: "12px",
                      cursor: currentIdx === storyboard.scenes.length - 1 ? "not-allowed" : "pointer",
                    }}
                  >
                    Sonraki Sahne →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 4. Revizyon İsteme Kutusu (Mobilde %100 Uyumlu) */}
          <div
            style={{
              padding: "12px",
              borderRadius: "10px",
              border: "1px dashed #cbd5e1",
              background: "#f8fafc",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            <label style={{ fontSize: "12px", fontWeight: 600, color: "#334155" }}>
              Senaryoda Düzeltme İste (İsteğe Bağlı)
            </label>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", width: "100%" }}>
              <input
                type="text"
                value={revisionNote}
                onChange={(e) => setRevisionNote(e.target.value)}
                placeholder="Örn: Kamera daha yakın çekim olsun, şekerler ahşap tabağa dökülsün..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  width: "100%",
                  padding: "8px 10px",
                  fontSize: "12.5px",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  boxSizing: "border-box",
                }}
              />
              <button
                type="button"
                className="button secondary"
                disabled={revising || !revisionNote.trim()}
                onClick={onGenerateRevision}
                style={{ whiteSpace: "nowrap" }}
              >
                {revising ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}
                {revising ? "Revize Ediliyor..." : "Revize Et"}
              </button>
            </div>
          </div>

          {/* 5. Onayla ve Kuyruğa Ekle Butonu */}
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "2px", width: "100%" }}>
            <button
              type="button"
              className="generate-button"
              style={{ width: "100%", maxWidth: "340px", height: "46px", padding: "0 20px" }}
              disabled={enqueueing || planning || revising}
              onClick={onConfirmAndEnqueue}
            >
              {enqueueing ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
              {enqueueing ? "Sıraya Ekleniyor..." : "Onayla ve Üretime Başla"}
              <span>{storyboard.totalDurationSeconds} sn</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="results-empty" style={{ width: "100%", minHeight: "360px" }}>
          <div className="empty-canvas" style={{ width: "180px", aspectRatio: "4/5" }}>
            <div className="canvas-glow" style={{ background: "#612bd3" }} />
            <Clapperboard size={34} />
            <span style={{ fontSize: "8.5px" }}>
              <Sparkles size={11} />
              VISUAL-SKILLS YÖNETMEN
            </span>
          </div>
          <h3 style={{ fontSize: "16px", margin: "16px 0 4px" }}>Önce senaryo ve sahneleri oluşturun</h3>
          <p style={{ fontSize: "12px", color: "#64748b", maxWidth: "340px", lineHeight: 1.5 }}>
            Soldan video konusunu ve sanat tarzını seçip &ldquo;Senaryo &amp; Sahneleri Oluştur&rdquo; butonuna tıklayın.
          </p>
        </div>
      )}

      {/* 6. Tam Ekran Referans Görsel İnceleme Modalı (Lightbox) */}
      {lightboxAnchor && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(15, 23, 42, 0.88)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
            boxSizing: "border-box",
          }}
          onClick={() => setLightboxAnchor(null)}
        >
          <div
            style={{
              background: "#ffffff",
              borderRadius: "16px",
              maxWidth: "880px",
              width: "100%",
              maxHeight: "92vh",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.5)",
              border: "1px solid rgba(255,255,255,0.2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Başlık Çubuğu */}
            <div
              style={{
                padding: "12px 18px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderBottom: "1px solid #e2e8f0",
                background: "#f8fafc",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "3px 9px",
                    borderRadius: "6px",
                    background: "#f3e8ff",
                    color: "#7e22ce",
                    border: "1px solid #d8b4fe",
                  }}
                >
                  {lightboxAnchor.label}
                </span>
                <strong style={{ fontSize: "14px", color: "#0f172a" }}>
                  {lightboxAnchor.name}
                </strong>
              </div>
              <button
                type="button"
                onClick={() => setLightboxAnchor(null)}
                style={{
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  borderRadius: "8px",
                  padding: "5px",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#64748b",
                }}
                title="Kapat (ESC)"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Gövdesi: Tam Boy Görsel */}
            <div
              style={{
                flex: 1,
                minHeight: "320px",
                maxHeight: "62vh",
                background: "#090d16",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                position: "relative",
                padding: "14px",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxAnchor.imageUrl}
                alt={lightboxAnchor.name}
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  objectFit: "contain",
                  borderRadius: "8px",
                  boxShadow: "0 10px 30px rgba(0,0,0,0.6)",
                }}
              />
            </div>

            {/* Modal Alt Bilgi ve Hızlı Eylem Çubuğu */}
            <div
              style={{
                padding: "14px 18px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
                borderTop: "1px solid #e2e8f0",
                background: "#ffffff",
              }}
            >
              <div style={{ flex: 1, minWidth: "240px" }}>
                <span style={{ fontSize: "12.5px", color: "#334155", fontWeight: 500, display: "block" }}>
                  {lightboxAnchor.descriptionTr}
                </span>
                {lightboxAnchor.visualPromptEn && (
                  <span
                    style={{
                      fontSize: "11px",
                      color: "#64748b",
                      display: "block",
                      marginTop: "3px",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      maxWidth: "520px",
                      fontFamily: "monospace",
                    }}
                    title={lightboxAnchor.visualPromptEn}
                  >
                    Prompt: {lightboxAnchor.visualPromptEn}
                  </span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => {
                    if (onGenerateVisualAnchor) {
                      onGenerateVisualAnchor(lightboxAnchor.type);
                    } else if (lightboxAnchor.type === "person") {
                      onGenerateCharacterImage();
                    }
                  }}
                  disabled={Boolean(activeAnchorGenerations?.[lightboxAnchor.type])}
                  style={{
                    padding: "7px 14px",
                    borderRadius: "8px",
                    border: "1px solid #a855f7",
                    background: Boolean(activeAnchorGenerations?.[lightboxAnchor.type]) ? "#f3e8ff" : "#7e22ce",
                    color: Boolean(activeAnchorGenerations?.[lightboxAnchor.type]) ? "#7e22ce" : "#ffffff",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: Boolean(activeAnchorGenerations?.[lightboxAnchor.type]) ? "not-allowed" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                  title="Aynı prompt özelliklerini koruyarak alternatif yeni bir varyasyon üretir"
                >
                  {Boolean(activeAnchorGenerations?.[lightboxAnchor.type]) ? (
                    <LoaderCircle size={13} className="spin" />
                  ) : (
                    <RefreshCw size={13} />
                  )}
                  {Boolean(activeAnchorGenerations?.[lightboxAnchor.type]) ? "Üretiliyor..." : "Farklı Varyasyon Üret"}
                </button>

                <a
                  href={lightboxAnchor.imageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    padding: "7px 12px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                    color: "#334155",
                    fontSize: "12px",
                    fontWeight: 500,
                    textDecoration: "none",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                  }}
                >
                  <ExternalLink size={13} /> Orijinal Görsel
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
