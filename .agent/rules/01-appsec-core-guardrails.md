---
trigger: always_on
---

# AppSec Core Guardrails (Secure-by-Design)

Apply these lightweight invariants as a quality multiplier without slowing prototyping or restricting stack choices:

1. **Zero Hardcoded Secrets:** Never commit API keys, tokens, passwords, or private keys. Use environment bindings (`.env.local` gitignored) or cloud secret managers (Vault, AWS/GCP Secret Manager).
2. **Explicit Authorization Everywhere (No BOLA/BFLA):** Enforce object-level and function-level authorization on every API endpoint, database query, and agent tool call—never rely solely on UI hiding or client-supplied IDs.
3. **Untrusted Data Isolation:** Treat all external inputs, RAG retrieval chunks, webhooks, and MCP/tool outputs as untrusted data. Isolate them from system prompts and validate against strict schemas (e.g., Zod, Pydantic, JSON Schema).
4. **Supply Chain Hygiene:** Pin dependency versions in lockfiles (`pnpm-lock.yaml`, `package-lock.json`, `uv.lock`, etc.) and verify package legitimacy before installing to prevent dependency confusion and typosquatting.
5. **Fail Securely (OWASP A10:2025):** Use structured error handling that logs diagnostics server-side while returning safe, non-leaking error responses (no stack traces, internal paths, or secrets) to callers.
