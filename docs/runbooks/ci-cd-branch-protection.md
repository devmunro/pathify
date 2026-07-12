# CI/CD and Branch Protection Policy (PATH-011 / PATH-012)

This document establishes the repository-wide policy for branch verification, pull request gates, and branch protection workarounds on the Pathify codebase.

---

## 1. Branch Verification Policy
Every commit and pull request targeting the `develop` or `main` branches must satisfy the core quality gates defined in our GitHub Actions workflow:
- **Mobile Quality Gate:** ESLint (zero-warning pass), TypeScript compilations (`tsc`), Expo dependency alignments (`expo install --check`), Expo doctor diagnostics, local mobile tests, and static web export.
- **Backend Integration Gate:** FastAPI router tests, Pydantic bounds checks, database index migration scripts, and real-MongoDB integration coverage.
- **Android Production Build:** Verification of native Android builds via local Expo/EAS compilers.

---

## 2. Branch Protection API Workaround (403 Constraint)
### The Constraint
GitHub blocks the Branch Protection rules API on **private repositories hosted on the Free plan**, returning `HTTP 403 Forbidden` if branch rule edits are attempted programmatically or via standard automated integrations.

### Hiker/Developer Policy & Workaround
To enforce the integrity of `develop` and `main` without requiring a plan upgrade, we rely on **Manual Peer Review Enforcement** matching the rules defined in `PATH-011`:
1. **GitHub Actions Baseline:** A Pull Request (PR) must never be merged if any status check in the GitHub Actions run for that commit has failed.
2. **Review Approval:** At least one peer review approval must be obtained prior to merging.
3. **Actions Watch Verification:** Engineers must verify that the latest commit matches a green build on the Actions panel before executing git merges.
4. **Git Merge Safety Check:** If git conflicts occur, resolve locally, push, and wait for the remote Actions pipeline to pass successfully before completing the merge.

---
*Created as part of PATH-011/PATH-012 to record plan boundaries and manual fallback rules.*
