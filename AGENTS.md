# Workspace Engineering & Security Index

This repository follows **Secure-by-Design** engineering guardrails (OWASP ASVS 5.0, OWASP Top 10:2025, OWASP Top 10 for LLM & Agentic Applications, NIST SSDF SP 800-218 Rev. 1, SLSA v1.2, OWASP SCVS). These guardrails enhance reliability and enterprise readiness without restricting architecture, library choices, or rapid prototyping.

## Layered Security Rules
- **Always-On Core Guardrails:** [.agent/rules/01-appsec-core-guardrails.md](.agent/rules/01-appsec-core-guardrails.md)
- **Agentic AI & MCP Security (On-Demand):** [.agent/rules/02-agentic-ai-security.md](.agent/rules/02-agentic-ai-security.md)
- **Enterprise API, Cloud & Supply Chain (On-Demand):** [.agent/rules/03-enterprise-cloud-supply-chain.md](.agent/rules/03-enterprise-cloud-supply-chain.md)

## Security Skills & Gates
- **Architecture & Threat Review:** `/appsec-architect-review` ([SKILL.md](.agent/skills/appsec-architect-review/SKILL.md)) — rapid 4-question STRIDE + Agentic Attack Path check; saves threat models to `docs/threat-models/` when introducing new trust boundaries.
- **Pre-Merge Security Gate:** `/appsec-premerge-gate` ([SKILL.md](.agent/skills/appsec-premerge-gate/SKILL.md)) — runs local scanners (`gitleaks`, `semgrep`, `trivy`, `osv-scanner`, `syft`) gracefully and prioritizes Critical/High vs. Advisory findings.
- **CI/CD DevSecOps Pipeline:** [.github/workflows/appsec-ci.yml](.github/workflows/appsec-ci.yml)

## UI Safety Rules
- **Always Confirm Deletions:** Every delete, trash, or remove button in the UI must require an explicit confirmation dialog (`ConfirmDeleteButton` or `ConfirmDeleteDialog` from `src/components/confirm-delete.tsx`) to prevent accidental deletion.

## Product Architecture & Roadmaps
- **North Star UX Blueprint, Modular Workspace, Omni-Growth CRM & Omni-ERP Plan:** [docs/omni-cowork-modular-roadmap.md](docs/omni-cowork-modular-roadmap.md) — **Mandatory conformance check:** adhere to **Live Stage + Right-Pane Co-Pilot with Hands**, **Follow-Me Mode** (default inspector tab/item sync with pause/takeover & HITL approval gates), **Talk-to-Design** studios (chat + screenshot -> live interactive widget/form with minimal manual controls), unified admin/staff pane, and the 4 Compounding Moats.
- **Pre-Launch Checklist:** [docs/pre-launch-checklist.md](docs/pre-launch-checklist.md)
