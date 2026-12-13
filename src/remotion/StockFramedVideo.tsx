import React from "react";
import { getStockTimeline } from "../lib/stock-timeline";
import {
  alignTurkishPhonetics,
  computeSafeSubtitleMarginV,
  groupTimedWords,
  resolveCaptionHighlightHex,
  type StockCaptionColor,
  type StockCaptionPosition,
  type StockCaptionStyle,
} from "../lib/subtitle-timing";
import { AbsoluteFill, Audio, Img, Sequence, spring, useCurrentFrame, useVideoConfig, Video } from "remotion";

export type StockFrameStyle = "none" | "blur_padding" | "modern_card" | "split_screen" | "minimal_glow";

export type StockFramedSubtitlePreviewProps = {
  text: string;
  spokenDurationSeconds: number;
  style: StockCaptionStyle;
  color: StockCaptionColor;
  position: StockCaptionPosition;
  fontSize: number;
  wordsPerLine: number;
  uppercase: boolean;
};

export type StockFramedVideoProps = {
  videoSrc?: string;
  posterSrc?: string;
  sourceDurationSeconds?: number;
  outroDurationSeconds?: number;
  minMainDurationSeconds?: number;
  frameStyle?: StockFrameStyle;
  headline?: string;
  subtitle?: string;
  headlineColor?: string;
  subtitleColor?: string;
  headlineFontSize?: number;
  subtitleFontSize?: number;
  headlineBgColor?: string;
  accentColor?: string;
  logoSrc?: string;
  logoPosition?: "top_left" | "top_right" | "bottom_left" | "bottom_right" | "bottom_center" | "none";
  logoSize?: number;
  showBrandName?: boolean;
  brandNameText?: string;
  brandNameLayout?: "row" | "stack";
  brandNameColor?: string;
  customOverlaySrc?: string;
  outroSrc?: string;
  musicSrc?: string;
  musicOffsetSeconds?: number;
  originalVolume?: number;
  musicVolume?: number;
  flipHorizontal?: boolean;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  voiceoverSrc?: string;
  voiceVolume?: number;
  voiceDelaySeconds?: number;
  autoDucking?: boolean;
  patternInterruptZoom?: boolean;
  subtitleConfig?: StockFramedSubtitlePreviewProps;
};

export const defaultStockFramedProps: StockFramedVideoProps = {
  videoSrc: "",
  frameStyle: "blur_padding",
  headline: "Öne Çıkan Başlık",
  subtitle: "Doğal ve etkileyici anlar",
  headlineColor: "#ffffff",
  subtitleColor: "#cbd5e1",
  headlineFontSize: 34,
  subtitleFontSize: 20,
  headlineBgColor: "rgba(10, 12, 20, 0.78)",
  accentColor: "#6d5dfc",
  logoPosition: "top_right",
  logoSize: 130,
  showBrandName: false,
  brandNameText: "",
  brandNameLayout: "row",
  brandNameColor: "#ffffff",
  flipHorizontal: false,
  originalVolume: 1,
  musicVolume: 0.5,
};

