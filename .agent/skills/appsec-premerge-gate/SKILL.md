---
name: appsec-premerge-gate
description: >-
  Automated pre-merge security verification gate. Gracefully detects installed
  local scanners (gitleaks, semgrep, trivy, osv-scanner, syft), runs them
  against staged or modified files, and outputs a prioritized Critical/High vs.
  Advisory report with automated remediation guidance.
---

# AppSec Pre-Merge Gate

Use this skill before merging, opening a PR, or finalizing a significant feature to catch secrets, SAST issues, vulnerable dependencies, and supply-chain risks locally.

## Step 1: Run the Verification Script

Execute the bundled script from the repository root:

```bash
bash .agent/skills/appsec-premerge-gate/scripts/verify_security.sh
```

The script automatically:
- Detects which scanners are installed (`gitleaks`, `semgrep`, `trivy`, `osv-scanner`, `syft`) and skips missing ones gracefully without crashing.
- Targets staged/modified files when available (falling back to the repository root for SCA/SBOM checks).
- Separates findings into **Critical / High (Blocking)** vs. **Medium / Low / Advisory (Non-Blocking)**.

## Step 2: Automated Remediation Workflow

When the gate reports findings, fix them in priority order:

1. **Secrets (`gitleaks` — Critical):**
   - Remove the hardcoded secret immediately, move it to `.env.local` (gitignored) or a secret manager, and **remind the user to rotate/revoke the exposed credential** if it was ever real.
2. **SAST (`semgrep` — Critical/High):**
   - Inspect the flagged file and line. Replace unsafe patterns (e.g., raw SQL interpolation, `eval`, missing auth checks, unvalidated redirects, `dangerouslySetInnerHTML`) with parameterized queries, strict schema validation, or explicit authorization guards.
3. **Dependencies / IaC (`trivy` / `osv-scanner` — Critical/High):**
   - Upgrade the vulnerable package in `package.json` / lockfile (`pnpm update <pkg>`) or pin a patched container base image.
4. **Advisory Findings & Missing Scanners:**
   - Summarize Medium/Low advisories concisely and note any optional local scanners not yet installed (CI will still run the full suite via `.github/workflows/appsec-ci.yml`).
5. **Re-run Gate:**
   - Re-run `bash .agent/skills/appsec-premerge-gate/scripts/verify_security.sh` after fixes to confirm **0 Critical/High** findings.
