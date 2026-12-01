export type WhatsAppPolicyConfig = {
  autoReplyEnabled: boolean;
  ignoreGroups: boolean;
  dailyLimitEnabled: boolean;
  dailyLimitCount: number;
  dailySentCount: number;
  dailySentDay?: string;
  scheduleEnabled: boolean;
  activeDays: number[];
  startHour: number;
  endHour: number;
  timezoneOffsetMinutes: number;
};

export function utcDayString(nowMs: number, timezoneOffsetMinutes = 0): string {
  const shifted = new Date(nowMs + timezoneOffsetMinutes * 60_000);
  return shifted.toISOString().slice(0, 10);
}

/** Checks whether an inbound WhatsApp message should trigger an AI reply right now. */
export function evaluateWhatsAppPolicy(
  config: WhatsAppPolicyConfig,
  opts: { isGroup: boolean; nowMs?: number },
): { allowed: true; today: string; currentSentCount: number } | { allowed: false; reason: string } {
  if (!config.autoReplyEnabled) {
    return { allowed: false, reason: "Auto-reply paused" };
  }
  if (opts.isGroup && config.ignoreGroups) {
    return { allowed: false, reason: "Group chats ignored" };
  }

  const nowMs = opts.nowMs ?? Date.now();
  const today = utcDayString(nowMs, config.timezoneOffsetMinutes);
  const currentSentCount = config.dailySentDay === today ? config.dailySentCount : 0;

  if (config.dailyLimitEnabled && currentSentCount >= config.dailyLimitCount) {
    return { allowed: false, reason: `Daily limit reached (${config.dailyLimitCount}/day)` };
  }

  if (config.scheduleEnabled) {
    const local = new Date(nowMs + config.timezoneOffsetMinutes * 60_000);
    const day = local.getUTCDay();
    const hour = local.getUTCHours();
    if (!config.activeDays.includes(day)) {
      return { allowed: false, reason: "Outside active days" };
    }
    const inHours =
      config.startHour <= config.endHour
        ? hour >= config.startHour && hour < config.endHour
        : hour >= config.startHour || hour < config.endHour;
    if (!inHours) {
      return { allowed: false, reason: "Outside active hours" };
    }
  }

  return { allowed: true, today, currentSentCount };
}

export function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}