export function StockFramedVideo({
  videoSrc,
  posterSrc,
  sourceDurationSeconds,
  outroDurationSeconds,
  minMainDurationSeconds,
  frameStyle = "blur_padding",
  headline = "",
  subtitle = "",
  headlineColor = "#ffffff",
  subtitleColor = "#cbd5e1",
  headlineFontSize = 34,
  subtitleFontSize = 20,
  headlineBgColor = "rgba(10, 12, 20, 0.78)",
  accentColor = "#6d5dfc",
  logoSrc,
  logoPosition = "top_right",
  logoSize = 130,
  showBrandName = false,
  brandNameText = "",
  brandNameLayout = "row",
  brandNameColor = "#ffffff",
  customOverlaySrc,
  outroSrc,
  musicSrc,
  musicOffsetSeconds = 0,
  originalVolume = 1,
  musicVolume = 0.5,
  flipHorizontal = false,
  trimStartSeconds = 0,
  trimEndSeconds = 0,
  voiceoverSrc,
  voiceVolume = 1,
  voiceDelaySeconds = 0,
  autoDucking = true,
  patternInterruptZoom = false,
  subtitleConfig,
}: StockFramedVideoProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const timeline = getStockTimeline({
    sourceDurationSeconds,
    fps,
    trimStartSeconds,
    trimEndSeconds,
    hasOutro: Boolean(outroSrc),
    outroDurationSeconds,
    minMainDurationSeconds,
  });
  const startFromFrames = timeline?.trimStartFrames ?? 0;
  const outroDurationFrames = timeline?.outroDurationInFrames ?? 0;
  const mainDuration = timeline?.mainDurationInFrames ?? 0;
  const zoomScale = patternInterruptZoom ? 1 + 0.07 * Math.min(1, frame / Math.max(1, mainDuration)) : 1;
  const fgVideoStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    transform: [patternInterruptZoom ? `scale(${zoomScale.toFixed(4)})` : "", flipHorizontal === true ? "scaleX(-1)" : ""].filter(Boolean).join(" ") || undefined,
  };

  // Entrance spring for headline
  const headlineSpring = spring({
    frame,
    fps,
    config: { damping: 15, stiffness: 120 },
  });

  // Entrance for logo & brand
  const logoSpring = spring({
    frame: frame - 6,
    fps,
    config: { damping: 14, stiffness: 110 },
  });

  const titleText = (headline || "").trim();
  const subText = (subtitle || "").trim();
  const brandText = (brandNameText || "").trim();
  const hasTopBrand = (logoPosition === "top_left" || logoPosition === "top_right") &&
    Boolean(logoSrc || (showBrandName && brandText));

  // Logo position container styles
  const getLogoContainerStyle = (): React.CSSProperties => {
    const base: React.CSSProperties = {
      position: "absolute",
      zIndex: 35,
      opacity: logoSpring,
      transform: `scale(${0.85 + logoSpring * 0.15})`,
      display: "flex",
      alignItems: "center",
      filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.6))",
      flexDirection: brandNameLayout === "stack" ? "column" : "row",
      gap: brandNameLayout === "stack" ? 6 : 12,
    };

    switch (logoPosition) {
      case "top_left":
        return { ...base, top: 40, left: 40 };
      case "top_right":
        return {
          ...base,
          top: 40,
          right: 40,
          flexDirection: brandNameLayout === "stack" ? "column" : "row-reverse",
        };
      case "bottom_left":
        return { ...base, bottom: 50, left: 40 };
      case "bottom_right":
        return {
          ...base,
          bottom: 50,
          right: 40,
          flexDirection: brandNameLayout === "stack" ? "column" : "row-reverse",
        };
      case "bottom_center":
        return {
          ...base,
          bottom: 50,
          left: "50%",
          transform: `translateX(-50%) scale(${0.85 + logoSpring * 0.15})`,
          flexDirection: "column",
          alignItems: "center",
        };
      default:
        return { display: "none" };
    }
  };

  if (!timeline) return <AbsoluteFill style={{ backgroundColor: "#090a10" }} />;

  return (
    <AbsoluteFill style={{ backgroundColor: "#090a10", overflow: "hidden" }}>
      <Sequence from={0} durationInFrames={mainDuration}>
        {/* Background blurred video (only when frameStyle is not 'none') */}
        {videoSrc && frameStyle !== "none" && (
          <AbsoluteFill
            style={{
              filter: "blur(32px) brightness(0.48) saturate(1.2)",
              transform: "scale(1.15)",
            }}
          >
            <Video
              src={videoSrc}
              startFrom={startFromFrames}
              muted
              style={{ width: "100%", height: "100%", objectFit: "cover", transform: flipHorizontal === true ? "scaleX(-1)" : undefined }}
            />
          </AbsoluteFill>
        )}

        {/* Foreground container according to frame style */}
        <AbsoluteFill style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
          {frameStyle === "none" && videoSrc && (
            <AbsoluteFill style={{ width: "100%", height: "100%", overflow: "hidden" }}>
              {posterSrc && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={posterSrc} alt="" style={{ ...fgVideoStyle, position: "absolute", inset: 0 }} />
              )}
              <Video
                src={videoSrc}
                startFrom={startFromFrames}
                volume={originalVolume}
                style={{ ...fgVideoStyle, position: "relative", zIndex: 1 }}
              />
            </AbsoluteFill>
          )}

          {frameStyle === "blur_padding" && (
            <div
              style={{
                width: "92%",
                height: "88%",
                borderRadius: 24,
                overflow: "hidden",
                border: `2px solid ${accentColor}55`,
                boxShadow: "0 24px 70px rgba(0,0,0,0.6)",
                position: "relative",
              }}
            >
              {posterSrc && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={posterSrc} alt="" style={{ ...fgVideoStyle, position: "absolute", inset: 0 }} />
              )}
              {videoSrc && (
                <Video
                  src={videoSrc}
                  startFrom={startFromFrames}
                  volume={originalVolume}
                  style={{ ...fgVideoStyle, position: "relative", zIndex: 1 }}
                />
              )}
            </div>
          )}

          {frameStyle === "modern_card" && (
            <div
              style={{
                width: "88%",
                height: "82%",
                borderRadius: 32,
                overflow: "hidden",
                border: `3px solid ${accentColor}88`,
                boxShadow: `0 30px 90px rgba(0,0,0,0.7), 0 0 40px ${accentColor}33`,
                position: "relative",
              }}
            >
              {posterSrc && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={posterSrc} alt="" style={{ ...fgVideoStyle, position: "absolute", inset: 0 }} />
              )}
              {videoSrc && (
                <Video
                  src={videoSrc}
                  startFrom={startFromFrames}
                  volume={originalVolume}
                  style={{ ...fgVideoStyle, position: "relative", zIndex: 1 }}
                />
              )}
            </div>
          )}

          {frameStyle === "split_screen" && (
            <div
              style={{
                width: "94%",
                height: "68%",
                borderRadius: 20,
                overflow: "hidden",
                border: `2px solid ${accentColor}44`,
                boxShadow: "0 20px 60px rgba(0,0,0,0.6)",
                position: "relative",
              }}
            >
              {posterSrc && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={posterSrc} alt="" style={{ ...fgVideoStyle, position: "absolute", inset: 0 }} />
              )}
              {videoSrc && (
                <Video
                  src={videoSrc}
                  startFrom={startFromFrames}
                  volume={originalVolume}
                  style={{ ...fgVideoStyle, position: "relative", zIndex: 1 }}
                />
              )}
            </div>
          )}

          {frameStyle === "minimal_glow" && (
            <div
              style={{
                width: "96%",
                height: "94%",
                borderRadius: 16,
                overflow: "hidden",
                border: `1.5px solid ${accentColor}`,
                boxShadow: `0 0 25px ${accentColor}55`,
                position: "relative",
              }}
            >
              {posterSrc && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={posterSrc} alt="" style={{ ...fgVideoStyle, position: "absolute", inset: 0 }} />
              )}
              {videoSrc && (
                <Video
                  src={videoSrc}
                  startFrom={startFromFrames}
                  volume={originalVolume}
                  style={{ ...fgVideoStyle, position: "relative", zIndex: 1 }}
                />
              )}
            </div>
          )}
        </AbsoluteFill>

        {/* Custom PNG Overlay Frame (If chosen) */}
        {customOverlaySrc && (
          <AbsoluteFill style={{ zIndex: 25, pointerEvents: "none" }}>
            <Img
              src={customOverlaySrc}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          </AbsoluteFill>
        )}

        {/* Brand Logo & Brand Name Badge */}
        {logoPosition !== "none" && (logoSrc || (showBrandName && brandText)) && (
          <div style={getLogoContainerStyle()}>
            {logoSrc && (
              <Img
                src={logoSrc}
                style={{
                  maxWidth: logoSize,
                  maxHeight: Math.round(logoSize * 0.75),
                  objectFit: "contain",
                }}
              />
            )}
            {showBrandName && brandText && (
              <span
                style={{
                  color: brandNameColor,
                  fontFamily: '"DejaVu Sans", Arial, sans-serif',
                  fontWeight: 800,
                  fontSize: Math.max(16, Math.min(Math.round(logoSize * 0.22), 30)),
                  letterSpacing: "-0.01em",
                  textShadow: "0 2px 8px rgba(0,0,0,0.8)",
                  whiteSpace: "nowrap",
                }}
              >
                {brandText}
              </span>
            )}
          </div>
        )}

        {/* Headline & Subtitle Banner Card */}
        {(titleText || subText) && (
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: hasTopBrand ? 250 : frameStyle === "split_screen" ? 70 : 120,
              transform: `translateX(-50%) translateY(${(1 - headlineSpring) * -30}px) scale(${0.9 + headlineSpring * 0.1})`,
              opacity: headlineSpring,
              zIndex: 20,
              width: "86%",
              maxWidth: 920,
              backgroundColor: headlineBgColor,
              borderRadius: 22,
              padding: "18px 28px",
              boxShadow: "0 18px 50px rgba(0,0,0,0.65), 0 0 20px rgba(0,0,0,0.3)",
              border: `1.5px solid ${accentColor}66`,
              textAlign: "center",
              backdropFilter: "blur(12px)",
            }}
          >
            {titleText && (
              <h1
                style={{
                  margin: 0,
                  color: headlineColor,
                  fontFamily: '"DejaVu Sans", Arial, sans-serif',
                  fontSize: headlineFontSize || 34,
                  fontWeight: 800,
                  lineHeight: 1.2,
                  letterSpacing: "-0.02em",
                  textShadow: "0 2px 8px rgba(0,0,0,0.5)",
                }}
              >
                {titleText}
              </h1>
            )}
            {subText && (
              <p
                style={{
                  margin: "8px 0 0",
                  color: subtitleColor,
                  fontFamily: '"DejaVu Sans", Arial, sans-serif',
                  fontSize: subtitleFontSize || 20,
                  fontWeight: 500,
                  lineHeight: 1.3,
                }}
              >
                {subText}
              </p>
            )}
          </div>
        )}

        {/* Live Animated Subtitles inside main stage (never over outro) */}
        {subtitleConfig && subtitleConfig.style !== "off" && subtitleConfig.text.trim() && (
          <StockSubtitleOverlay
            config={subtitleConfig}
            frame={frame}
            fps={fps}
            delaySeconds={voiceoverSrc ? voiceDelaySeconds : 0}
            accentColor={accentColor}
            frameStyle={frameStyle}
            logoPosition={logoPosition}
            logoSize={logoSize}
          />
        )}

        {voiceoverSrc && (
          <Sequence
            from={Math.max(0, Math.round(voiceDelaySeconds * fps))}
            durationInFrames={Math.max(1, mainDuration - Math.max(0, Math.round(voiceDelaySeconds * fps)))}
          >
            <Audio src={voiceoverSrc} volume={voiceVolume} />
          </Sequence>
        )}

      </Sequence>

      {musicSrc && (
        <Audio
          src={musicSrc}
          startFrom={Math.max(0, Math.round(musicOffsetSeconds * fps))}
          volume={voiceoverSrc && autoDucking ? musicVolume * 0.35 : musicVolume}
          loop
        />
      )}

      {/* Outro Video Sequence at the end */}
      {outroSrc && (
        <Sequence from={mainDuration} durationInFrames={outroDurationFrames}>
          <AbsoluteFill style={{ backgroundColor: "#000000" }}>
            <Video
              src={outroSrc}
              style={{ width: "100%", height: "100%", objectFit: "contain" }}
            />
          </AbsoluteFill>
        </Sequence>
      )}
    </AbsoluteFill>
  );
}

