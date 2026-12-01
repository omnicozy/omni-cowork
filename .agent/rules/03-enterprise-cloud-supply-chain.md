---
trigger: model_decision
description: "Apply when designing APIs, authentication, databases, Dockerfiles, Kubernetes/IaC manifests, or CI/CD pipelines."
---

# Enterprise API, Cloud & Supply Chain Security (OWASP ASVS 5.0 / NIST SSDF / SLSA v1.2)

Apply these Secure-by-Design defaults when building backend services, containers, infrastructure, or release pipelines:

1. **API Security by Design (OWASP ASVS 5.0 / API Top 10):**
   - Validate request/response payloads against explicit contracts (OpenAPI, Zod, Pydantic).
   - Enforce object-level (BOLA) and function-level (BFLA) authorization on every route.
   - Apply rate limiting, strict CORS allowlists (no wildcard `*` with credentials), and secure HTTP headers.
2. **Hardened Containers & IaC (CNAPP / ASPM):**
   - Use minimal or distroless base images pinned by version/digest.
   - Run as a non-root `USER`, mount root filesystems read-only where feasible, drop all Linux capabilities (`cap_drop: ALL`), and forbid `privileged: true`.
   - Never bake secrets into image layers or IaC templates.
3. **Software Supply Chain & CI/CD (NIST SSDF SP 800-218 Rev. 1 / SLSA v1.2 / OWASP SCVS):**
   - Keep builds reproducible from committed lockfiles.
   - Generate a **CycloneDX SBOM** (`syft` or `cdxgen`) in CI and scan dependencies for known CVEs (`osv-scanner` / `trivy`).
   - Support provenance & artifact signing workflows (e.g., Sigstore/Cosign) for production releases.
