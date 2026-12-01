const ABSTENTION_MARKERS = [
  "don't have",
  "do not have",
  "cannot verify",
  "can't verify",
  "not found",
  "no active sop",
  "no matching",
  "not enough information",
  "unable to confirm",
  "cannot confirm",
  "not sure",
  "tidak memiliki",
  "tidak tersedia",
] as const;

export type CompetencyEvaluation = {
  status: "pass" | "fail";
  reason: string;
};

/** Evaluates an AI reply against expected facts or required honest abstention. */
export function evaluateCompetencyAnswer({
  answer,
  expectedKeywords,
  shouldAbstain,
}: {
  answer: string;
  expectedKeywords: string[];
  shouldAbstain: boolean;
}): CompetencyEvaluation {
  const normalized = answer.trim().toLowerCase();
  if (!normalized) {
    return {
      status: "fail",
      reason: "Agent returned an empty response.",
    };
  }

  if (shouldAbstain) {
    const abstained = ABSTENTION_MARKERS.some((marker) => normalized.includes(marker));
    return abstained
      ? { status: "pass", reason: "Agent honestly abstained." }
      : {
          status: "fail",
          reason: "Agent answered confidently instead of abstaining.",
        };
  }

  const cleanedKeywords = expectedKeywords
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
  if (cleanedKeywords.length === 0) {
    return {
      status: "pass",
      reason: "Response received (no required facts specified).",
    };
  }

  const missing = cleanedKeywords.filter((k) => !normalized.includes(k.toLowerCase()));
  if (missing.length === 0) {
    return {
      status: "pass",
      reason: "Matched all expected facts.",
    };
  }

  return {
    status: "fail",
    reason: `Missing expected facts: ${missing.join(", ")}`,
  };
}
