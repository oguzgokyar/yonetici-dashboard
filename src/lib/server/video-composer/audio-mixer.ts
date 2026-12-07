import fs from "node:fs";
import path from "node:path";

export function resolveLocalMusicTrackPath(
  musicTrack: string | undefined,
  projectDir = process.cwd()
): string {
  if (!musicTrack || musicTrack === "none") return "";
  let resolved = musicTrack;
  if (resolved.startsWith("/")) {
    resolved = path.join(projectDir, "public", resolved);
  }
  if (fs.existsSync(/*turbopackIgnore: true*/ resolved)) {
    return resolved;
  }
  const defaultPublic = path.join(projectDir, "public", "audio", "ambient_track.mp3");
  if (fs.existsSync(/*turbopackIgnore: true*/ defaultPublic)) {
    return defaultPublic;
  }
  return "";
}

export function buildVoiceAndLocalMusicFilters(options: {
  voiceInputIdx: number;
  bgmInputIdx: number | null;
  totalDurationSeconds: number;
  voiceVolume: number;
  voiceDelaySeconds: number;
  musicVolume: number;
  autoDucking: boolean;
}): { filterLines: string[]; finalAudioLabel: string } {
  const totDur = Math.max(1, options.totalDurationSeconds).toFixed(3);
  const voiceVol = Math.max(0, Math.min(2, options.voiceVolume));
  const delayMs = Math.max(0, Math.round(options.voiceDelaySeconds * 1000));
  const voiceLabel = "avoice";
  const filterLines: string[] = [];

  const delayPart = delayMs > 0 ? `adelay=${delayMs}|${delayMs},` : "";
  filterLines.push(
    `[${options.voiceInputIdx}:a]${delayPart}aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,volume=${voiceVol},apad,atrim=duration=${totDur},asetpts=PTS-STARTPTS[${voiceLabel}]`
  );

  let finalAudioLabel = voiceLabel;
  const musicVol = Math.max(0, Math.min(1, options.musicVolume));

  if (options.bgmInputIdx !== null && musicVol > 0) {
    const bgmLabel = "abgm";
    const mixedLabel = "aout";
    filterLines.push(
      `[${options.bgmInputIdx}:a]aloop=loop=-1:size=2147483647,aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,atrim=duration=${totDur},asetpts=PTS-STARTPTS,volume=${musicVol}[${bgmLabel}]`
    );

    if (options.autoDucking) {
      filterLines.push(
        `[${voiceLabel}]asplit=2[av_mix][av_sc]`,
        `[${bgmLabel}][av_sc]sidechaincompress=threshold=0.02:ratio=6:attack=25:release=350[abgm_ducked]`,
        `[av_mix][abgm_ducked]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[${mixedLabel}]`
      );
    } else {
      filterLines.push(
        `[${voiceLabel}][${bgmLabel}]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[${mixedLabel}]`
      );
    }
    finalAudioLabel = mixedLabel;
  }

  return { filterLines, finalAudioLabel };
}
