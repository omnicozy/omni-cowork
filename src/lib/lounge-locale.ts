export type LoungeLocaleChoice = "auto" | "id-ID" | "en-US";

/**
 * Detects the computer's local language/timezone setting so The Lounge defaults
 * to the local pop-millennial vibe (e.g., Jakarta Selatan Indo-English when on
 * Indonesian/Jakarta settings, or US pop-millennial English when on en-US).
 */
export function detectComputerLoungeLocale(): {
  locale: string;
  isJaksel: boolean;
  label: string;
} {
  if (typeof window === "undefined") {
    return { locale: "id-ID", isJaksel: true, label: "Jaksel (ID)" };
  }
  const navLang = (navigator.language || "en-US").trim();
  let tz: string;
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    tz = "";
  }

  const isIndo =
    /^id([-_]|$)/i.test(navLang) ||
    /jakarta|makassar|jayapura/i.test(tz);

  if (isIndo) {
    return { locale: "id-ID", isJaksel: true, label: "Jaksel (ID)" };
  }
  return {
    locale: navLang,
    isJaksel: false,
    label: navLang.toUpperCase(),
  };
}
