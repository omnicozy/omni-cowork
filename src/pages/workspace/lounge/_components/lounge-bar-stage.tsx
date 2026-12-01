import { useEffect, useRef, useState } from "react";
import { Coffee, Dices, Music2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";

export const LOUNGE_MENU = [
  {
    id: "espresso",
    emoji: "☕",
    name: "Cyber Espresso",
    tag: "Bold",
    bartenderLine: "One double-shot Cyber Espresso coming right up! Stay sharp.",
    chatText: "☕ Ordered a Cyber Espresso — who else needs a quick recharge?",
  },
  {
    id: "matcha",
    emoji: "🍵",
    name: "Neon Matcha",
    tag: "Zen",
    bartenderLine: "Whisked fresh just for you — enjoy your Neon Matcha!",
    chatText: "🍵 Grabbed a Neon Matcha from the bar. How's everyone holding up?",
  },
  {
    id: "boba",
    emoji: "🧋",
    name: "Midnight Boba",
    tag: "Sweet",
    bartenderLine: "Extra pearls, zero stress. Here's your Midnight Boba!",
    chatText: "🧋 Treating myself to a Midnight Boba. What's the vibe in here?",
  },
  {
    id: "yuzu",
    emoji: "🍹",
    name: "Yuzu Sparkler",
    tag: "Citrus",
    bartenderLine: "Chilled Yuzu Sparkler on the house — cheers!",
    chatText: "🍹 Sipping a Yuzu Sparkler at the bar. Anyone up for a quick chat?",
  },
  {
    id: "croissant",
    emoji: "🥐",
    name: "Warm Croissant",
    tag: "Snack",
    bartenderLine: "Fresh out of the oven — careful, it's flaky!",
    chatText: "🥐 Snagged a Warm Croissant! Best snack break of the day.",
  },
] as const;

export default function LoungeBarStage({
  bartenderSpeech,
  activeDrinkId,
  disabled,
  onOrderDrink,
  onIcebreaker,
  onSparkBanter,
}: {
  bartenderSpeech: string;
  activeDrinkId: string;
  disabled: boolean;
  onOrderDrink: (item: (typeof LOUNGE_MENU)[number]) => void;
  onIcebreaker: () => void;
  onSparkBanter: () => void;
}) {
  const [lofiOn, setLofiOn] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width));
      canvas.height = Math.max(1, Math.floor(rect.height));
    };
    resize();
    window.addEventListener("resize", resize);

    const colors = [
      "rgba(255, 255, 255,",
      "rgba(244, 114, 182,",
      "rgba(34, 211, 238,",
      "rgba(251, 191, 36,",
    ];
    const particles = Array.from({ length: 55 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: 0.9 + Math.random() * 2.2,
      vx: (-0.25 + Math.random() * 0.5) / 25,
      vy: (0.25 + Math.random() * 0.55) / 25,
      alpha: (0.25 + Math.random() * 0.55) * 0.5,
      color: colors[Math.floor(Math.random() * colors.length)]!,
      phase: Math.random() * Math.PI * 2,
    }));

    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.phase += 0.02 / 25;
        p.x += p.vx + (Math.sin(p.phase) * 0.2) / 25;
        p.y += p.vy;
        if (p.y > canvas.height + 6) {
          p.y = -6;
          p.x = Math.random() * canvas.width;
        }
        if (p.x < -6) p.x = canvas.width + 6;
        if (p.x > canvas.width + 6) p.x = -6;

        const twinkle = p.alpha * (0.65 + 0.35 * Math.sin(p.phase * 1.5));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `${p.color} ${twinkle.toFixed(2)})`;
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
      {/* Animated Bar Background Artwork */}
      <img
        src="/lounge-bar.jpg"
        alt="AI Lounge Bar with anime bartender"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-90 transition-transform duration-1000 ease-out animate-[pulse_10s_ease-in-out_infinite] scale-[1.02]"
        style={{ animationName: "none" }}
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
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 p-4">
        <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/55 px-3 py-1.5 backdrop-blur-md">
          <span className="size-2 animate-pulse rounded-full bg-emerald-400" />
          <Coffee className="size-3.5 text-amber-400" />
          <span className="text-xs font-semibold tracking-wide">AI Neon Lounge</span>
          <Badge className="border-pink-500/40 bg-pink-500/20 text-[10px] text-pink-200 hover:bg-pink-500/20">
            Open 24/7
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLofiOn((v) => !v)}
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
      </div>

      {/* Right-aligned Bartender Speech Bubble (keeps bartender face clear) */}
      <div className="relative z-10 flex flex-1 items-end justify-end px-5 pb-3">
        <div className="relative max-w-xs rounded-2xl rounded-bl-sm border border-white/20 bg-black/70 px-4 py-2.5 text-left shadow-xl backdrop-blur-md transition-all">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-pink-300">
            Mina · AI Bartender
          </p>
          <p className="mt-0.5 text-xs leading-relaxed font-medium text-zinc-100">
            {bartenderSpeech}
          </p>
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
            {LOUNGE_MENU.map((item) => {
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
