"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Volume2,
  Mic,
  Compass,
  Palette,
} from "lucide-react";
import type { OutroItem } from "@/features/stock/types";
import type { StockTtsVoice } from "@/lib/subtitle-timing";
import type {
  SharedTtsEmotion,
  SharedTtsSpeed,
  SharedVideoEditingConfig,
} from "@/lib/video-editing/types";
import {
  RSS_NARRATIVE_STYLES,
  RSS_VISUAL_MOODS,
  GEMINI_TTS_VOICE_OPTIONS,
  type RssNarrativeStyleKey,
  type RssVisualMoodKey,
  type RssTargetDuration,
  type RssAspectRatio,
} from "../types";
import { RssEditingAccordions } from "./rss-editing-accordions";

interface RssBriefFormProps {
  projectId: string;
  brandColor: string;
  defaultBrandName: string;
  narrativeStyle: RssNarrativeStyleKey;
  onSelectNarrativeStyle: (style: RssNarrativeStyleKey) => void;
  visualMood: RssVisualMoodKey;
  setVisualMood: (mood: RssVisualMoodKey) => void;
  targetDuration: RssTargetDuration;
  setTargetDuration: (dur: RssTargetDuration) => void;
  aspectRatio: RssAspectRatio;
  setAspectRatio: (ratio: RssAspectRatio) => void;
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

export function RssBriefForm({
  projectId,
  brandColor,
  defaultBrandName,
  narrativeStyle,
  onSelectNarrativeStyle,
  visualMood,
  setVisualMood,
  targetDuration,
  setTargetDuration,
  aspectRatio,
  setAspectRatio,
  editingConfig,
  onChangeEditingConfig,
  outros,
  uploadingOutro,
  onUploadOutro,
  onDeleteOutro,
  savingSettings,
  settingsSavedNotice,
  onSaveSettings,
}: RssBriefFormProps) {
  const [showTtsSettings, setShowTtsSettings] = useState(true);
  const currentStyleMeta =
    RSS_NARRATIVE_STYLES.find((s) => s.key === narrativeStyle) || RSS_NARRATIVE_STYLES[0];

  const { audioMix } = editingConfig;

  return (
    <div className="rss-brief-stack">
      {/* 1. Video Anlatım & Akış Stili Seçici */}
      <div className="control-section">
        <div className="control-title rss-control-title-spaced">
          <label className="rss-inline-label">
            <Compass size={14} className="rss-icon-indigo" />
            <span>Anlatım &amp; Kurgu Stili</span>
          </label>
          <span className="rss-style-pill">{currentStyleMeta.badge}</span>
        </div>

        <div className="rss-style-grid">
          {RSS_NARRATIVE_STYLES.map((st) => {
            const isSelected = st.key === narrativeStyle;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => onSelectNarrativeStyle(st.key)}
                className={`rss-style-card ${isSelected ? "is-selected" : ""}`}
              >
                <span className="rss-style-card-badge">{st.badge}</span>
                <small className="rss-style-card-label">{st.label}</small>
              </button>
            );
          })}
        </div>

        <div className="rss-style-summary-box">
          <strong className="rss-style-summary-title">{currentStyleMeta.label} Kurgusu:</strong>
          {currentStyleMeta.desc}
          <div className="rss-style-pacing">Ritim: {currentStyleMeta.pacingRule}</div>
        </div>
      </div>

