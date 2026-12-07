"use client";

import { useState } from "react";
import {
  BookmarkCheck,
  Check,
  Film,
  LoaderCircle,
  Music,
  Sparkles,
  Subtitles,
  Type,
  X,
} from "lucide-react";
import { StockAccordionSection } from "@/features/stock/stock-accordion-section";
import { MusicDiscoveryModal } from "@/features/stock/music-discovery-modal";
import { OutroLibraryModal } from "@/features/stock/outro-library-modal";
import type { OutroItem } from "@/features/stock/types";
import type {
  StockCaptionColor,
  StockCaptionPosition,
  StockCaptionStyle,
} from "@/lib/subtitle-timing";
import type {
  RssHeadlineMode,
  SharedVideoEditingConfig,
  VideoBrandNameLayout,
  VideoLogoPosition,
} from "@/lib/video-editing/types";

const CAPTION_STYLE_OPTIONS: { id: StockCaptionStyle; name: string; desc: string }[] = [
  { id: "reels_pop", name: "Reels Pop", desc: "Kelime büyüme & vurgu" },
  { id: "glass_pill", name: "Cam Rozet (Pill)", desc: "Yuvarlatılmış renkli kutu" },
  { id: "karaoke_glow", name: "Karaoke Akış", desc: "Soldan sağa renk dolumu" },
  { id: "editorial_clean", name: "Sinematik Sade", desc: "Zarif & minimalist" },
  { id: "bold_headline_bar", name: "Haber Şeridi", desc: "Koyu kutu yüksek kontrast" },
  { id: "off", name: "Altyazı Kapalı", desc: "Ekrana altyazı basılmaz" },
];

const CAPTION_COLOR_OPTIONS: { id: StockCaptionColor; label: string; hex: string }[] = [
  { id: "yellow", label: "Sarı", hex: "#FFE600" },
  { id: "green", label: "Neon Yeşil", hex: "#00FF88" },
  { id: "cyan", label: "Turkuaz", hex: "#00E5FF" },
  { id: "white", label: "Beyaz", hex: "#FFFFFF" },
  { id: "brand", label: "Marka Rengi", hex: "" },
];

interface RssEditingAccordionsProps {
  projectId: string;
  brandColor: string;
  defaultBrandName: string;
  editingConfig: SharedVideoEditingConfig;
  onChangeEditingConfig: (
    updater: (prev: SharedVideoEditingConfig) => SharedVideoEditingConfig
  ) => void;
  outros: OutroItem[];
  uploadingOutro: boolean;
  onUploadOutro: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onDeleteOutro: (id: string) => void;
  savingSettings: boolean;
  settingsSavedNotice: boolean;
  onSaveSettings: () => void;
}

