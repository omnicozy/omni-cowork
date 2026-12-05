import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router-dom";
import LoungeYoutubePlayer from "../lounge/_components/lounge-youtube-player.tsx";
import {
  LoungeMusicContext,
  type LoungeMusicContextValue,
} from "./use-lounge-music.ts";

const LOUNGE_PLAYLIST_ID = "PLKil_dFG_87Sqm1tGYQ0gmOZOdDSYbgSw";
const KEEP_PLAYING_KEY = "lounge:keep-playing";
const SHUFFLE_KEY = "lounge:shuffle";

export function LoungeMusicProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const isLoungeRoute = pathname.endsWith("/lounge");
  const prevIsLoungeRef = useRef(isLoungeRoute);

  const [lofiOn, setLofiOn] = useState(false);
  const [keepPlaying, setKeepPlaying] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(KEEP_PLAYING_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [shuffle, setShuffle] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(SHUFFLE_KEY);
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [trackTitle, setTrackTitle] = useState<string | null>(null);
  const controlsRef = useRef<{ next: () => void; prev: () => void } | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEEP_PLAYING_KEY, String(keepPlaying));
    } catch {
      // ignore storage errors
    }
  }, [keepPlaying]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SHUFFLE_KEY, String(shuffle));
    } catch {
      // ignore storage errors
    }
  }, [shuffle]);

  // If the user navigates away from The Lounge without "Keep Playing" enabled, pause music.
  useEffect(() => {
    const wasLounge = prevIsLoungeRef.current;
    prevIsLoungeRef.current = isLoungeRoute;
    if (wasLounge && !isLoungeRoute && !keepPlaying) {
      setLofiOn(false);
    }
  }, [isLoungeRoute, keepPlaying]);

  const nextTrack = useCallback(() => {
    controlsRef.current?.next();
  }, []);

  const prevTrack = useCallback(() => {
    controlsRef.current?.prev();
  }, []);

  const value = useMemo<LoungeMusicContextValue>(
    () => ({
      lofiOn,
      setLofiOn,
      keepPlaying,
      setKeepPlaying,
      shuffle,
      setShuffle,
      nextTrack,
      prevTrack,
      trackTitle,
    }),
    [lofiOn, keepPlaying, shuffle, nextTrack, prevTrack, trackTitle],
  );

  return (
    <LoungeMusicContext.Provider value={value}>
      {children}
      <LoungeYoutubePlayer
        playlistId={LOUNGE_PLAYLIST_ID}
        playing={lofiOn}
        shuffle={shuffle}
        onTrackChange={setTrackTitle}
        onControlsReady={(c) => {
          controlsRef.current = c;
        }}
      />
    </LoungeMusicContext.Provider>
  );
}
