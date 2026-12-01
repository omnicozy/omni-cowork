#!/usr/bin/env bash
set -u

# AppSec Pre-Merge Verification Gate
# Gracefully detects installed scanners and prioritizes Critical/High vs. Advisory findings.

CRITICAL_HIGH_COUNT=0
ADVISORY_COUNT=0
INSTALLED_COUNT=0
MISSING_TOOLS=()

echo "============================================================"
echo " AppSec Pre-Merge Security Gate"
echo "============================================================"

# Determine target files (staged first, then unstaged modified, else '.')
TARGET_FILES=""
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  STAGED=$(git diff --cached --name-only --diff-filter=ACM 2>/dev/null || true)
  MODIFIED=$(git diff --name-only --diff-filter=ACM 2>/dev/null || true)
  if [ -n "$STAGED" ]; then
    TARGET_FILES="$STAGED"
    echo "[Scope] Scanning staged Git files"
  elif [ -n "$MODIFIED" ]; then
    TARGET_FILES="$MODIFIED"
    echo "[Scope] Scanning modified Git files"
  else
    echo "[Scope] No staged/modified diff; scanning repository root"
  fi
else
  echo "[Scope] Not a Git repository; scanning current directory"
fi
echo ""

# 1. Secrets Scan (gitleaks)
if command -v gitleaks >/dev/null 2>&1; then
  INSTALLED_COUNT=$((INSTALLED_COUNT + 1))
  echo "--> [1/5] Running gitleaks (Secrets)..."
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    gitleaks protect --staged --no-banner --redact 2>&1 || {
      echo "    [CRITICAL] Potential secret(s) detected in staged changes!"
      CRITICAL_HIGH_COUNT=$((CRITICAL_HIGH_COUNT + 1))
    }
  else
    gitleaks detect --no-git --no-banner --redact 2>&1 || {
      echo "    [CRITICAL] Potential secret(s) detected!"
      CRITICAL_HIGH_COUNT=$((CRITICAL_HIGH_COUNT + 1))
    }
  fi
else
  MISSING_TOOLS+=("gitleaks")
  echo "--> [1/5] gitleaks not installed (skipped)"
fi

# 2. SAST Scan (semgrep)
if command -v semgrep >/dev/null 2>&1; then
  INSTALLED_COUNT=$((INSTALLED_COUNT + 1))
  echo "--> [2/5] Running semgrep (SAST)..."
  if [ -n "$TARGET_FILES" ]; then
    # shellcheck disable=SC2086
    semgrep scan --config auto --severity ERROR --quiet $TARGET_FILES 2>&1 || {
      echo "    [HIGH/CRITICAL] Semgrep found high-severity SAST issues!"
      CRITICAL_HIGH_COUNT=$((CRITICAL_HIGH_COUNT + 1))
    }
    # shellcheck disable=SC2086
    semgrep scan --config auto --severity WARNING --quiet $TARGET_FILES 2>&1 || {
      echo "    [ADVISORY] Semgrep found warning-level SAST advisories."
      ADVISORY_COUNT=$((ADVISORY_COUNT + 1))
    }
  else
    semgrep scan --config auto --severity ERROR --quiet . 2>&1 || {
      echo "    [HIGH/CRITICAL] Semgrep found high-severity SAST issues!"
      CRITICAL_HIGH_COUNT=$((CRITICAL_HIGH_COUNT + 1))
    }
  fi
else
  MISSING_TOOLS+=("semgrep")
  echo "--> [2/5] semgrep not installed (skipped)"
fi

# 3. Vulnerability & Misconfig Scan (trivy)
if command -v trivy >/dev/null 2>&1; then
  INSTALLED_COUNT=$((INSTALLED_COUNT + 1))
  echo "--> [3/5] Running trivy (FS Vulnerabilities & Misconfigs)..."
  trivy fs --scanners vuln,misconfig --severity CRITICAL,HIGH --exit-code 1 --quiet . 2>&1 || {
    echo "    [HIGH/CRITICAL] Trivy detected Critical/High vulnerabilities or misconfigs!"
    CRITICAL_HIGH_COUNT=$((CRITICAL_HIGH_COUNT + 1))
  }
  trivy fs --scanners vuln,misconfig --severity MEDIUM,LOW --exit-code 0 --quiet . 2>&1 || true
else
  MISSING_TOOLS+=("trivy")
  echo "--> [3/5] trivy not installed (skipped)"
fi

# 4. Dependency SCA Scan (osv-scanner)
if command -v osv-scanner >/dev/null 2>&1; then
  INSTALLED_COUNT=$((INSTALLED_COUNT + 1))
  echo "--> [4/5] Running osv-scanner (SCA)..."
  osv-scanner scan -r . 2>&1 || {
    echo "    [ADVISORY/HIGH] osv-scanner reported dependency vulnerabilities (review output above)."
    ADVISORY_COUNT=$((ADVISORY_COUNT + 1))
  }
else
  MISSING_TOOLS+=("osv-scanner")
  echo "--> [4/5] osv-scanner not installed (skipped)"
fi

# 5. SBOM Generation Check (syft)
if command -v syft >/dev/null 2>&1; then
  INSTALLED_COUNT=$((INSTALLED_COUNT + 1))
  echo "--> [5/5] Running syft (CycloneDX SBOM check)..."
  syft dir:. -o cyclonedx-json=/tmp/appsec-sbom.cdx.json --quiet 2>&1 && \
    echo "    [OK] CycloneDX SBOM generated at /tmp/appsec-sbom.cdx.json" || {
    echo "    [ADVISORY] syft SBOM generation encountered a warning."
    ADVISORY_COUNT=$((ADVISORY_COUNT + 1))
  }
else
  MISSING_TOOLS+=("syft")
  echo "--> [5/5] syft not installed (skipped)"
fi

echo ""
echo "============================================================"
echo " Summary Report"
echo "============================================================"
echo " Scanners run     : $INSTALLED_COUNT / 5"
echo " Critical / High  : $CRITICAL_HIGH_COUNT"
echo " Advisory         : $ADVISORY_COUNT"
if [ ${#MISSING_TOOLS[@]} -gt 0 ]; then
  echo " Optional missing : ${MISSING_TOOLS[*]}"
fi
echo "============================================================"

if [ "$CRITICAL_HIGH_COUNT" -gt 0 ]; then
  echo "[FAIL] Blocking Critical/High security findings detected."
  exit 1
fi

echo "[PASS] Pre-merge security gate completed with 0 Critical/High blockers."
exit 0
