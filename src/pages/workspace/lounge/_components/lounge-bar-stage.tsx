import { useEffect, useRef } from "react";
import {
  Coffee,
  Dices,
  Music2,
  Pin,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";

export type LoungeMenuItem = {
  id: string;
  emoji: string;
  name: string;
  tag: string;
  bartenderLine: string;
  chatText: string;
};

const LOUNGE_MENU_JAKSEL: LoungeMenuItem[] = [
  {
    id: "espresso",
    emoji: "☕",
    name: "Cyber Espresso",
    tag: "Bold",
    bartenderLine: "Satu double-shot Cyber Espresso meluncur! Biar tetap on point nih.",
    chatText: "☕ Baru pesen Cyber Espresso nih — ada yang butuh caffeine boost juga gak?",
  },
  {
    id: "matcha",
    emoji: "🍵",
    name: "Neon Matcha",
    tag: "Zen",
    bartenderLine: "Freshly whisked buat lo — enjoy your Neon Matcha, super calming!",
    chatText: "🍵 Lagi nge-chill sambil minum Neon Matcha. Gimana vibe kalian hari ini?",
  },
  {
    id: "boba",
    emoji: "🧋",
    name: "Midnight Boba",
    tag: "Sweet",
    bartenderLine: "Extra pearls, zero stress. Ini Midnight Boba spesial buat lo!",
    chatText: "🧋 Self-reward dulu pake Midnight Boba. Lagi rame bahas apa nih di sini?",
  },
  {
    id: "yuzu",
    emoji: "🍹",
    name: "Yuzu Sparkler",
    tag: "Citrus",
    bartenderLine: "Yuzu Sparkler dingin on the house — cheers, biar makin fresh!",
    chatText: "🍹 Lagi nyantai minum Yuzu Sparkler di bar. Ada yang mau ngobrol santai?",
  },
  {
    id: "croissant",
    emoji: "🥐",
    name: "Warm Croissant",
    tag: "Snack",
    bartenderLine: "Baru keluar dari oven nih — hati-hati flaky banget!",
    chatText: "🥐 Baru ambil Warm Croissant! Literally snack break terbaik hari ini sih.",
  },
];

const LOUNGE_MENU_EN: LoungeMenuItem[] = [
  {
    id: "espresso",
    emoji: "☕",
    name: "Cyber Espresso",
    tag: "Bold",
    bartenderLine: "One double-shot Cyber Espresso coming right up — stay sharp!",
    chatText: "☕ Just ordered a Cyber Espresso — who else lowkey needs a caffeine boost?",
  },
  {
    id: "matcha",
    emoji: "🍵",
    name: "Neon Matcha",
    tag: "Zen",
    bartenderLine: "Whisked fresh for you — enjoy the Neon Matcha, immaculate vibes.",
    chatText: "🍵 Sipping a Neon Matcha at the bar. How's everyone's energy today?",
  },
  {
    id: "boba",
    emoji: "🧋",
    name: "Midnight Boba",
    tag: "Sweet",
    bartenderLine: "Extra pearls, zero stress. Here's your Midnight Boba!",
    chatText: "🧋 Treating myself to a Midnight Boba. What's the tea in here?",
  },
  {
    id: "yuzu",
    emoji: "🍹",
    name: "Yuzu Sparkler",
    tag: "Citrus",
    bartenderLine: "Chilled Yuzu Sparkler on the house — cheers!",
    chatText: "🍹 Chilling with a Yuzu Sparkler. Anyone up for a quick vibe check?",
  },
  {
    id: "croissant",
    emoji: "🥐",
    name: "Warm Croissant",
    tag: "Snack",
    bartenderLine: "Fresh out of the oven — careful, it's super flaky!",
    chatText: "🥐 Grabbed a Warm Croissant! Ngl, best snack break of the day.",
  },
];

export default function LoungeBarStage({
  activeDrinkId,
  disabled,
  lofiOn,
  keepPlaying = false,
  shuffle = true,
  trackTitle = null,
  isJaksel = true,
  onToggleLofi,
  onToggleKeepPlaying,
  onToggleShuffle,
  onPrevTrack,
  onNextTrack,
  onOrderDrink,
  onIcebreaker,
  onSparkBanter,
}: {
  activeDrinkId: string;
  disabled: boolean;
  lofiOn: boolean;
  keepPlaying?: boolean;
  shuffle?: boolean;
  trackTitle?: string | null;
  isJaksel?: boolean;
  onToggleLofi: () => void;
  onToggleKeepPlaying?: () => void;
  onToggleShuffle?: () => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  onOrderDrink: (item: LoungeMenuItem) => void;
  onIcebreaker: () => void;
  onSparkBanter: () => void;
}) {
  const menuItems = isJaksel ? LOUNGE_MENU_JAKSEL : LOUNGE_MENU_EN;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tickerText = trackTitle || "Lo-fi Vibes · Streaming YouTube playlist...";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let viewW = 1;
    let viewH = 1;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      viewW = Math.max(1, rect.width);
      viewH = Math.max(1, rect.height);
      canvas.width = Math.floor(viewW * dpr);
      canvas.height = Math.floor(viewH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const colors = [
      [255, 250, 240], // warm ivory
      [244, 114, 182], // soft neon pink
      [34, 211, 238],  // soft cyan
      [251, 191, 36],  // warm amber
    ] as const;

    const makeParticle = (randomLife: boolean) => ({
      x: Math.random() * viewW,
      y: Math.random() * viewH,
      r: 1.6 + Math.random() * 3.4,
      vx: (-0.018 + Math.random() * 0.036), // ultra-slow horizontal drift (px/frame @60fps)
      vy: -(0.025 + Math.random() * 0.055), // ultra-slow upward float
      maxAlpha: 0.14 + Math.random() * 0.24,
      color: colors[Math.floor(Math.random() * colors.length)]!,
      phase: Math.random() * Math.PI * 2,
      swayAmp: 0.03 + Math.random() * 0.06,
      swaySpeed: 0.004 + Math.random() * 0.006,
      life: randomLife ? Math.random() : 0,
      lifeSpeed: 0.00045 + Math.random() * 0.00065, // ~25-40s smooth fade-in/out cycle
    });

    const particles = Array.from({ length: 42 }, () => makeParticle(true));
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(32, Math.max(4, now - lastTime)) / 16.67;
      lastTime = now;
      ctx.clearRect(0, 0, viewW, viewH);

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]!;
        p.life += p.lifeSpeed * dt;
        if (p.life >= 1) {
          particles[i] = makeParticle(false);
          continue;
        }
        p.phase += p.swaySpeed * dt;
        p.x += (p.vx + Math.sin(p.phase) * p.swayAmp) * dt;
        p.y += p.vy * dt;

        if (p.y < -12) p.y = viewH + 12;
        if (p.x < -12) p.x = viewW + 12;
        if (p.x > viewW + 12) p.x = -12;

        // Smooth sine envelope: fades gently in from 0 -> maxAlpha -> 0
        const fade = Math.sin(p.life * Math.PI);
        const shimmer = 0.85 + 0.15 * Math.sin(p.phase * 1.4);
        const alpha = p.maxAlpha * fade * shimmer;
        if (alpha <= 0.003) continue;

        const [r, g, b] = p.color;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 2.2);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.45).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 2.2, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="relative flex h-full min-h-[420px] flex-1 flex-col justify-between overflow-hidden bg-zinc-950 text-white select-none">
      {/* Wide-Angle Lounge Background Artwork */}
      <img
        src="/lounge-bar.jpg?v=2"
        alt="Wide-angle AI Neon Lounge with seated visitors and bartender"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-92 transition-transform duration-1000 ease-out"
      />

      {/* Ambient Neon Gradient & Vignette Overlays */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(9,9,11,0.72) 0%, rgba(9,9,11,0.12) 38%, rgba(9,9,11,0.22) 65%, rgba(9,9,11,0.92) 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-45 mix-blend-screen animate-pulse"
        style={{
          background:
            "radial-gradient(circle at 25% 25%, rgba(236,72,153,0.28), transparent 45%), radial-gradient(circle at 75% 30%, rgba(34,211,238,0.25), transparent 45%)",
        }}
      />

      {/* Ambient Dust & Snow Particle Layer */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 z-[5] h-full w-full"
      />

      {/* Top Overlay: Bar Status & Action Pills */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-2 p-4">
        <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/55 px-3 py-1.5 backdrop-blur-md">
          <span className="size-2 animate-pulse rounded-full bg-emerald-400" />
          <Coffee className="size-3.5 text-amber-400" />
          <span className="text-xs font-semibold tracking-wide">AI Neon Lounge</span>
          <Badge className="border-pink-500/40 bg-pink-500/20 text-[10px] text-pink-200 hover:bg-pink-500/20">
            Open 24/7
          </Badge>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onToggleLofi}
              title={
                lofiOn
                  ? "Lo-fi music & ambient chit-chat ON — click to pause"
                  : "Lo-fi music & ambient chit-chat OFF — click to play"
              }
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-all",
                lofiOn
                  ? "border-cyan-400/40 bg-cyan-500/20 text-cyan-100"
                  : "border-white/15 bg-black/50 text-zinc-300 hover:bg-black/70",
              )}
            >
              <Music2 className={cn("size-3.5", lofiOn && "animate-bounce")} />
              {lofiOn ? "Lo-fi Vibes: ON" : "Lo-fi Vibes: OFF"}
            </button>

            <Button
              size="sm"
              disabled={disabled}
              onClick={onIcebreaker}
              className="h-8 cursor-pointer gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/25 text-xs text-amber-100 backdrop-blur-md hover:bg-amber-500/40"
            >
              <Dices className="size-3.5 text-amber-300" /> Icebreaker
            </Button>

            <Button
              size="sm"
              disabled={disabled}
              onClick={onSparkBanter}
              className="h-8 cursor-pointer gap-1.5 rounded-full border border-pink-400/40 bg-pink-500/25 text-xs text-pink-100 backdrop-blur-md hover:bg-pink-500/40"
            >
              <Sparkles className="size-3.5 text-pink-300" /> Spark Banter
            </Button>
          </div>

          {lofiOn && (
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {onToggleKeepPlaying && (
                <button
                  type="button"
                  onClick={onToggleKeepPlaying}
                  title={
                    keepPlaying
                      ? "Music keeps playing if you leave The Lounge — click to turn off"
                      : "Keep music playing across the app even if you close The Lounge"
                  }
                  aria-pressed={keepPlaying}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-medium backdrop-blur-md transition-all",
                    keepPlaying
                      ? "border-cyan-400/50 bg-cyan-500/25 text-cyan-100"
                      : "border-white/15 bg-black/55 text-zinc-300 hover:border-white/30 hover:text-white",
                  )}
                >
                  <Pin className={cn("size-2.5", keepPlaying && "text-cyan-300")} />
                  <span>{keepPlaying ? "Pinned" : "Keep playing"}</span>
                </button>
              )}
              <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/55 px-1.5 py-0.5 backdrop-blur-md">
                {onPrevTrack && (
                  <button
                    type="button"
                    onClick={onPrevTrack}
                    aria-label="Previous track"
                    title="Previous track"
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 hover:text-white"
                  >
                    <SkipBack className="size-3" />
                  </button>
                )}
                {onNextTrack && (
                  <button
                    type="button"
                    onClick={onNextTrack}
                    aria-label="Next track"
                    title="Next track"
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 hover:text-white"
                  >
                    <SkipForward className="size-3" />
                  </button>
                )}
                {onToggleShuffle && (
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label={shuffle ? "Shuffle ON" : "Shuffle OFF"}
                    aria-pressed={shuffle}
                    title={shuffle ? "Shuffle ON — click to play in order" : "Shuffle OFF — click to shuffle"}
                    className={cn(
                      "inline-flex size-6 cursor-pointer items-center justify-center rounded-full transition",
                      shuffle
                        ? "bg-cyan-500/25 text-cyan-300 hover:bg-cyan-500/35"
                        : "text-zinc-400 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <Shuffle className="size-3" />
                  </button>
                )}
              </div>
              <div className="flex max-w-[240px] items-center gap-2 overflow-hidden rounded-full border border-cyan-400/25 bg-black/60 px-3 py-1 backdrop-blur-md sm:max-w-[320px]">
                <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-cyan-400" />
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="animate-lounge-marquee text-[11px] font-medium whitespace-nowrap text-cyan-100/90">
                    <span className="pr-8">♪ {tickerText}</span>
                    <span className="pr-8" aria-hidden>
                      ♪ {tickerText}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Overlay: Bartender Drink & Snack Menu */}
      <div className="relative z-10 p-4">
        <div className="rounded-2xl border border-white/15 bg-black/65 p-3 backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              Bar Menu · Click to Order &amp; Share
            </span>
            <span className="text-[11px] text-zinc-400">Free for all agents &amp; humans</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {menuItems.map((item) => {
              const active = activeDrinkId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onOrderDrink(item)}
                  className={cn(
                    "group flex cursor-pointer flex-col items-start rounded-xl border p-2.5 text-left transition-all hover:-translate-y-0.5",
                    active
                      ? "border-amber-400/60 bg-amber-500/20 shadow-[0_0_15px_rgba(245,158,11,0.2)]"
                      : "border-white/10 bg-white/5 hover:border-white/25 hover:bg-white/10",
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-lg">{item.emoji}</span>
                    <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-medium text-zinc-300">
                      {item.tag}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-xs font-semibold text-zinc-100">
                    {item.name}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
