import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "./config.js";

const run = promisify(execFile);
const STT_SCRIPT = path.resolve("voice/stt.py");

async function withTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "booking-agent-"));
  try {
    return await work(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// Speech-to-text runs locally (faster-whisper via uv), so the manager's audio never leaves the machine.
export function transcribe(audio: Buffer): Promise<string> {
  return withTempDir(async (dir) => {
    const file = path.join(dir, "in.ogg");
    await fs.writeFile(file, audio);
    const { stdout } = await run("uv", ["run", "-q", "--script", STT_SCRIPT, file], { timeout: 120_000 });
    return stdout.trim();
  });
}

export type VoiceNote = { audio: Buffer; durationSec: number };

// Telegram plays a voice note only as OGG/Opus, so edge-tts output (MP3) is converted with ffmpeg.
export function synthesize(text: string): Promise<VoiceNote> {
  return withTempDir(async (dir) => {
    const mp3 = path.join(dir, "out.mp3");
    const ogg = path.join(dir, "out.ogg");
    await run("uvx", ["edge-tts@7.4.2", "--voice", config.voice.ttsVoice, "--text", text, "--write-media", mp3], {
      timeout: 60_000,
    });
    await run("ffmpeg", ["-loglevel", "error", "-y", "-i", mp3, "-c:a", "libopus", "-b:a", "32k", "-ac", "1", ogg]);
    const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", ogg]);
    return { audio: await fs.readFile(ogg), durationSec: Math.ceil(Number(stdout)) };
  });
}
