# Magflow

Stream video from a magnet link over HTTP.

**Flow:** magnet → WebTorrent (sequential file download) → ffmpeg remux to fragmented MP4 → chunked HTTP → browser `<video>`.

## Stack

- **Bun** — package manager / workspaces
- **Express** + TypeScript API (runs on **Node** via `tsx`; WebTorrent needs Node’s libuv)
- **React** + Vite frontend
- **WebTorrent** for server-side torrent session
- **FFmpeg** for live remux (`-c copy` with H.264/AAC transcode fallback)

> Bun is used for installs and the Vite client. The API process uses Node because WebTorrent’s native WebRTC bindings call libuv APIs that Bun does not fully support yet.

## Requirements

- [Bun](https://bun.sh)
- `ffmpeg` on `PATH`

## Setup

```bash
bun install
```

## Develop

```bash
# terminal 1 — API on :3001
bun run dev:server

# terminal 2 — UI on :5173 (proxies /api → :3001)
bun run dev:client
```

Open http://localhost:5173

## API

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/torrent` | Body `{ "magnet": "magnet:?…" }` — add torrent, return video files |
| `GET` | `/api/torrent/:infoHash` | Download / peer status |
| `GET` | `/api/stream/:infoHash/:fileIndex?mode=copy\|transcode` | Chunked `video/mp4` stream |

## Notes

- Non-video files are deselected; only the chosen media file is downloaded sequentially.
- Early pieces are prioritized so playback can start before the full file arrives.
- Remux uses `frag_keyframe+empty_moov+default_base_moof` for progressive fMP4.
- If codec copy fails in the player, toggle **transcode H.264** in the UI.
