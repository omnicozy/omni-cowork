import { ConvexError } from "convex/values";

/** Trims and enforces length bounds on user-supplied text. */
export function cleanText(
  value: string,
  field: string,
  { min = 0, max }: { min?: number; max: number },
): string {
  const trimmed = value.trim();
  if (trimmed.length < min) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `${field} is required`,
    });
  }
  if (trimmed.length > max) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `${field} must be ${max} characters or fewer`,
    });
  }
  return trimmed;
}

/** Checks if a hostname points to a loopback, link-local, or private network address. */
export function isBlockedNetworkHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h === "::1" ||
    h === "::" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localdomain")
  ) {
    return true;
  }
  if (/^(fc|fd|fe80|::ffff:)/i.test(h)) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/** Validates an app-facing redirect/return URL against allowed origins to prevent open redirects. */
export function validateAppRedirectUrl(raw: string | undefined): string {
  const defaultBase = (process.env.SITE_URL?.trim() || "http://localhost:5173").replace(/\/$/, "");
  if (!raw?.trim()) return defaultBase;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return defaultBase;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return defaultBase;
  }
  const allowedOrigins = new Set<string>([
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]);
  try {
    allowedOrigins.add(new URL(defaultBase).origin);
  } catch {
    // Keep defaults if SITE_URL is invalid.
  }
  return allowedOrigins.has(parsed.origin) ? parsed.toString() : defaultBase;
}
