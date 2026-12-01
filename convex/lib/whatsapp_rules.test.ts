import { describe, expect, it } from "vitest";
import { evaluateWhatsAppPolicy, normalizePhoneDigits } from "./whatsapp_rules";

const baseConfig = {
  autoReplyEnabled: true,
  ignoreGroups: true,
  dailyLimitEnabled: false,
  dailyLimitCount: 50,
  dailySentCount: 0,
  dailySentDay: undefined,
  scheduleEnabled: false,
  activeDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  timezoneOffsetMinutes: 0,
};

describe("whatsapp_rules", () => {
  it("blocks when paused, group ignored, or daily quota reached", () => {
    expect(evaluateWhatsAppPolicy({ ...baseConfig, autoReplyEnabled: false }, { isGroup: false })).toEqual({
      allowed: false,
      reason: "Auto-reply paused",
    });

    expect(evaluateWhatsAppPolicy(baseConfig, { isGroup: true })).toEqual({
      allowed: false,
      reason: "Group chats ignored",
    });

    const now = Date.UTC(2026, 10, 29, 10, 0, 0);
    const today = "2026-11-29";
    expect(
      evaluateWhatsAppPolicy(
        { ...baseConfig, dailyLimitEnabled: true, dailyLimitCount: 5, dailySentCount: 5, dailySentDay: today },
        { isGroup: false, nowMs: now },
      ),
    ).toEqual({
      allowed: false,
      reason: "Daily limit reached (5/day)",
    });
  });

  it("enforces active days and hours when schedule is enabled", () => {
    // 2026-11-29 is Sunday (day 0), 10:00 UTC
    const sunday = Date.UTC(2026, 10, 29, 10, 0, 0);
    expect(
      evaluateWhatsAppPolicy({ ...baseConfig, scheduleEnabled: true }, { isGroup: false, nowMs: sunday }),
    ).toEqual({
      allowed: false,
      reason: "Outside active days",
    });

    // 2026-11-30 is Monday (day 1), 10:00 UTC -> allowed
    const mondayMorning = Date.UTC(2026, 10, 30, 10, 0, 0);
    expect(
      evaluateWhatsAppPolicy({ ...baseConfig, scheduleEnabled: true }, { isGroup: false, nowMs: mondayMorning }),
    ).toEqual({
      allowed: true,
      today: "2026-11-30",
      currentSentCount: 0,
    });
  });

  it("normalizes Indonesian local 08... numbers to 628...", () => {
    expect(normalizePhoneDigits("0811-8800-927")).toBe("628118800927");
    expect(normalizePhoneDigits("+62 811 8800 927")).toBe("628118800927");
  });
});
