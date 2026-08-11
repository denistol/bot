import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { Readable } from "node:stream";
import type { Response } from "express";
import type { TorrentFile } from "webtorrent";

export type RemuxMode = "copy" | "transcode";

function buildFfmpegArgs(mode: RemuxMode): string[] {
  const commonOut = [
    "-f",
    "mp4",
    "-movflags",
    "frag_keyframe+empty_moov+default_base_moof",
    "pipe:1",
  ];

  if (mode === "copy") {
    return ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-c", "copy", ...commonOut];
  }

  // Fallback when codecs are incompatible with MP4 remux
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    "pipe:0",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    ...commonOut,
  ];
}

function pipeTorrentToFfmpeg(
  file: TorrentFile,
  ffmpeg: ChildProcessWithoutNullStreams,
): Readable {
  const torrentStream = file.createReadStream();

  torrentStream.on("error", (err) => {
    console.error("[stream] torrent read error:", err);
    if (!ffmpeg.killed) ffmpeg.kill("SIGKILL");
  });

  torrentStream.pipe(ffmpeg.stdin);

  ffmpeg.stdin.on("error", (err) => {
    // EPIPE is expected when ffmpeg exits early
    if ((err as NodeJS.ErrnoException).code !== "EPIPE") {
      console.error("[stream] ffmpeg stdin error:", err);
    }
  });

  return torrentStream as unknown as Readable;
}

/**
 * Remux a webtorrent file into fragmented MP4 and pipe into an Express response.
 * Tries codec copy first conceptually; caller can choose mode.
 * For simplicity we start with copy; on ffmpeg failure the route may retry with transcode.
 */
export function streamRemuxedMp4(
  file: TorrentFile,
  res: Response,
  mode: RemuxMode = "copy",
): ChildProcessWithoutNullStreams {
  const args = buildFfmpegArgs(mode);
  const ffmpeg = spawn("ffmpeg", args, {
    stdio: ["pipe", "pipe", "pipe"],
  });

  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Transfer-Encoding", "chunked");
  res.setHeader("Cache-Control", "no-cache, no-store");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Accept-Ranges", "none");

  const torrentStream = pipeTorrentToFfmpeg(file, ffmpeg);

  ffmpeg.stderr.on("data", (chunk: Buffer) => {
    const msg = chunk.toString().trim();
    if (msg) console.error("[ffmpeg]", msg);
  });

  ffmpeg.stdout.pipe(res);

  const cleanup = () => {
    torrentStream.destroy();
    if (!ffmpeg.killed) {
      ffmpeg.kill("SIGKILL");
    }
  };

  res.on("close", cleanup);
  res.on("error", cleanup);

  ffmpeg.on("error", (err) => {
    console.error("[ffmpeg] spawn error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to start ffmpeg" });
    } else {
      res.end();
    }
    cleanup();
  });

  ffmpeg.on("close", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[ffmpeg] exited with code ${code} (mode=${mode})`);
    }
    if (!res.writableEnded) {
      res.end();
    }
  });

  return ffmpeg;
}
