# Pathify Repository-wide Instructions

## 1. What Pathify Is
Pathify is a privacy-respecting, offline-first GPS route tracker and hike sharing application. It is designed to run reliably under poor signal conditions while keeping hikers safe by protecting their precise home/destination coordinates and ensuring coordinate synchronizations are fully offline-durable and server-side idempotent.

## 2. Main Technology Stack
- **Mobile Frontend (Client):** React Native, Expo SDK, TypeScript, Expo SQLite, Mapbox GL.
- **Backend API (Server):** Python, FastAPI, MongoDB (Motor client), Pytest.

## 3. Repository Layout
- `pathify-app/`: Mobile application source code.
- `server/`: Backend server source code.
- `docs/`: Architectural reviews, project backlog, and design runbooks.
- `.github/`: Custom Copilot agent profile definitions.

## 4. Operational Commands
### Mobile Client (`pathify-app/`)
- **Installation:** `npm install`
- **Linting:** `npm run lint`
- **Type Checking:** `npx tsc --noEmit`
- **Testing:** `npm run test`
- **Builds:** `npx expo export` or `eas build`

### Backend Server (`server/`)
- **Installation:** `pip install -r requirements.txt` (or using `uv`)
- **Type Checking:** Standard Python typing checkers.
- **Testing:** `python run_tests.py` or standard `pytest` runs.
- **Run Application:** `uvicorn app:app --reload`

## 5. Coding Conventions
- **Simplicity first:** Avoid inventing redundant abstractions or wrapping interfaces unnecessarily.
- **Type Safety:** Always write full TypeScript types or Python type annotations.
- **Minimal Changes:** Always make the smallest safe change required to satisfy the issue.
- **Inspect First:** Always inspect the target file and dependencies before writing edits.
- **Do Not Rewrite Unrelated Code:** Never perform speculative cleaning of files outside of the issue scope.

## 6. Security and Privacy Rules
- **GPS Privacy Zones:** Hikers' precise coordinates must be redacted within their defined privacy zones (home/destination). Masking logic is applied at snapshot derivation.
- **Token Hashing:** Sharing URL bearer tokens must be hashed at rest using strong hashing (SHA256) and support automatic expiration.
- **Logging Redaction:** Telemetry logs must NEVER contain access tokens, capability URLs, emails, or raw coordinate points. Use logging filters/middleware.

## 7. Sync and Durable State Rules
- **SQLite Mobile State:** Active recording tracks must write directly to the local SQLite database transactionally rather than relying on volatile React memory.
- **Server Idempotency:** Sync uploads must be server-side idempotent using client-generated UUIDs.
- **Document Safety:** Track points must be stored in MongoDB in bounded point batches (`hike_point_batches`) to avoid hitting collection limits.

## 8. Validation and Completion
- **Targeted Validation:** Run targeted lint, type, and test checks before declaring work complete.
- **Report Honestly:** Always report test failures, manual device checkpoints, and risk limits in the completion report.
- **Do Not Autoclose:** Never mark an issue complete without fulfilling all acceptance criteria.

## 9. CI/CD and Branch Protection Policy (PATH-011)
- **Automatic CI Verification:** Every push or PR to `develop` must trigger and pass the `Expo Production Build` Actions workflow.
- **Plan Restraints Fallback:** Due to GitHub 403 API limitations on private repositories under the free plan, branch protection must be manually verified. PRs must not be merged until the GitHub Actions run for the PR commit is fully green. See [ci-cd-branch-protection.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/docs/runbooks/ci-cd-branch-protection.md) for details.