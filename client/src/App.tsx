import { useEffect, useRef, useState, useTransition } from "react";
import {
  addMagnet,
  formatBytes,
  formatSpeed,
  getStatus,
  streamUrl,
  type MediaFileInfo,
  type TorrentInfo,
  type TorrentStatus,
} from "./api";

type Stage = "idle" | "resolving" | "ready" | "playing";

export default function App() {
  const [magnet, setMagnet] = useState("");
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [torrent, setTorrent] = useState<TorrentInfo | null>(null);
  const [selected, setSelected] = useState<MediaFileInfo | null>(null);
  const [status, setStatus] = useState<TorrentStatus | null>(null);
  const [mode, setMode] = useState<"copy" | "transcode">("copy");
  const [waitingForMedia, setWaitingForMedia] = useState(false);
  const [isPending, startTransition] = useTransition();
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!torrent) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getStatus(torrent.infoHash);
        if (!cancelled) setStatus(next);
      } catch {
        // ignore transient status errors
      }
    };
    tick();
    const id = window.setInterval(tick, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [torrent]);

  const onResolve = async () => {
    setError(null);
    setSelected(null);
    setStatus(null);
    setStage("resolving");
    startTransition(() => {
      /* keep UI responsive while resolving */
    });
    try {
      const info = await addMagnet(magnet);
      setTorrent(info);
      setStage("ready");
      if (info.files.length === 1) {
        setSelected(info.files[0]);
      }
    } catch (err) {
      setStage("idle");
      setTorrent(null);
      setError(err instanceof Error ? err.message : "Something went wrong");
    }
  };

  const onPlay = (file: MediaFileInfo) => {
    setSelected(file);
    setStage("playing");
    setWaitingForMedia(true);
    setError(null);
  };

  const videoSrc =
    torrent && selected
      ? streamUrl(torrent.infoHash, selected.index, mode)
      : undefined;

  return (
    <main className="app">
      <header className="brand">
        <h1 className="brand__name">
          Mag<span>flow</span>
        </h1>
        <p className="brand__tag">
          Paste a magnet link. Stream the video as fragmented MP4 — sequential
          download, live remux, no full wait.
        </p>
      </header>

      <section className="panel" aria-label="Magnet input">
        <div className="field">
          <label htmlFor="magnet">Magnet link</label>
          <textarea
            id="magnet"
            placeholder="magnet:?xt=urn:btih:…"
            value={magnet}
            onChange={(e) => setMagnet(e.target.value)}
            spellCheck={false}
          />
        </div>

        <div className="actions">
          <button
            className="btn btn--primary"
            type="button"
            disabled={!magnet.trim() || stage === "resolving" || isPending}
            onClick={onResolve}
          >
            {stage === "resolving" || isPending ? "Fetching metadata…" : "Resolve torrent"}
          </button>
          {(stage === "ready" || stage === "playing") && (
            <button
              className="btn btn--ghost"
              type="button"
              onClick={() => {
                setStage("idle");
                setTorrent(null);
                setSelected(null);
                setStatus(null);
                setWaitingForMedia(false);
              }}
            >
              Reset
            </button>
          )}
        </div>

        {error && <p className="error">{error}</p>}

        {(stage === "resolving" || isPending) && (
          <div className="loader" role="status">
            <span className="loader__dot" aria-hidden />
            Waiting for torrent metadata…
          </div>
        )}
      </section>

      {torrent && (stage === "ready" || stage === "playing") && (
        <section className="panel" style={{ marginTop: "2rem" }} aria-label="Files">
          <div className="status-line">
            <span>
              Torrent <strong>{torrent.name}</strong>
            </span>
            {status && (
              <>
                <span>
                  Peers <strong>{status.numPeers}</strong>
                </span>
                <span>
                  ↓ <strong>{formatSpeed(status.downloadSpeed)}</strong>
                </span>
                <span>
                  Progress <strong>{(status.progress * 100).toFixed(1)}%</strong>
                </span>
              </>
            )}
          </div>

          <ul className="files">
            {torrent.files.map((file) => (
              <li key={file.index}>
                <button
                  type="button"
                  className={`file${selected?.index === file.index ? " is-active" : ""}`}
                  onClick={() => onPlay(file)}
                >
                  <span className="file__name">{file.name}</span>
                  <span className="file__meta">{formatBytes(file.length)}</span>
                </button>
              </li>
            ))}
          </ul>

          <div className="actions">
            <button
              className="btn btn--ghost"
              type="button"
              onClick={() =>
                setMode((m) => (m === "copy" ? "transcode" : "copy"))
              }
            >
              Remux: {mode === "copy" ? "copy codecs" : "transcode H.264"}
            </button>
          </div>
        </section>
      )}

      {stage === "playing" && videoSrc && selected && (
        <section className="player-shell" aria-label="Player">
          {waitingForMedia && (
            <div className="loader" role="status">
              <span className="loader__dot" aria-hidden />
              Buffering first pieces & remuxing…
            </div>
          )}
          <video
            key={videoSrc}
            ref={videoRef}
            controls
            autoPlay
            playsInline
            src={videoSrc}
            onWaiting={() => setWaitingForMedia(true)}
            onPlaying={() => setWaitingForMedia(false)}
            onCanPlay={() => setWaitingForMedia(false)}
            onError={() => {
              setWaitingForMedia(false);
              setError(
                mode === "copy"
                  ? "Playback failed with codec copy. Try switching to transcode."
                  : "Playback failed. The stream may be unavailable.",
              );
            }}
          />
          <div className="player-meta">
            <span>{selected.name}</span>
            <span>{formatBytes(selected.length)}</span>
          </div>
        </section>
      )}
    </main>
  );
}