function StockSubtitleOverlay({
  config,
  frame,
  fps,
  delaySeconds,
  accentColor,
  frameStyle,
  logoPosition,
  logoSize,
}: {
  config: StockFramedSubtitlePreviewProps;
  frame: number;
  fps: number;
  delaySeconds: number;
  accentColor: string;
  frameStyle: StockFrameStyle;
  logoPosition: string;
  logoSize: number;
}) {
  const words = alignTurkishPhonetics(config.text, config.spokenDurationSeconds, {
    delaySeconds,
    uppercase: config.uppercase,
  });
  if (!words.length) return null;

  const chunks = groupTimedWords(words, config.wordsPerLine);
  const currentMs = (frame / fps) * 1000;
  const activeChunk = chunks.find((c) => currentMs >= c.startMs && currentMs <= c.endMs);
  if (!activeChunk) return null;

  const marginV = computeSafeSubtitleMarginV({
    position: config.position,
    frameStyle,
    logoPosition,
    logoSize,
    height: 1920,
  });
  const highlightHex = resolveCaptionHighlightHex(config.color, accentColor);
  const fontSize = Math.max(28, Math.min(84, Math.round(config.fontSize || 56)));
  const isLightHighlight = config.color === "yellow" || config.color === "green" || config.color === "cyan";

  const containerBase: React.CSSProperties = {
    position: "absolute",
    left: 64,
    right: 64,
    bottom: marginV,
    zIndex: 42,
    display: "flex",
    justifyContent: "center",
    pointerEvents: "none",
  };

  if (config.style === "glass_pill") {
    return (
      <div style={containerBase}>
        <div
          style={{
            backgroundColor: config.color === "white" ? "rgba(17, 24, 39, 0.88)" : highlightHex,
            color: isLightHighlight ? "#0a0c14" : "#ffffff",
            fontFamily: '"Montserrat", "DejaVu Sans", sans-serif',
            fontWeight: 800,
            fontSize,
            lineHeight: 1.18,
            padding: "12px 30px",
            borderRadius: 999,
            boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
            textAlign: "center",
          }}
        >
          {activeChunk.words.map((w) => w.word).join(" ")}
        </div>
      </div>
    );
  }

  return (
    <div style={containerBase}>
      <div
        style={{
          fontFamily: '"Montserrat", "DejaVu Sans", sans-serif',
          fontWeight: config.style === "editorial_clean" ? 600 : 900,
          fontSize,
          lineHeight: 1.2,
          letterSpacing: config.style === "editorial_clean" ? "0.03em" : "-0.01em",
          textAlign: "center",
          backgroundColor: config.style === "bold_headline_bar" ? "rgba(10, 12, 20, 0.78)" : "transparent",
          padding: config.style === "bold_headline_bar" ? "10px 22px" : "0 8px",
          borderRadius: config.style === "bold_headline_bar" ? 12 : 0,
          textShadow:
            config.style === "editorial_clean"
              ? "0 3px 12px rgba(0,0,0,0.85)"
              : "-3px -3px 0 #080a10, 3px -3px 0 #080a10, -3px 3px 0 #080a10, 3px 3px 0 #080a10, 0 6px 16px rgba(0,0,0,0.75)",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "0.26em",
        }}
      >
        {activeChunk.words.map((w, idx) => {
          const isCurrent = currentMs >= w.startMs && currentMs <= w.endMs;
          const isSpoken = currentMs >= w.startMs;
          let color = "#ffffff";
          let transform = "scale(1)";

          if (config.style === "reels_pop" && isCurrent) {
            color = highlightHex;
            transform = "scale(1.12)";
          } else if (config.style === "karaoke_glow") {
            color = isSpoken ? highlightHex : "rgba(255,255,255,0.45)";
          } else if (config.style === "bold_headline_bar" && idx === activeChunk.words.length - 1) {
            color = highlightHex;
          }

          return (
            <span key={`${w.startMs}-${idx}`} style={{ color, transform, transition: "transform 60ms ease-out", display: "inline-block" }}>
              {w.word}
            </span>
          );
        })}
      </div>
    </div>
  );
}
