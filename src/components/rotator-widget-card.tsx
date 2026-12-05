/* eslint-disable react-refresh/only-export-components */
import { useState } from "react";
import {
  Bot,
  ExternalLink,
  Headset,
  MessageCircle,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner.tsx";
import {
  sanitizeWidgetCss,
  sanitizeWidgetHtml,
} from "@/lib/sanitize-widget-html.ts";
import { cn } from "@/lib/utils.ts";

export type RotatorEmbedStyle = "floating_bubble" | "inline_card";
export type RotatorPosition = "bottom_right" | "bottom_left";
export type RotatorAvatarType = "preset" | "upload";
export type RotatorAvatarPreset =
  | "concierge"
  | "whatsapp"
  | "headset"
  | "sparkles";
export type RotatorSurfaceTone = "light" | "dark" | "warm";

export type RotatorWidgetDesign = {
  embedStyle?: RotatorEmbedStyle;
  position?: RotatorPosition;
  avatarType?: RotatorAvatarType;
  avatarPreset?: RotatorAvatarPreset;
  avatarStorageId?: string;
  avatarUrl?: string | null;
  brandName?: string;
  greetingTitle?: string;
  greetingMessage?: string;
  ctaLabel?: string;
  accentColor?: string;
  surfaceTone?: RotatorSurfaceTone;
  showOnlineDot?: boolean;
  showOperatorAvatars?: boolean;
  designNotes?: string;
  useCustomCode?: boolean;
  customBubbleHtml?: string;
  customHtml?: string;
  customCss?: string;
};

export type RotatorWidgetOperator = {
  id?: string;
  name: string;
  roleLabel?: string;
  avatarUrl?: string | null;
  active?: boolean;
};

export const DEFAULT_ROTATOR_WIDGET_DESIGN: Required<
  Pick<
    RotatorWidgetDesign,
    | "embedStyle"
    | "position"
    | "avatarType"
    | "avatarPreset"
    | "brandName"
    | "greetingTitle"
    | "greetingMessage"
    | "ctaLabel"
    | "accentColor"
    | "surfaceTone"
    | "showOnlineDot"
    | "showOperatorAvatars"
  >
> = {
  embedStyle: "floating_bubble",
  position: "bottom_right",
  avatarType: "preset",
  avatarPreset: "concierge",
  brandName: "WhatsApp Desk",
  greetingTitle: "Chat with our team",
  greetingMessage:
    "Have a question or want a quick quote? Tap below to start a WhatsApp chat with our specialists.",
  ctaLabel: "Chat on WhatsApp",
  accentColor: "#16a34a",
  surfaceTone: "light",
  showOnlineDot: true,
  showOperatorAvatars: true,
};

export const ROTATOR_AVATAR_PRESETS: Array<{
  id: RotatorAvatarPreset;
  label: string;
}> = [
  { id: "concierge", label: "Concierge" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "headset", label: "Support" },
  { id: "sparkles", label: "Sparkles" },
];

export const ROTATOR_SURFACE_TONES: Array<{
  id: RotatorSurfaceTone;
  label: string;
}> = [
  { id: "light", label: "Light" },
  { id: "warm", label: "Warm" },
  { id: "dark", label: "Dark" },
];

export const ROTATOR_ACCENT_SWATCHES = [
  "#16a34a",
  "#10b981",
  "#0ea5e9",
  "#6366f1",
  "#f59e0b",
  "#ec4899",
  "#18181b",
];

export function resolveRotatorWidgetDesign(
  design?: RotatorWidgetDesign | null,
  fallbackName?: string,
) {
  const accentColor =
    design?.accentColor && /^#[0-9a-fA-F]{6}$/.test(design.accentColor.trim())
      ? design.accentColor.trim()
      : DEFAULT_ROTATOR_WIDGET_DESIGN.accentColor;

  return {
    embedStyle:
      design?.embedStyle ?? DEFAULT_ROTATOR_WIDGET_DESIGN.embedStyle,
    position: design?.position ?? DEFAULT_ROTATOR_WIDGET_DESIGN.position,
    avatarType:
      design?.avatarType ??
      (design?.avatarUrl ? "upload" : DEFAULT_ROTATOR_WIDGET_DESIGN.avatarType),
    avatarPreset:
      design?.avatarPreset ?? DEFAULT_ROTATOR_WIDGET_DESIGN.avatarPreset,
    avatarUrl: design?.avatarUrl ?? null,
    brandName:
      design?.brandName?.trim() ||
      fallbackName?.trim() ||
      DEFAULT_ROTATOR_WIDGET_DESIGN.brandName,
    greetingTitle:
      design?.greetingTitle?.trim() ||
      DEFAULT_ROTATOR_WIDGET_DESIGN.greetingTitle,
    greetingMessage:
      design?.greetingMessage?.trim() ||
      DEFAULT_ROTATOR_WIDGET_DESIGN.greetingMessage,
    ctaLabel:
      design?.ctaLabel?.trim() || DEFAULT_ROTATOR_WIDGET_DESIGN.ctaLabel,
    accentColor,
    surfaceTone:
      design?.surfaceTone ?? DEFAULT_ROTATOR_WIDGET_DESIGN.surfaceTone,
    showOnlineDot:
      design?.showOnlineDot ?? DEFAULT_ROTATOR_WIDGET_DESIGN.showOnlineDot,
    showOperatorAvatars:
      design?.showOperatorAvatars ??
      DEFAULT_ROTATOR_WIDGET_DESIGN.showOperatorAvatars,
  };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function RotatorPresetIcon({
  preset,
  className,
}: {
  preset: RotatorAvatarPreset;
  className?: string;
}) {
  switch (preset) {
    case "whatsapp":
      return <MessageCircle className={className} />;
    case "headset":
      return <Headset className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "concierge":
    default:
      return <Bot className={className} />;
  }
}

const SURFACE_CLASSES: Record<
  RotatorSurfaceTone,
  {
    card: string;
    muted: string;
    divider: string;
    avatarRing: string;
    avatarFallback: string;
    closeBtn: string;
    fallbackBox: string;
  }
> = {
  light: {
    card: "bg-white text-slate-900 border-slate-200/90",
    muted: "text-slate-500",
    divider: "border-slate-100",
    avatarRing: "ring-white",
    avatarFallback: "bg-slate-100 text-slate-700",
    closeBtn: "text-slate-400 hover:bg-slate-100 hover:text-slate-700",
    fallbackBox: "bg-slate-50 border-slate-200 text-slate-700",
  },
  warm: {
    card: "bg-[#FAF6F0] text-stone-900 border-stone-200/90",
    muted: "text-stone-600",
    divider: "border-stone-200/70",
    avatarRing: "ring-[#FAF6F0]",
    avatarFallback: "bg-stone-200/80 text-stone-800",
    closeBtn: "text-stone-500 hover:bg-stone-200/60 hover:text-stone-800",
    fallbackBox: "bg-stone-100/80 border-stone-200 text-stone-700",
  },
  dark: {
    card: "bg-slate-950 text-slate-50 border-slate-800",
    muted: "text-slate-400",
    divider: "border-slate-800/80",
    avatarRing: "ring-slate-950",
    avatarFallback: "bg-slate-800 text-slate-200",
    closeBtn: "text-slate-400 hover:bg-slate-800 hover:text-slate-100",
    fallbackBox: "bg-slate-900 border-slate-800 text-slate-200",
  },
};

export interface RotatorWidgetCardProps {
  design?: RotatorWidgetDesign | null;
  fallbackName?: string;
  operators?: RotatorWidgetOperator[];
  mode: "floating" | "inline";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCtaClick?: () => void;
  isSubmitting?: boolean;
  fallbackWaUrl?: string | null;
  assignedOperatorName?: string | null;
  errorMsg?: string | null;
  previewMode?: boolean;
  className?: string;
}

export function RotatorWidgetCard({
  design,
  fallbackName,
  operators = [],
  mode,
  open = true,
  onOpenChange,
  onCtaClick,
  isSubmitting = false,
  fallbackWaUrl,
  assignedOperatorName,
  errorMsg,
  previewMode = false,
  className,
}: RotatorWidgetCardProps) {
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const resolved = resolveRotatorWidgetDesign(design, fallbackName);
  const tone = SURFACE_CLASSES[resolved.surfaceTone];

  const showCustomImage =
    resolved.avatarType === "upload" && Boolean(resolved.avatarUrl);

  const activeOperators = operators.filter((op) => op.active !== false);
  const visibleOperators = activeOperators.slice(0, 5);
  const extraOperatorCount = Math.max(
    0,
    activeOperators.length - visibleOperators.length,
  );

  const handleCtaPress = () => {
    if (previewMode) {
      setPreviewNotice(
        "Preview mode — live visitors will open WhatsApp directly.",
      );
      toast.info("Preview mode: live visitors will be routed to WhatsApp.");
      return;
    }
    onCtaClick?.();
  };

  const hasCustomDesign =
    Boolean(design?.useCustomCode) &&
    Boolean(design?.customBubbleHtml?.trim() || design?.customHtml?.trim());

  if (hasCustomDesign) {
    const safeCss = sanitizeWidgetCss(design?.customCss);
    const isBubble = mode === "floating" && !open;
    const rawHtml = isBubble
      ? design?.customBubbleHtml || design?.customHtml || ""
      : design?.customHtml || design?.customBubbleHtml || "";
    const safeHtml = sanitizeWidgetHtml(rawHtml);

    const handleCustomClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      const actionEl = target?.closest<HTMLElement>("[data-wa-action]");
      const action = actionEl?.getAttribute("data-wa-action")?.toLowerCase();
      if (action === "close") {
        e.preventDefault();
        onOpenChange?.(false);
        return;
      }
      if (action === "open" || action === "toggle") {
        e.preventDefault();
        onOpenChange?.(!open);
        return;
      }
      if (action === "chat") {
        e.preventDefault();
        handleCtaPress();
        return;
      }
      if (isBubble) {
        onOpenChange?.(true);
        return;
      }
      if (target?.closest("button, a")) {
        e.preventDefault();
        handleCtaPress();
      }
    };

    return (
      <div
        className={cn(
          "relative",
          !isBubble && "w-full max-w-[360px]",
          className,
        )}
        onClick={handleCustomClick}
      >
        {safeCss && <style>{safeCss}</style>}
        <div dangerouslySetInnerHTML={{ __html: safeHtml }} />
        {!isBubble && errorMsg && (
          <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </div>
        )}
        {!isBubble && previewNotice && (
          <p className="mt-2 text-center text-[11px] text-emerald-500">
            {previewNotice}
          </p>
        )}
      </div>
    );
  }

  if (mode === "floating" && !open) {
    return (
      <button
        type="button"
        onClick={() => {
          setPreviewNotice(null);
          onOpenChange?.(true);
        }}
        aria-label={`Open ${resolved.brandName} chat`}
        className={cn(
          "group relative flex size-14 shrink-0 cursor-pointer items-center justify-center rounded-full ring-2 ring-white shadow-lg transition-all duration-200 hover:scale-105 hover:shadow-xl active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
          className,
        )}
        style={{
          backgroundColor: showCustomImage ? "#ffffff" : resolved.accentColor,
        }}
      >
        {showCustomImage && resolved.avatarUrl ? (
          <img
            src={resolved.avatarUrl}
            alt={resolved.brandName}
            className="size-full rounded-full object-cover"
          />
        ) : (
          <RotatorPresetIcon
            preset={resolved.avatarPreset}
            className="size-6 text-white transition-transform duration-200 group-hover:scale-105"
          />
        )}
        {resolved.showOnlineDot && (
          <span
            aria-hidden="true"
            className="absolute right-0 bottom-0 size-3.5 rounded-full bg-emerald-500 ring-2 ring-white"
          />
        )}
      </button>
    );
  }

  const firstOperatorWithRole = activeOperators.find(
    (op) => op.roleLabel?.trim() || op.name.trim(),
  );
  const operatorSummary =
    activeOperators.length === 1
      ? [
          firstOperatorWithRole?.name.trim(),
          firstOperatorWithRole?.roleLabel?.trim(),
        ]
          .filter(Boolean)
          .join(" • ")
      : firstOperatorWithRole?.roleLabel?.trim()
        ? `${firstOperatorWithRole.roleLabel.trim()} + ${activeOperators.length - 1} more`
        : `${activeOperators.length} specialists online`;

  return (
    <div
      className={cn(
        "w-full overflow-hidden rounded-2xl border transition-colors",
        mode === "floating" ? "max-w-[340px] shadow-2xl" : "max-w-[400px] shadow-md",
        tone.card,
        className,
      )}
    >
      {/* Header */}
      <div
        className={cn(
          "flex items-center justify-between gap-3 border-b px-4 py-3.5",
          tone.divider,
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="relative flex size-11 shrink-0 items-center justify-center rounded-full shadow-xs"
            style={{
              backgroundColor: showCustomImage
                ? "transparent"
                : resolved.accentColor,
            }}
          >
            {showCustomImage && resolved.avatarUrl ? (
              <img
                src={resolved.avatarUrl}
                alt={resolved.brandName}
                className="size-full rounded-full object-cover"
              />
            ) : (
              <RotatorPresetIcon
                preset={resolved.avatarPreset}
                className="size-5 text-white"
              />
            )}
            {resolved.showOnlineDot && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute right-0 bottom-0 size-3 rounded-full bg-emerald-500 ring-2",
                  tone.avatarRing,
                )}
              />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight">
              {resolved.brandName}
            </p>
            <p className={cn("mt-0.5 truncate text-xs", tone.muted)}>
              {resolved.showOnlineDot
                ? "Online now • Replies fast"
                : "WhatsApp Concierge"}
            </p>
          </div>
        </div>

        {mode === "floating" && onOpenChange && (
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close chat widget"
            className={cn(
              "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors",
              tone.closeBtn,
            )}
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="space-y-4 p-4">
        <div className="space-y-1.5">
          <h3 className="text-base font-semibold leading-snug">
            {resolved.greetingTitle}
          </h3>
          <p className={cn("text-sm leading-relaxed", tone.muted)}>
            {resolved.greetingMessage}
          </p>
        </div>

        {resolved.showOperatorAvatars && visibleOperators.length > 0 && (
          <div className="flex items-center gap-2.5">
            <div className="flex -space-x-2">
              {visibleOperators.map((op, idx) => {
                const label = op.roleLabel?.trim()
                  ? `${op.name} (${op.roleLabel.trim()})`
                  : op.name;
                return (
                  <div
                    key={op.id ?? `${op.name}-${idx}`}
                    title={label}
                    aria-label={label}
                    className={cn(
                      "relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-[11px] font-semibold ring-2",
                      tone.avatarRing,
                      tone.avatarFallback,
                    )}
                  >
                    {op.avatarUrl ? (
                      <img
                        src={op.avatarUrl}
                        alt={op.name}
                        className="size-full object-cover"
                      />
                    ) : (
                      <span>{getInitials(op.name)}</span>
                    )}
                  </div>
                );
              })}
              {extraOperatorCount > 0 && (
                <div
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ring-2",
                    tone.avatarRing,
                    tone.avatarFallback,
                  )}
                >
                  +{extraOperatorCount}
                </div>
              )}
            </div>
            <p className={cn("min-w-0 truncate text-xs font-medium", tone.muted)}>
              {operatorSummary}
            </p>
          </div>
        )}

        <button
          type="button"
          disabled={isSubmitting}
          onClick={handleCtaPress}
          className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-95 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
          style={{ backgroundColor: resolved.accentColor }}
        >
          {isSubmitting ? (
            <Spinner className="size-4 text-white" />
          ) : (
            <MessageCircle className="size-4 shrink-0" />
          )}
          <span className="truncate">{resolved.ctaLabel}</span>
        </button>

        {errorMsg && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
            {errorMsg}
          </p>
        )}

        {fallbackWaUrl && (
          <div
            className={cn(
              "flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-xs",
              tone.fallbackBox,
            )}
          >
            <p className={tone.muted}>
              {assignedOperatorName
                ? `Connected to ${assignedOperatorName}.`
                : "Your WhatsApp chat is ready."}
            </p>
            <a
              href={fallbackWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-2"
              style={{ color: resolved.accentColor }}
            >
              <ExternalLink className="size-3.5 shrink-0" />
              <span>Open WhatsApp directly</span>
            </a>
          </div>
        )}

        {previewMode && previewNotice && (
          <p className={cn("text-center text-[11px]", tone.muted)}>
            {previewNotice}
          </p>
        )}
      </div>
    </div>
  );
}
