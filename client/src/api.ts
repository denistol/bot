export type MediaFileInfo = {
  index: number;
  name: string;
  path: string;
  length: number;
};

export type TorrentInfo = {
  infoHash: string;
  name: string;
  files: MediaFileInfo[];
  ready: boolean;
};

export type TorrentStatus = TorrentInfo & {
  progress: number;
  downloadSpeed: number;
  uploadSpeed: number;
  numPeers: number;
  timeRemaining: number;
};

export async function addMagnet(magnet: string): Promise<TorrentInfo> {
  const res = await fetch("/api/torrent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ magnet }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error ?? "Failed to add torrent");
  }
  return data as TorrentInfo;
}

export async function getStatus(infoHash: string): Promise<TorrentStatus> {
  const res = await fetch(`/api/torrent/${infoHash}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error ?? "Torrent not found");
  }
  return data as TorrentStatus;
}

export function streamUrl(
  infoHash: string,
  fileIndex: number,
  mode: "copy" | "transcode" = "copy",
): string {
  return `/api/stream/${infoHash}/${fileIndex}?mode=${mode}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[i]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}
