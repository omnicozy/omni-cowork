import { useCallback, useEffect, useRef } from "react";

const RESUME_STORAGE_KEY = "lounge:youtube-resume";

type ResumeState = {
  playlistId: string;
  index: number;
  seconds: number;
};

function readResumeState(playlistId: string): ResumeState | null {
  try {
    const raw = window.localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ResumeState>;
    if (
      parsed.playlistId === playlistId &&
      typeof parsed.index === "number" &&
      parsed.index >= 0 &&
      typeof parsed.seconds === "number" &&
      parsed.seconds >= 0
    ) {
      return {
        playlistId,
        index: Math.floor(parsed.index),
        seconds: Math.floor(parsed.seconds),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeResumeState(state: ResumeState) {
  try {
    window.localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

type YTPlayerInstance = {
  playVideo: () => void;
  pauseVideo: () => void;
  nextVideo?: () => void;
  previousVideo?: () => void;
  setVolume: (volume: number) => void;
  setLoop: (loop: boolean) => void;
  setShuffle: (shufflePlaylist: boolean) => void;
  unMute: () => void;
  loadPlaylist: (opts: {
    list: string;
    listType: "playlist";
    index?: number;
    startSeconds?: number;
  }) => void;
  cuePlaylist: (opts: {
    list: string;
    listType: "playlist";
    index?: number;
    startSeconds?: number;
  }) => void;
  getCurrentTime?: () => number;
  getPlaylistIndex?: () => number;
  getVideoData?: () => { title?: string; author?: string; video_id?: string };
  destroy: () => void;
};

type YTNamespace = {
  Player: new (
    el: HTMLElement | string,
    opts: {
      height?: string | number;
      width?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { target: YTPlayerInstance; data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("No window"));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT) resolve(window.YT);
    };
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existingScript) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

export default function LoungeYoutubePlayer({
  playlistId,
  playing,
  shuffle = true,
  volume = 45,
  onTrackChange,
  onControlsReady,
}: {
  playlistId: string;
  playing: boolean;
  shuffle?: boolean;
  volume?: number;
  onTrackChange?: (title: string | null) => void;
  onControlsReady?: (controls: { next: () => void; prev: () => void } | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playingRef = useRef(playing);
  const shuffleRef = useRef(shuffle);
  const onTrackChangeRef = useRef(onTrackChange);
  const onControlsReadyRef = useRef(onControlsReady);
  const hasActivatedRef = useRef(playing);
  const lastReportedTitleRef = useRef<string | null>(null);

  useEffect(() => {
    playingRef.current = playing;
    shuffleRef.current = shuffle;
    onTrackChangeRef.current = onTrackChange;
    onControlsReadyRef.current = onControlsReady;
    if (playing) {
      hasActivatedRef.current = true;
    }
  }, [playing, shuffle, onTrackChange, onControlsReady]);

  const syncFromTimeline = useCallback(
    (p: YTPlayerInstance) => {
      const data = p.getVideoData?.();
      const title = data?.title?.trim();
      const author = data?.author?.trim();
      if (title) {
        const formatted =
          author && !title.toLowerCase().includes(author.toLowerCase())
            ? `${title} — ${author}`
            : title;
        if (lastReportedTitleRef.current !== formatted) {
          lastReportedTitleRef.current = formatted;
          onTrackChangeRef.current?.(formatted);
        }
      }

      const seconds = p.getCurrentTime?.();
      const index = p.getPlaylistIndex?.();
      if (typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0) {
        writeResumeState({
          playlistId,
          index: typeof index === "number" && index >= 0 ? index : 0,
          seconds,
        });
      }
    },
    [playlistId],
  );

  useEffect(() => {
    if (!playing && !hasActivatedRef.current) return;
    if (playerRef.current) return;

    let cancelled = false;
    void loadYouTubeIframeApi().then((YT) => {
      if (cancelled || !hostRef.current) return;
      const saved = readResumeState(playlistId);

      const player = new YT.Player(hostRef.current, {
        height: "1",
        width: "1",
        playerVars: {
          listType: "playlist",
          list: playlistId,
          index: saved?.index ?? 0,
          autoplay: playingRef.current ? 1 : 0,
          loop: 1,
          controls: 0,
          playsinline: 1,
          rel: 0,
        },
        events: {
          onReady: (e) => {
            e.target.setLoop(true);
            e.target.setShuffle(shuffleRef.current);
            e.target.unMute();
            e.target.setVolume(volume);
            onControlsReadyRef.current?.({
              next: () => {
                e.target.nextVideo?.();
                window.setTimeout(() => syncFromTimeline(e.target), 400);
              },
              prev: () => {
                e.target.previousVideo?.();
                window.setTimeout(() => syncFromTimeline(e.target), 400);
              },
            });
            if (saved && (saved.index > 0 || saved.seconds > 2)) {
              if (playingRef.current) {
                e.target.loadPlaylist({
                  list: playlistId,
                  listType: "playlist",
                  index: saved.index,
                  startSeconds: saved.seconds,
                });
              } else {
                e.target.cuePlaylist({
                  list: playlistId,
                  listType: "playlist",
                  index: saved.index,
                  startSeconds: saved.seconds,
                });
              }
            } else if (playingRef.current) {
              e.target.playVideo();
            } else {
              e.target.pauseVideo();
            }
            syncFromTimeline(e.target);
          },
          onStateChange: (e) => {
            syncFromTimeline(e.target);
          },
        },
      });
      playerRef.current = player;
    });

    return () => {
      cancelled = true;
    };
  }, [playing, playlistId, volume, syncFromTimeline]);

  // Capture song title & playback position from the timeline every 3 seconds while playing.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (player) {
        syncFromTimeline(player);
      }
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [playing, playlistId, syncFromTimeline]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (playing) {
      player.unMute();
      player.setVolume(volume);
      player.playVideo();
      syncFromTimeline(player);
    } else {
      syncFromTimeline(player);
      player.pauseVideo();
    }
  }, [playing, volume, syncFromTimeline]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.setShuffle(shuffle);
  }, [shuffle]);

  useEffect(() => {
    const saveBeforeUnload = () => {
      if (playerRef.current) {
        syncFromTimeline(playerRef.current);
      }
    };
    window.addEventListener("beforeunload", saveBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", saveBeforeUnload);
      onControlsReadyRef.current?.(null);
      if (playerRef.current) {
        syncFromTimeline(playerRef.current);
        playerRef.current.destroy();
        playerRef.current = null;
      }
    };
  }, [playlistId, syncFromTimeline]);

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed -top-[9999px] -left-[9999px] size-px overflow-hidden opacity-0"
    >
      <div ref={hostRef} />
    </div>
  );
}
