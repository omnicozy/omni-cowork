/**
 * Unified glass-pill badge styles modeled after the Lounge status pills:
 * 1px colored translucent border + soft tinted fill + crisp high-contrast text/icon.
 */

export const AGENT_BADGE_COLORS: Record<string, string> = {
  vermilion:
    "border-orange-500/45 bg-orange-500/20 text-orange-800 dark:border-orange-400/45 dark:bg-orange-500/20 dark:text-orange-100",
  teal:
    "border-teal-500/45 bg-teal-500/20 text-teal-800 dark:border-teal-400/45 dark:bg-teal-500/20 dark:text-teal-100",
  indigo:
    "border-indigo-500/45 bg-indigo-500/20 text-indigo-800 dark:border-indigo-400/45 dark:bg-indigo-500/20 dark:text-indigo-100",
  amber:
    "border-amber-500/45 bg-amber-500/20 text-amber-900 dark:border-amber-400/45 dark:bg-amber-500/25 dark:text-amber-100",
  rose:
    "border-rose-500/45 bg-rose-500/20 text-rose-800 dark:border-rose-400/45 dark:bg-rose-500/25 dark:text-rose-100",
  olive:
    "border-lime-600/45 bg-lime-500/20 text-lime-900 dark:border-lime-400/45 dark:bg-lime-500/20 dark:text-lime-100",
};

export const CHIEF_OF_STAFF_BADGE_CLASSES =
  "border-blue-500/45 bg-blue-500/20 text-blue-800 dark:border-blue-400/50 dark:bg-blue-500/25 dark:text-blue-100";

const HUMAN_BADGE_PALETTE = [
  "border-emerald-500/45 bg-emerald-500/20 text-emerald-800 dark:border-emerald-400/45 dark:bg-emerald-500/20 dark:text-emerald-100",
  "border-cyan-500/45 bg-cyan-500/20 text-cyan-800 dark:border-cyan-400/45 dark:bg-cyan-500/20 dark:text-cyan-100",
  "border-pink-500/45 bg-pink-500/20 text-pink-800 dark:border-pink-400/45 dark:bg-pink-500/25 dark:text-pink-100",
  "border-violet-500/45 bg-violet-500/20 text-violet-800 dark:border-violet-400/45 dark:bg-violet-500/20 dark:text-violet-100",
  "border-sky-500/45 bg-sky-500/20 text-sky-800 dark:border-sky-400/45 dark:bg-sky-500/20 dark:text-sky-100",
  "border-orange-500/45 bg-orange-500/20 text-orange-800 dark:border-orange-400/45 dark:bg-orange-500/20 dark:text-orange-100",
] as const;

const AGENT_NAME_TEXT_COLORS: Record<string, string> = {
  vermilion: "text-orange-400",
  teal: "text-teal-400",
  indigo: "text-indigo-400",
  amber: "text-amber-400",
  rose: "text-rose-400",
  olive: "text-lime-400",
};

const CHIEF_OF_STAFF_NAME_TEXT_CLASS = "text-blue-400";

const HUMAN_NAME_TEXT_PALETTE = [
  "text-emerald-400",
  "text-cyan-400",
  "text-pink-400",
  "text-violet-400",
  "text-sky-400",
  "text-orange-400",
] as const;

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getAgentBadgeClasses(color?: string, isChiefOfStaff = false): string {
  if (isChiefOfStaff) return CHIEF_OF_STAFF_BADGE_CLASSES;
  return (color && AGENT_BADGE_COLORS[color]) || AGENT_BADGE_COLORS.vermilion;
}

export function getHumanBadgeClasses(seed: string): string {
  const normalized = seed.trim().toLowerCase() || "human";
  const idx = hashString(normalized) % HUMAN_BADGE_PALETTE.length;
  return HUMAN_BADGE_PALETTE[idx]!;
}

export function getAgentNameTextClass(color?: string, isChiefOfStaff = false): string {
  if (isChiefOfStaff) return CHIEF_OF_STAFF_NAME_TEXT_CLASS;
  return (color && AGENT_NAME_TEXT_COLORS[color]) || AGENT_NAME_TEXT_COLORS.vermilion;
}

export function getHumanNameTextClass(seed: string): string {
  const normalized = seed.trim().toLowerCase() || "human";
  const idx = hashString(normalized) % HUMAN_NAME_TEXT_PALETTE.length;
  return HUMAN_NAME_TEXT_PALETTE[idx]!;
}

export function getBadgeInitials(name: string, fallback = "?"): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