export function RssEditingAccordions({
  projectId,
  brandColor,
  defaultBrandName,
  editingConfig,
  onChangeEditingConfig,
  outros,
  uploadingOutro,
  onUploadOutro,
  onDeleteOutro,
  savingSettings,
  settingsSavedNotice,
  onSaveSettings,
}: RssEditingAccordionsProps) {
  const [openSection, setOpenSection] = useState<string>("");
  const [musicModalOpen, setMusicModalOpen] = useState(false);
  const [outroModalOpen, setOutroModalOpen] = useState(false);

  const { textStyle, brandBadge, subtitles, audioMix, outroId } = editingConfig;
  const toggleSection = (id: string) =>
    setOpenSection((cur) => (cur === id ? "" : id));

  const hasMusic = Boolean(
    audioMix.musicSelection || (audioMix.musicTrack && audioMix.musicTrack !== "none")
  );

  return (
    <div className="customizer-controls" style={{ marginTop: "10px" }}>
      {/* 1. Metin ve Renkler */}
      <StockAccordionSection
        id="text"
        title="Metin ve renkler"
        summary={
          textStyle.headline.trim()
            ? textStyle.headline.trim()
            : textStyle.rssHeadlineMode === "video_card"
              ? "Sabit video başlık kartı"
              : textStyle.rssHeadlineMode === "none"
                ? "Üst başlık kapalı"
                : "Sahne üst başlıkları (Oto)"
        }
        icon={<Type size={15} />}
        openSection={openSection}
        onToggle={toggleSection}
      >
        <label className="stock-field-col">
          <small>RSS Üst Başlık Modu</small>
          <select
            className="custom-input"
            value={textStyle.rssHeadlineMode || "auto"}
            onChange={(e) =>
              onChangeEditingConfig((prev) => ({
                ...prev,
                textStyle: {
                  ...prev.textStyle,
                  rssHeadlineMode: e.target.value as RssHeadlineMode,
                },
              }))
            }
          >
            <option value="auto">Otomatik (Sabit başlık varsa kart, yoksa sahne rozetleri)</option>
            <option value="video_card">Video Geneli Sabit Üst Başlık Kartı</option>
            <option value="scene_badges">Sahne Bazlı Kısa Ekran Başlıkları</option>
            <option value="none">Üst Başlık Kartı Kapalı</option>
          </select>
        </label>

        <input
          type="text"
          className="custom-input"
          placeholder="Sabit kanca başlık (opsiyonel)"
          value={textStyle.headline}
          onChange={(e) =>
            onChangeEditingConfig((prev) => ({
              ...prev,
              textStyle: { ...prev.textStyle, headline: e.target.value },
            }))
          }
        />
        <input
          type="text"
          className="custom-input"
          placeholder="Sabit alt başlık (opsiyonel)"
          value={textStyle.subtitle}
          onChange={(e) =>
            onChangeEditingConfig((prev) => ({
              ...prev,
              textStyle: { ...prev.textStyle, subtitle: e.target.value },
            }))
          }
        />

        <div className="stock-color-grid">
          <div className="stock-color-item">
            <small>Başlık Rengi &amp; Boyutu</small>
            <div className="stock-color-picker-row">
              <input
                type="color"
                value={textStyle.headlineColor.startsWith("#") ? textStyle.headlineColor : "#ffffff"}
                onChange={(e) =>
                  onChangeEditingConfig((prev) => ({
                    ...prev,
                    textStyle: { ...prev.textStyle, headlineColor: e.target.value },
                  }))
                }
                title="Başlık Rengi"
              />
              <div className="stock-font-size-control" title="Başlık Font Boyutu (px)">
                <input
                  type="number"
                  min={18}
                  max={64}
                  step={1}
                  value={textStyle.headlineFontSize}
                  onChange={(e) =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      textStyle: {
                        ...prev.textStyle,
                        headlineFontSize: Math.max(18, Math.min(64, Number(e.target.value) || 34)),
                      },
                    }))
                  }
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
                value={textStyle.subtitleColor.startsWith("#") ? textStyle.subtitleColor : "#cbd5e1"}
                onChange={(e) =>
                  onChangeEditingConfig((prev) => ({
                    ...prev,
                    textStyle: { ...prev.textStyle, subtitleColor: e.target.value },
                  }))
                }
                title="Alt Metin Rengi"
              />
              <div className="stock-font-size-control" title="Alt Başlık Font Boyutu (px)">
                <input
                  type="number"
                  min={12}
                  max={40}
                  step={1}
                  value={textStyle.subtitleFontSize}
                  onChange={(e) =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      textStyle: {
                        ...prev.textStyle,
                        subtitleFontSize: Math.max(12, Math.min(40, Number(e.target.value) || 20)),
                      },
                    }))
                  }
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
          ].map((item) => (
            <button
              type="button"
              key={item.label}
              className={`stock-bg-chip ${textStyle.headlineBgColor === item.value ? "active" : ""}`}
              onClick={() =>
                onChangeEditingConfig((prev) => ({
                  ...prev,
                  textStyle: { ...prev.textStyle, headlineBgColor: item.value },
                }))
              }
            >
              {item.label}
            </button>
          ))}
        </div>
      </StockAccordionSection>

      {/* 2. Logo & Marka Adı */}
      <StockAccordionSection
        id="logo"
        title="Logo & Marka Adı"
        summary={
          brandBadge.logoPosition === "none"
            ? "Gizli"
            : `${
                brandBadge.logoPosition === "top_right"
                  ? "Sağ üst"
                  : brandBadge.logoPosition === "top_left"
                    ? "Sol üst"
                    : "Alt merkez"
              } · ${brandBadge.logoSize}px${brandBadge.showBrandName ? " · Marka Metni" : ""}`
        }
        icon={<Sparkles size={15} />}
        openSection={openSection}
        onToggle={toggleSection}
      >
        <div className="segmented-grid">
          {[
            { id: "top_right", label: "Sağ Üst" },
            { id: "top_left", label: "Sol Üst" },
            { id: "bottom_center", label: "Alt Merkez" },
            { id: "none", label: "Gizle" },
          ].map((pos) => (
            <button
              type="button"
              key={pos.id}
              className={brandBadge.logoPosition === pos.id ? "active" : ""}
              onClick={() =>
                onChangeEditingConfig((prev) => ({
                  ...prev,
                  brandBadge: {
                    ...prev.brandBadge,
                    logoPosition: pos.id as VideoLogoPosition,
                  },
                }))
              }
            >
              {pos.label}
            </button>
          ))}
        </div>

        {brandBadge.logoPosition !== "none" && (
          <>
            <div className="slider-item">
              <small>Logo boyutu: {brandBadge.logoSize}px</small>
              <input
                type="range"
                min={60}
                max={240}
                step={5}
                value={brandBadge.logoSize}
                onChange={(e) =>
                  onChangeEditingConfig((prev) => ({
                    ...prev,
                    brandBadge: {
                      ...prev.brandBadge,
                      logoSize: Number(e.target.value),
                    },
                  }))
                }
              />
            </div>

            <div
              style={{
                marginTop: "10px",
                padding: "10px",
                background: "rgba(255,255,255,0.03)",
                borderRadius: "8px",
                border: "1px solid var(--border)",
              }}
            >
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: "12px",
                  marginBottom: "8px",
                }}
              >
                <input
                  type="checkbox"
                  checked={brandBadge.showBrandName}
                  onChange={(e) =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      brandBadge: { ...prev.brandBadge, showBrandName: e.target.checked },
                    }))
                  }
                />
                <span>Logonun Yanında Marka Adını Göster</span>
              </label>

              {brandBadge.showBrandName && (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "8px" }}>
                  <div>
                    <small style={{ display: "block", marginBottom: "4px", color: "var(--muted)", fontSize: "11px" }}>
                      Marka Adı Metni:
                    </small>
                    <input
                      type="text"
                      className="custom-input"
                      value={brandBadge.brandNameText}
                      placeholder={defaultBrandName || "Marka Adı"}
                      onChange={(e) =>
                        onChangeEditingConfig((prev) => ({
                          ...prev,
                          brandBadge: { ...prev.brandBadge, brandNameText: e.target.value },
                        }))
                      }
                    />
                  </div>

                  <div style={{ display: "flex", gap: "10px", alignItems: "center", justifyContent: "space-between" }}>
                    <div>
                      <small style={{ display: "block", marginBottom: "4px", color: "var(--muted)", fontSize: "11px" }}>
                        Yerleşim:
                      </small>
                      <div className="segmented-grid" style={{ minWidth: "160px" }}>
                        <button
                          type="button"
                          className={brandBadge.brandNameLayout === "row" ? "active" : ""}
                          onClick={() =>
                            onChangeEditingConfig((prev) => ({
                              ...prev,
                              brandBadge: { ...prev.brandBadge, brandNameLayout: "row" as VideoBrandNameLayout },
                            }))
                          }
                        >
                          Yan Yana
                        </button>
                        <button
                          type="button"
                          className={brandBadge.brandNameLayout === "stack" ? "active" : ""}
                          onClick={() =>
                            onChangeEditingConfig((prev) => ({
                              ...prev,
                              brandBadge: { ...prev.brandBadge, brandNameLayout: "stack" as VideoBrandNameLayout },
                            }))
                          }
                        >
                          Alt Alta
                        </button>
                      </div>
                    </div>

                    <div>
                      <small style={{ display: "block", marginBottom: "4px", color: "var(--muted)", fontSize: "11px" }}>
                        Metin Rengi:
                      </small>
                      <input
                        type="color"
                        value={brandBadge.brandNameColor}
                        onChange={(e) =>
                          onChangeEditingConfig((prev) => ({
                            ...prev,
                            brandBadge: { ...prev.brandBadge, brandNameColor: e.target.value },
                          }))
                        }
                        style={{
                          height: "30px",
                          width: "42px",
                          padding: 0,
                          border: "none",
                          borderRadius: "4px",
                          cursor: "pointer",
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </StockAccordionSection>

      {/* 3. Altyazı Stili */}
      <StockAccordionSection
        id="subtitles"
        title="Altyazı Stili"
        summary={
          subtitles.style === "off"
            ? "Altyazı kapalı"
            : `${CAPTION_STYLE_OPTIONS.find((s) => s.id === subtitles.style)?.name || subtitles.style} · ${subtitles.fontSize}px`
        }
        icon={<Subtitles size={15} />}
        openSection={openSection}
        onToggle={toggleSection}
      >
        <div className="frame-style-grid-2x2">
          {CAPTION_STYLE_OPTIONS.map((st) => (
            <button
              type="button"
              key={st.id}
              className={`frame-style-btn-compact ${subtitles.style === st.id ? "selected" : ""}`}
              onClick={() =>
                onChangeEditingConfig((prev) => ({
                  ...prev,
                  subtitles: {
                    ...prev.subtitles,
                    enabled: st.id !== "off",
                    style: st.id,
                  },
                }))
              }
            >
              <span className="frame-style-btn-text">
                <strong>{st.name}</strong>
                <small>{st.desc}</small>
              </span>
              {subtitles.style === st.id && <Check size={13} />}
            </button>
          ))}
        </div>

        {subtitles.style !== "off" && (
          <>
            <div className="stock-color-presets wide" style={{ flexWrap: "wrap" }}>
              {CAPTION_COLOR_OPTIONS.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className={`stock-bg-chip ${subtitles.color === c.id ? "active" : ""}`}
                  onClick={() =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      subtitles: { ...prev.subtitles, color: c.id },
                    }))
                  }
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
                  value={subtitles.position}
                  onChange={(e) =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      subtitles: {
                        ...prev.subtitles,
                        position: e.target.value as StockCaptionPosition,
                      },
                    }))
                  }
                >
                  <option value="bottom">Alt Güvenli (Önerilen)</option>
                  <option value="mid_low">Orta-Alt</option>
                  <option value="center">Tam Orta</option>
                  <option value="top_mid">Üst-Orta</option>
                </select>
              </label>

              <label className="stock-field-col">
                <small>Boyut: {subtitles.fontSize}px</small>
                <input
                  type="range"
                  min={36}
                  max={76}
                  step={2}
                  value={subtitles.fontSize}
                  onChange={(e) =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      subtitles: { ...prev.subtitles, fontSize: Number(e.target.value) },
                    }))
                  }
                />
              </label>

              <label className="stock-field-col">
                <small>Satır Kelimesi</small>
                <select
                  className="custom-input"
                  value={String(subtitles.wordsPerLine)}
                  onChange={(e) =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      subtitles: { ...prev.subtitles, wordsPerLine: Number(e.target.value) },
                    }))
                  }
                >
                  <option value="2">2 Kelime (Hızlı)</option>
                  <option value="3">3 Kelime (Dengeli)</option>
                  <option value="4">4 Kelime (Geniş)</option>
                </select>
              </label>

              <div className="stock-field-col" style={{ justifyContent: "flex-end" }}>
                <label className={`stock-toggle-chip ${subtitles.uppercase ? "active" : ""}`}>
                  <input
                    type="checkbox"
                    checked={subtitles.uppercase}
                    onChange={(e) =>
                      onChangeEditingConfig((prev) => ({
                        ...prev,
                        subtitles: { ...prev.subtitles, uppercase: e.target.checked },
                      }))
                    }
                  />
                  <span>BÜYÜK HARF</span>
                </label>
              </div>
            </div>
          </>
        )}
      </StockAccordionSection>

      {/* 4. Ses & Müzik Miksajı */}
      <StockAccordionSection
        id="audio"
        title="Ses & Müzik Miksajı"
        summary={
          audioMix.musicSelection?.track.title ||
          `Dış Ses %${Math.round(audioMix.voiceVolume * 100)} · Müzik ${
            !hasMusic ? "Kapalı" : `%${Math.round(audioMix.musicVolume * 100)}`
          }`
        }
        icon={<Music size={15} />}
        openSection={openSection}
        onToggle={toggleSection}
      >
        <div className="audio-select-row">
          <button
            type="button"
            className={`audio-option-btn ${audioMix.musicSelection ? "active" : ""}`}
            onClick={() => setMusicModalOpen(true)}
          >
            <Music size={13} /> Müzik keşfet
          </button>
          <button
            type="button"
            className={`audio-option-btn ${
              !audioMix.musicSelection && audioMix.musicTrack === "/audio/ambient_track.mp3" ? "active" : ""
            }`}
            onClick={() =>
              onChangeEditingConfig((prev) => ({
                ...prev,
                audioMix: {
                  ...prev.audioMix,
                  musicSelection: null,
                  musicTrack: "/audio/ambient_track.mp3",
                  musicVolume: prev.audioMix.musicVolume > 0 ? prev.audioMix.musicVolume : 0.4,
                },
              }))
            }
          >
            <Music size={13} /> Varsayılan Fon
          </button>
          <button
            type="button"
            className={`audio-option-btn ${
              !audioMix.musicSelection && audioMix.musicTrack === "none" ? "active" : ""
            }`}
            onClick={() =>
              onChangeEditingConfig((prev) => ({
                ...prev,
                audioMix: {
                  ...prev.audioMix,
                  musicSelection: null,
                  musicTrack: "none",
                },
              }))
            }
          >
            <X size={13} /> Müzik yok
          </button>
        </div>

        {audioMix.musicSelection && (
          <p>
            {audioMix.musicSelection.track.title} · Başlangıç{" "}
            {audioMix.musicSelection.offsetSeconds.toFixed(1)} sn · Geçici render
          </p>
        )}

        <div className="slider-row">
          <div className="slider-item">
            <small>Dış ses %{Math.round(audioMix.voiceVolume * 100)}</small>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={audioMix.voiceVolume}
              onChange={(e) =>
                onChangeEditingConfig((prev) => ({
                  ...prev,
                  audioMix: { ...prev.audioMix, voiceVolume: Number(e.target.value) },
                }))
              }
            />
          </div>
          {hasMusic && (
            <div className="slider-item">
              <small>Müzik %{Math.round(audioMix.musicVolume * 100)}</small>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioMix.musicVolume}
                onChange={(e) =>
                  onChangeEditingConfig((prev) => ({
                    ...prev,
                    audioMix: { ...prev.audioMix, musicVolume: Number(e.target.value) },
                  }))
                }
              />
            </div>
          )}
        </div>

        <div className="stock-vo-delay-row">
          <label className={`stock-toggle-chip ${audioMix.autoDucking ? "active" : ""}`}>
            <input
              type="checkbox"
              checked={audioMix.autoDucking}
              onChange={(e) =>
                onChangeEditingConfig((prev) => ({
                  ...prev,
                  audioMix: { ...prev.audioMix, autoDucking: e.target.checked },
                }))
              }
            />
            <span>Konuşurken müziği otomatik kıs (Auto-Ducking)</span>
          </label>
          <label className="stock-delay-input">
            <small>Dış ses gecikmesi (sn)</small>
            <input
              type="number"
              min={0}
              max={3}
              step={0.1}
              className="custom-input"
              value={audioMix.voiceDelaySeconds}
              onChange={(e) =>
                onChangeEditingConfig((prev) => ({
                  ...prev,
                  audioMix: {
                    ...prev.audioMix,
                    voiceDelaySeconds: Math.max(0, Math.min(3, Number(e.target.value) || 0)),
                  },
                }))
              }
            />
          </label>
        </div>
      </StockAccordionSection>

      {/* 5. Outro */}
      <StockAccordionSection
        id="outro"
        title="Outro"
        summary={outros.find((o) => o.id === outroId)?.title || "Outro kullanılmıyor"}
        icon={<Film size={15} />}
        openSection={openSection}
        onToggle={toggleSection}
      >
        <div className="selected-outro-summary">
          <span>
            <strong>{outros.find((o) => o.id === outroId)?.title || "Outro yok"}</strong>
            <small>{outroId ? "Video sonunda oynatılacak" : "Video ana içerikten sonra bitecek"}</small>
          </span>
          <button
            type="button"
            className="button secondary"
            onClick={() => setOutroModalOpen(true)}
          >
            Seç / Yönet
          </button>
        </div>
      </StockAccordionSection>

      {/* 6. Firma Ayarlarını Sabitle */}
      <div className="stock-save-settings-bar">
        <div>
          <strong>Firma Ayarlarını Sabitle</strong>
          <p>Metin, renkler, logo, seslendirme, altyazı, müzik ve outro ayarlarını bu marka için kaydet</p>
        </div>
        <button
          type="button"
          className="button secondary"
          style={{ height: "32px", fontSize: "11px", padding: "0 10px" }}
          onClick={onSaveSettings}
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

      {musicModalOpen && (
        <MusicDiscoveryModal
          projectId={projectId}
          onClose={() => setMusicModalOpen(false)}
          onSelect={(selection) => {
            onChangeEditingConfig((prev) => ({
              ...prev,
              audioMix: {
                ...prev.audioMix,
                musicSelection: selection,
                musicTrack: "none",
                musicVolume: prev.audioMix.musicVolume > 0 ? prev.audioMix.musicVolume : 0.4,
              },
            }));
            setMusicModalOpen(false);
          }}
        />
      )}

      {outroModalOpen && (
        <OutroLibraryModal
          outros={outros}
          selectedOutroId={outroId}
          uploading={uploadingOutro}
          onSelect={(id) =>
            onChangeEditingConfig((prev) => ({
              ...prev,
              outroId: id,
            }))
          }
          onUpload={onUploadOutro}
          onDelete={onDeleteOutro}
          onClose={() => setOutroModalOpen(false)}
        />
      )}
    </div>
  );
}
