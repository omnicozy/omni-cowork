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
