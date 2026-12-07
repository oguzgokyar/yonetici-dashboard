import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function resolveMediaBin(name: "ffmpeg" | "ffprobe"): string {
  for (const p of [`/usr/local/bin/${name}`, `/usr/bin/${name}`]) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return name;
}

export interface AppendOutroOptions {
  mainVideoPath: string;
  mainDurationSeconds: number;
  outroPath: string;
  outroDurationSeconds: number;
  outroHasAudio: boolean;
  outputPath: string;
  width?: number;
  height?: number;
  fps?: number;
  cwd?: string;
}

export async function appendOutroToVideo(options: AppendOutroOptions): Promise<void> {
  const width = Math.max(2, Math.floor((options.width ?? 1080) / 2) * 2);
  const height = Math.max(2, Math.floor((options.height ?? 1920) / 2) * 2);
  const fps = options.fps ?? 30;
  const mainDuration = Math.max(0.1, options.mainDurationSeconds);
  const outroDuration = Math.max(0.1, options.outroDurationSeconds);

  const concatInputs = ["-i", options.mainVideoPath, "-i", options.outroPath];
  if (!options.outroHasAudio) {
    concatInputs.push("-f", "lavfi", "-t", String(outroDuration), "-i", "anullsrc=r=44100:cl=stereo");
  }

  const videoFilter = (index: number, duration: number) =>
    `[${index}:v:0]trim=duration=${duration},setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps},setsar=1[v${index}]`;
  const audioFilter = (input: number, output: number, duration: number) =>
    `[${input}:a:0]aformat=sample_rates=44100:channel_layouts=stereo,apad,atrim=duration=${duration},asetpts=PTS-STARTPTS[a${output}]`;

  const partOutput = `${options.outputPath}.outro-part.mp4`;
  const concatArgs = [
    "-y",
    ...concatInputs,
    "-filter_complex",
    [
      videoFilter(0, mainDuration),
      videoFilter(1, outroDuration),
      audioFilter(0, 0, mainDuration),
      audioFilter(options.outroHasAudio ? 1 : 2, 1, outroDuration),
      "[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]",
    ].join(";"),
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-t",
    String(mainDuration + outroDuration),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "22",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    partOutput,
  ];

  try {
    await execFileAsync(resolveMediaBin("ffmpeg"), concatArgs, {
      cwd: options.cwd || process.cwd(),
      timeout: 180_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (!fs.existsSync(partOutput) || fs.statSync(partOutput).size < 1024) {
      throw new Error("Outro birleştirme çıktısı oluşturulamadı.");
    }
    fs.renameSync(partOutput, options.outputPath);
  } finally {
    if (fs.existsSync(partOutput)) {
      fs.rmSync(partOutput, { force: true });
    }
  }
}
