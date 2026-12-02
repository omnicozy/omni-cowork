import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router-dom";
import LoungeYoutubePlayer from "../lounge/_components/lounge-youtube-player.tsx";

const LOUNGE_PLAYLIST_ID = "PLKil_dFG_87Sqm1tGYQ0gmOZOdDSYbgSw";
const KEEP_PLAYING_KEY = "lounge:keep-playing";

type LoungeMusicContextValue = {
  lofiOn: boolean;
  setLofiOn: (next: boolean | ((prev: boolean) => boolean)) => void;
  keepPlaying: boolean;
  setKeepPlaying: (next: boolean | ((prev: boolean) => boolean)) => void;
  trackTitle: string | null;
};

const LoungeMusicContext = createContext<LoungeMusicContextValue | null>(null);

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

export function useLoungeMusic(): LoungeMusicContextValue {
  const ctx = useContext(LoungeMusicContext);
  if (!ctx) {
    throw new Error("useLoungeMusic must be used inside LoungeMusicProvider");
  }
  return ctx;
}
