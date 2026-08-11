import path from "node:path";
import fs from "node:fs";
import WebTorrent from "webtorrent";
import type { Torrent, TorrentFile } from "webtorrent";
import type { MediaFileInfo, TorrentInfo } from "./types";

const VIDEO_EXTENSIONS = new Set([
  ".avi",
  ".mkv",
  ".mp4",
  ".mov",
  ".wmv",
  ".m4v",
  ".webm",
  ".flv",
  ".ts",
  ".m2ts",
  ".mpg",
  ".mpeg",
]);

const DOWNLOAD_DIR = path.resolve(process.cwd(), "downloads");

function ensureDownloadDir() {
  if (!fs.existsSync(DOWNLOAD_DIR)) {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
  }
}

function isVideoFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

function toMediaFiles(torrent: Torrent): MediaFileInfo[] {
  return torrent.files
    .map((file, index) => ({
      index,
      name: path.basename(file.name),
      path: file.path,
      length: file.length,
    }))
    .filter((file) => isVideoFile(file.path))
    .sort((a, b) => b.length - a.length);
}

/** Byte offset of a file within the torrent (files are contiguous in piece space). */
function fileOffsetBytes(torrent: Torrent, fileIndex: number): number {
  let offset = 0;
  for (let i = 0; i < fileIndex; i++) {
    offset += torrent.files[i]?.length ?? 0;
  }
  return offset;
}

function waitForReady(torrent: Torrent): Promise<void> {
  if (torrent.ready) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      torrent.off("ready", onReady);
      torrent.off("error", onError);
    };
    torrent.once("ready", onReady);
    torrent.once("error", onError);
  });
}

export class TorrentEngine {
  private client: WebTorrent.Instance;
  private torrents = new Map<string, Torrent>();

  constructor() {
    ensureDownloadDir();
    this.client = new WebTorrent();
    this.client.on("error", (err) => {
      console.error("[torrent] client error:", err);
    });
  }

  async addMagnet(magnet: string): Promise<TorrentInfo> {
    const trimmed = magnet.trim();
    if (!trimmed.startsWith("magnet:")) {
      throw new Error("Invalid magnet link");
    }

    const existing = this.findByMagnet(trimmed);
    if (existing) {
      await waitForReady(existing);
      return this.toInfo(existing);
    }

    const torrent = await new Promise<Torrent>((resolve, reject) => {
      const t = this.client.add(trimmed, {
        path: DOWNLOAD_DIR,
        destroyStoreOnDestroy: false,
      });

      const onReady = () => {
        cleanup();
        resolve(t);
      };
      const onError = (err: Error) => {
        cleanup();
        reject(err);
      };
      const cleanup = () => {
        t.off("ready", onReady);
        t.off("error", onError);
      };

      t.once("ready", onReady);
      t.once("error", onError);

      // Deselect everything until a file is chosen for streaming
      t.on("metadata", () => {
        for (const file of t.files) {
          file.deselect();
        }
        if (t.pieces.length > 0) {
          t.deselect(0, t.pieces.length - 1, 0);
        }
      });
    });

    this.torrents.set(torrent.infoHash, torrent);
    return this.toInfo(torrent);
  }

  getTorrent(infoHash: string): Torrent | undefined {
    return (
      this.torrents.get(infoHash.toLowerCase()) ??
      this.client.get(infoHash) ??
      undefined
    );
  }

  getFile(infoHash: string, fileIndex: number): TorrentFile {
    const torrent = this.getTorrent(infoHash);
    if (!torrent) {
      throw new Error("Torrent not found");
    }
    if (!torrent.ready) {
      throw new Error("Torrent metadata not ready");
    }
    const file = torrent.files[fileIndex];
    if (!file) {
      throw new Error("File not found");
    }
    if (!isVideoFile(file.path)) {
      throw new Error("Selected file is not a supported video format");
    }
    return file;
  }

  /**
   * Prioritize sequential download of a single media file.
   * Other files stay deselected / lowest priority.
   */
  prepareSequential(infoHash: string, fileIndex: number): TorrentFile {
    const torrent = this.getTorrent(infoHash);
    if (!torrent) {
      throw new Error("Torrent not found");
    }

    for (const file of torrent.files) {
      file.deselect();
    }

    const file = this.getFile(infoHash, fileIndex);
    // Select the whole file; createReadStream will pull pieces in order
    file.select();

    // Boost early pieces so playback can start quickly
    const pieceLength = torrent.pieceLength || 1;
    const fileOffset = fileOffsetBytes(torrent, fileIndex);
    const startPiece = Math.floor(fileOffset / pieceLength);
    const endPiece = Math.floor((fileOffset + file.length - 1) / pieceLength);
    const headPieces = Math.min(endPiece, startPiece + 8);

    for (let i = startPiece; i <= headPieces; i++) {
      torrent.select(i, i, 1);
    }

    return file;
  }

  getStatus(infoHash: string) {
    const torrent = this.getTorrent(infoHash);
    if (!torrent) return null;
    return {
      infoHash: torrent.infoHash,
      name: torrent.name,
      progress: torrent.progress,
      downloadSpeed: torrent.downloadSpeed,
      uploadSpeed: torrent.uploadSpeed,
      numPeers: torrent.numPeers,
      timeRemaining: torrent.timeRemaining,
      ready: torrent.ready,
      files: toMediaFiles(torrent),
    };
  }

  destroy() {
    this.client.destroy();
  }

  private findByMagnet(magnet: string): Torrent | undefined {
    const hashMatch = magnet.match(/btih:([a-fA-F0-9]{40}|[a-zA-Z2-7]{32})/i);
    if (!hashMatch) return undefined;
    return this.getTorrent(hashMatch[1]);
  }

  private toInfo(torrent: Torrent): TorrentInfo {
    return {
      infoHash: torrent.infoHash,
      name: torrent.name,
      files: toMediaFiles(torrent),
      ready: torrent.ready,
    };
  }
}

export const engine = new TorrentEngine();
