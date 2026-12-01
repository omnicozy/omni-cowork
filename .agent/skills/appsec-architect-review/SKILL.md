---
name: appsec-architect-review
description: >-
  Lightweight, rapid threat modeling (4-question STRIDE + Agentic Attack Path
  check) and architectural security review when designing new enterprise
  features, APIs, or agentic workflows. Saves concise threat models to
  docs/threat-models/ only when requested or when introducing new trust
  boundaries.
---

# AppSec Architect Review (Rapid Threat Modeling)

Run this lightweight review when designing a new enterprise feature, API surface, auth flow, or agentic workflow. Keep prototyping fast—do **not** generate heavy compliance paperwork.

---

## The 4-Question STRIDE + Agentic Attack Path Check

Answer these four questions concisely for the proposed design:

1. **Trust Boundaries & Spoofing / Elevation (STRIDE: S, E):**
   - Where do untrusted inputs enter (user, webhook, RAG chunk, MCP tool output)?
   - How is caller identity verified, and how are object-level (BOLA) and function-level (BFLA) permissions enforced at every boundary?
2. **Data Integrity & Prompt Injection (STRIDE: T + Agentic):**
   - Can untrusted content alter system instructions, SQL/Graph queries, or tool parameters?
   - Are inputs/outputs validated against strict schemas (Zod, Pydantic, OpenAPI), and are high-impact/irreversible agent actions gated by Human-in-the-Loop (HITL) approval?
3. **Information Disclosure & Egress (STRIDE: I):**
   - Could error messages, logs, LLM context windows, or outbound HTTP/fetch tools leak secrets, PII, or internal state?
   - Are egress domains allowlisted and secrets kept strictly in environment bindings / secret managers?
4. **Denial of Service & Supply Chain (STRIDE: D, R):**
   - Are rate limits, token/step budgets, and timeouts in place to prevent runaway loops or resource exhaustion?
   - Are new dependencies pinned in lockfiles and tool calls recorded in an audit trail?

---

## Output & Persistence Rule

- **Normal Prototyping / Minor Features:** Present the 4-question check + top 2–3 actionable mitigations inline in plain English and proceed.
- **New Trust Boundaries or Explicit Request:** Save a concise Markdown threat model to `docs/threat-models/<YYYY-MM-DD>-<feature-slug>.md` containing:
  - Scope & Trust Boundaries
  - 4-Question Findings Table (`Risk | Severity | Mitigation | Owner`)
  - Verification Checklist (tests/gates to confirm mitigations)
