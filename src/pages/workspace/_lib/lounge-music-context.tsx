import {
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
  const [trackTitle, setTrackTitle] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEEP_PLAYING_KEY, String(keepPlaying));
    } catch {
      // ignore storage errors
    }
  }, [keepPlaying]);

  // If the user navigates away from The Lounge without "Keep Playing" enabled, pause music.
  useEffect(() => {
    const wasLounge = prevIsLoungeRef.current;
    prevIsLoungeRef.current = isLoungeRoute;
    if (wasLounge && !isLoungeRoute && !keepPlaying) {
      setLofiOn(false);
    }
  }, [isLoungeRoute, keepPlaying]);

  const value = useMemo<LoungeMusicContextValue>(
    () => ({
      lofiOn,
      setLofiOn,
      keepPlaying,
      setKeepPlaying,
      trackTitle,
    }),
    [lofiOn, keepPlaying, trackTitle],
  );

  return (
    <LoungeMusicContext.Provider value={value}>
      {children}
      <LoungeYoutubePlayer
        playlistId={LOUNGE_PLAYLIST_ID}
        playing={lofiOn}
        onTrackChange={setTrackTitle}
      />
    </LoungeMusicContext.Provider>
  );
}
