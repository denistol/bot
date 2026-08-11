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

export type AddTorrentBody = {
  magnet?: string;
};
