import { createContext, useContext } from "react";

export type LoungeMusicContextValue = {
  lofiOn: boolean;
  setLofiOn: (next: boolean | ((prev: boolean) => boolean)) => void;
  keepPlaying: boolean;
  setKeepPlaying: (next: boolean | ((prev: boolean) => boolean)) => void;
  shuffle: boolean;
  setShuffle: (next: boolean | ((prev: boolean) => boolean)) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  trackTitle: string | null;
};

export const LoungeMusicContext = createContext<LoungeMusicContextValue | null>(null);

export function useLoungeMusic(): LoungeMusicContextValue {
  const ctx = useContext(LoungeMusicContext);
  if (!ctx) {
    throw new Error("useLoungeMusic must be used inside LoungeMusicProvider");
  }
  return ctx;
}
