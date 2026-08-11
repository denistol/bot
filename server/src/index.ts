import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { engine } from "./torrent";
import { streamRemuxedMp4, type RemuxMode } from "./stream";
import type { AddTorrentBody } from "./types";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3001);
const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "magflow" });
});

/**
 * Add a magnet link, wait for metadata, return video files.
 */
app.post("/api/torrent", async (req, res) => {
  try {
    const body = req.body as AddTorrentBody;
    const magnet = body.magnet?.trim();
    if (!magnet) {
      res.status(400).json({ error: "magnet is required" });
      return;
    }

    const info = await engine.addMagnet(magnet);
    if (info.files.length === 0) {
      res.status(422).json({
        error: "No supported video files found in torrent",
        infoHash: info.infoHash,
        name: info.name,
      });
      return;
    }

    res.json(info);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to add torrent";
    console.error("[api] add torrent:", err);
    res.status(500).json({ error: message });
  }
});

app.get("/api/torrent/:infoHash", (req, res) => {
  const status = engine.getStatus(req.params.infoHash);
  if (!status) {
    res.status(404).json({ error: "Torrent not found" });
    return;
  }
  res.json(status);
});

/**
 * Stream a selected file as fragmented MP4 via ffmpeg remux.
 * Query: ?mode=copy|transcode (default copy)
 */
app.get("/api/stream/:infoHash/:fileIndex", (req, res) => {
  try {
    const { infoHash, fileIndex: fileIndexRaw } = req.params;
    const fileIndex = Number(fileIndexRaw);
    if (!Number.isInteger(fileIndex) || fileIndex < 0) {
      res.status(400).json({ error: "Invalid file index" });
      return;
    }

    const modeParam = String(req.query.mode ?? "copy");
    const mode: RemuxMode = modeParam === "transcode" ? "transcode" : "copy";

    const file = engine.prepareSequential(infoHash, fileIndex);
    console.log(
      `[stream] ${infoHash.slice(0, 8)}… file=${file.name} mode=${mode} size=${file.length}`,
    );

    streamRemuxedMp4(file, res, mode);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Stream failed";
    console.error("[api] stream:", err);
    if (!res.headersSent) {
      res.status(404).json({ error: message });
    }
  }
});

// Serve built client in production
const clientDist = path.resolve(__dirname, "../../client/dist");
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

const server = app.listen(PORT, () => {
  console.log(`[magflow] server listening on http://localhost:${PORT}`);
});

function shutdown() {
  console.log("[magflow] shutting down…");
  engine.destroy();
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