      {/* 2. Görsel Tarz, Süre ve Boyut */}
      <div className="attribute-grid">
        <label className="select-field">
          <span className="rss-inline-label compact">
            <Palette size={12} className="rss-icon-indigo" /> Görsel Tarz (CliProxy T2I)
          </span>
          <div>
            <select
              value={visualMood}
              onChange={(e) => setVisualMood(e.target.value as RssVisualMoodKey)}
            >
              {RSS_VISUAL_MOODS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
        </label>

        <label className="select-field">
          <span>Hedef Video Süresi</span>
          <div>
            <select
              value={targetDuration}
              onChange={(e) => setTargetDuration(e.target.value as RssTargetDuration)}
            >
              <option value="15s">15 sn (Hızlı Özet • 3 Sahne)</option>
              <option value="30s">30 sn (Standart • 5 Sahne)</option>
              <option value="45s">45 sn (Detaylı Anlatım • 7 Sahne)</option>
              <option value="60s">60 sn (Kapsamlı Hikâye • 9 Sahne)</option>
            </select>
            <ChevronDown size={14} />
          </div>
        </label>

        <label className="select-field">
          <span>En-Boy Oranı</span>
          <div>
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as RssAspectRatio)}
            >
              <option value="9:16">Dikey (9:16 • Reels / Shorts / TikTok)</option>
              <option value="16:9">Yatay (16:9 • YouTube / Web)</option>
              <option value="1:1">Kare (1:1 • Instagram)</option>
            </select>
            <ChevronDown size={14} />
          </div>
        </label>
      </div>

      {/* 3. Gemini TTS Seslendirme Ayarları */}
      <div className="rss-audio-accordion">
        <button
          type="button"
          onClick={() => setShowTtsSettings(!showTtsSettings)}
          className="rss-audio-accordion-trigger"
        >
          <span className="rss-inline-label">
            <Volume2 size={14} className="rss-icon-indigo" />
            <span>Gemini TTS Seslendirme</span>
          </span>
          <span className="rss-audio-accordion-chevron">
            {showTtsSettings ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </span>
        </button>

        {showTtsSettings && (
          <div className="rss-audio-accordion-body">
            <div className="rss-two-col-grid">
              <label className="select-field">
                <span className="rss-inline-label compact">
                  <Mic size={12} className="rss-icon-violet" /> Gemini TTS Sesi
                </span>
                <div>
                  <select
                    value={audioMix.ttsVoice}
                    onChange={(e) =>
                      onChangeEditingConfig((prev) => ({
                        ...prev,
                        audioMix: {
                          ...prev.audioMix,
                          ttsVoice: e.target.value as StockTtsVoice,
                        },
                      }))
                    }
                  >
                    <option value="random">🎲 Rastgele (Her Üretimde Farklı Ses)</option>
                    {GEMINI_TTS_VOICE_OPTIONS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} />
                </div>
              </label>

              <label className="select-field">
                <span>Konuşma Hızı</span>
                <div>
                  <select
                    value={String(audioMix.ttsSpeed)}
                    onChange={(e) =>
                      onChangeEditingConfig((prev) => ({
                        ...prev,
                        audioMix: {
                          ...prev.audioMix,
                          ttsSpeed: parseFloat(e.target.value) as SharedTtsSpeed,
                        },
                      }))
                    }
                  >
                    <option value="1">Normal (%100 Doğal)</option>
                    <option value="1.15">Dinamik (%115 Shorts)</option>
                    <option value="0.9">Dingin (%90 Masal/Belgesel)</option>
                  </select>
                  <ChevronDown size={14} />
                </div>
              </label>
            </div>

            <label className="select-field">
              <span>Dış Ses Duygu Tonlaması</span>
              <div>
                <select
                  value={audioMix.ttsEmotion}
                  onChange={(e) =>
                    onChangeEditingConfig((prev) => ({
                      ...prev,
                      audioMix: {
                        ...prev.audioMix,
                        ttsEmotion: e.target.value as SharedTtsEmotion | "auto",
                      },
                    }))
                  }
                >
                  <option value="auto">Sahneye Göre Otomatik Duygu (Önerilen)</option>
                  <option value="urgent">Acil &amp; Vurgulu (Sıcak Haber)</option>
                  <option value="calm">Berrak &amp; Sakin (Belgesel)</option>
                  <option value="warm_storyteller">Sıcak &amp; Samimi (Masal Anlatıcısı)</option>
                  <option value="dramatic">Derin &amp; Sinematik (Hikâye)</option>
                  <option value="mysterious">Gizemli &amp; Merak Uyandıran</option>
                  <option value="excited">Enerjik &amp; Heyecanlı</option>
                </select>
                <ChevronDown size={14} />
              </div>
            </label>

            <div className="rss-tts-policy-note">
              🔒 <strong>Saf Gemini TTS Kuralı:</strong> Edge-TTS yedeği kapalıdır. Ses
              üretiminde bir sorun oluşursa sistem sessizce yedek sese geçmez, doğrudan hatayı
              bildirir.
            </div>
          </div>
        )}
      </div>

      {/* 4. Stok İçerik ile Ortak 6 Kurgu Özelliği */}
      <RssEditingAccordions
        projectId={projectId}
        brandColor={brandColor}
        defaultBrandName={defaultBrandName}
        editingConfig={editingConfig}
        onChangeEditingConfig={onChangeEditingConfig}
        outros={outros}
        uploadingOutro={uploadingOutro}
        onUploadOutro={onUploadOutro}
        onDeleteOutro={onDeleteOutro}
        savingSettings={savingSettings}
        settingsSavedNotice={settingsSavedNotice}
        onSaveSettings={onSaveSettings}
      />
    </div>
  );
}
