# Walkthrough - Project Management Backlog Organization

This walkthrough documents the completed setup of the Pathify master project backlog and management dashboard based on the single source of truth [PATHIFY_CTO_AUDIT.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/docs/PATHIFY_CTO_AUDIT.md).

## 1. Changes Made

We created the following project management artifacts in the brain directory to coordinate multiple AI developers:

*   **[task.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/docs/task.md):** Tracked task list documenting execution progress. All items have been successfully completed.
*   **[github-issues.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/docs/github-issues.md):** The complete backlog registry containing all 80 tasks. Each issue is categorized by Engineer Level, recommended AI, Priority, Platform, Area, and includes a clear description, dependencies, and acceptance criteria based on the audit.
*   **[engineering-dashboard.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/docs/engineering-dashboard.md):** The engineering coordination dashboard. It lists all milestones, details the custom GitHub Label system, diagrams the dependency hierarchies (using Mermaid), defines 13 two-week sprints, and presents the live task registry.

## 2. Refined Backlog Categorization Summary

Following a rigorous review and self-challenge of all task complexity classifications, we downgraded 13 tasks that were previously over-classified as Senior or Mid-Level, optimizing our resource allocation. No tasks were upgraded as the initial design patterns covered all hidden complexities (e.g., keeping GPX streaming export under Senior due to streaming performance constraints).

*   🟢 **Junior (Luna):** 5 tasks (up from 3) representing documentation, simple code removals, and TypeScript import resolutions.
*   🟡 **Mid-Level (Terra Medium):** 41 tasks (up from 32) representing REST routing endpoints, database schema mappings, local toggle rehydrations, and standard integration tests.
*   🔴 **Senior (Terra High):** 29 tasks (down from 40) reserved for background processes, data sync outbox handlers, mathematical calculators, and security logs filter rules.
*   🟣 **Principal / Architect (Sol Ultra):** 5 tasks reserved strictly for major architectural boundaries (canonical DTO design, domain unifications, database backup/restore reviews, GDPR legal reviews, and final milestones audit).

## 3. Explanations of Backlog Refinements

The following downgrades were performed to ensure maximum resource efficiency:

| PATH ID | Task Description | Initial Level | Refined Level | Rationale |
|---|---|---|---|---|
| **PATH-001** | Remove nearby API | Mid | Junior | Involves direct deletion of a FastAPI route and its tests. No new logic written. |
| **PATH-002** | Disable legacy share | Mid | Junior | Simple schema fields and controller cleanup. Suitable for Luna. |
| **PATH-010** | Scrub telemetry logs | Senior | Mid | Standard logging regex filters and middleware configuration. No background lifecycle. |
| **PATH-014** | Create SQLite tables | Senior | Mid | Declaring relational SQL tables. The SQLite framework is initialized in PATH-013. |
| **PATH-016** | Isolate Location adapter | Senior | Mid | Standard implementation of Adapter pattern to encapsulate native libraries. |
| **PATH-018** | Preserve coordinate data | Senior | Mid | Routine SQLite table column additions and query insertions. |
| **PATH-027** | Namespace local data | Senior | Mid | Standard query scoping (adding `account_id` filters) and cache directory indexing. |
| **PATH-030** | Client IDs & Idempotency | Senior | Mid | Standard check-before-insert validation rules on backend endpoints. |
| **PATH-031** | Mongo batch collection | Senior | Mid | Routine collection schema declaration and index setup in MongoDB. |
| **PATH-032** | Ingest API endpoints | Senior | Mid | Standard FastAPI POST route mapping. DTOs and points validation are separated. |
| **PATH-035** | Logout data quarantine | Senior | Mid | Basic session cleanup logic and SQLite database deletes. |
| **PATH-058** | Hash sharing tokens | Senior | Mid | Applying standard hashing libraries (SHA256) to URL token inputs in database. |
| **PATH-061** | Persist share control | Senior | Mid | Normal SQLite CRUD toggles and startup rehydration checks. |

## 4. Verification Performed

*   **Task Count Verification:** Checked that all 80 tasks (PATH-001 through PATH-080) are represented with correct IDs and details.
*   **Dependency Verification:** Verified that all issue dependencies correspond to the database/file rules mapped in the roadmap.
*   **AIs Verification:** Verified that Sol Ultra is reserved strictly for the 5 key architectural tasks, while Luna handles junior tasks and Terra handles execution.
*   **Metadata Enrichment Verification:** Verified that every issue contains:
    - **Review Required** level assignments (None, Terra Review, or Sol Ultra Review)
    - **Definition of Done Verification** specific test criteria
    - **AI Confidence** assessment and explanations
    - **Risk of Regression** likelihood and justification
    - **Blocking Tasks** list detailing `Blocks:` and `Blocked By:`
    - **Suggested Validation Checklist** tailored to target component type

## 5. GitHub Copilot Custom-Agent Configurations

To support GitHub Copilot custom-agent workflows, we established a proper repository-level configuration structure:
- **Repository-wide Instructions:** [.github/copilot-instructions.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/.github/copilot-instructions.md) outlines stack context, coding rules, installation commands, validation scripts, security constraints, and privacy metrics.
- **Architect Profile:** [.github/agents/architect-sol-ultra.agent.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/.github/agents/architect-sol-ultra.agent.md) reviews ADR decisions and provides structured milestones validation logic.
- **Senior Profile:** [.github/agents/senior-terra-high.agent.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/.github/agents/senior-terra-high.agent.md) handles core location threads and offline synchronization worker loops.
- **Mid-level Profile:** [.github/agents/mid-terra-medium.agent.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/.github/agents/mid-terra-medium.agent.md) processes standard API routing and UI layouts.
- **Junior Profile:** [.github/agents/junior-luna.agent.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/.github/agents/junior-luna.agent.md) executes lightweight visual styling adjustments and runbook documentation.



