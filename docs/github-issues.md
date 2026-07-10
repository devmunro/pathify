# Pathify Master Backlog - GitHub Issues (PATH-001 to PATH-080)

This file lists the formal GitHub issues for Pathify, representing tasks PATH-001 through PATH-080. Each issue is enriched with review requirements, verification steps, AI confidence, regression risks, and explicit dependencies to support solo AI developer execution.

---

## Milestone 0: Location Safety and Data Integrity Foundation (M0)

### [PATH-001] Remove anonymous personal `/hike/nearby`
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: None
- **Estimated Effort**: S (1 Day)
- **Labels**: `priority:P0`, `engineer:junior`, `platform:api`, `area:security`, `status:ready`
- **Engineer Level**: 🟢 Junior
- **Primary AI**: Luna
- **Reason**: Stops precise-track enumeration

#### Review Required
### Terra Review

#### Description
Remove anonymous personal `/hike/nearby` inside the component area: API/security. Stops precise-track enumeration.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Stops precise-track enumeration

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**Very High** - Luna is highly capable of executing straightforward code cleanups, UI removals, static documentation, and simple TypeScript fixes.

#### Risk of Regression
**Low** - Simple text/styling adjustments or code deletions with minimal runtime risk.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: None

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-002] Disable/delete legacy hike sharing and production demo
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: None
- **Estimated Effort**: S (1 Day)
- **Labels**: `priority:P0`, `engineer:junior`, `platform:live share`, `area:general`, `status:ready`
- **Engineer Level**: 🟢 Junior
- **Primary AI**: Luna
- **Reason**: One lifecycle/source of truth

#### Review Required
### Terra Review

#### Description
Disable/delete legacy hike sharing and production demo inside the component area: Live Share. One lifecycle/source of truth.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- One lifecycle/source of truth

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**Very High** - Luna is highly capable of executing straightforward code cleanups, UI removals, static documentation, and simple TypeScript fixes.

#### Risk of Regression
**Low** - Simple text/styling adjustments or code deletions with minimal runtime risk.

#### Blocking Tasks
* **Blocks**: PATH-057, PATH-080
* **Blocked By**: None

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-003] Remove fake weather/ratings/social/rank/offline/SOS claims
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: None
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:junior`, `platform:product`, `area:ui`, `status:ready`
- **Engineer Level**: 🟢 Junior
- **Primary AI**: Luna
- **Reason**: Restore user trust

#### Review Required
### None

#### Description
Remove fake weather/ratings/social/rank/offline/SOS claims inside the component area: Product/UI. Restore user trust.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Restore user trust

#### Definition of Done Verification
* Markdown documentation compiles correctly, or static styling adjustments verify cleanly on simulator screen reviews.

#### AI Confidence
**Very High** - Luna is highly capable of executing straightforward code cleanups, UI removals, static documentation, and simple TypeScript fixes.

#### Risk of Regression
**Low** - Simple text/styling adjustments or code deletions with minimal runtime risk.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: None

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Documentation updated
- [ ] Acceptance criteria satisfied

---

### [PATH-004] Align Expo SDK dependencies and deduplicate React
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: None
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile build`, `area:general`, `status:ready`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Reproducible native/test builds

#### Review Required
### Terra Review

#### Description
Align Expo SDK dependencies and deduplicate React inside the component area: Mobile build. Reproducible native/test builds.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Reproducible native/test builds

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-005, PATH-011, PATH-013, PATH-080
* **Blocked By**: None

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-005] Fix platform module TypeScript resolution and web bounds type
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: PATH-004
- **Estimated Effort**: S (1 Day)
- **Labels**: `priority:P0`, `engineer:junior`, `platform:mobile`, `area:web`, `status:blocked`
- **Engineer Level**: 🟢 Junior
- **Primary AI**: Luna
- **Reason**: Green static contract

#### Review Required
### None

#### Description
Fix platform module TypeScript resolution and web bounds type inside the component area: Mobile/web. Green static contract.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Green static contract

#### Definition of Done Verification
* Markdown documentation compiles correctly, or static styling adjustments verify cleanly on simulator screen reviews.

#### AI Confidence
**Very High** - Luna is highly capable of executing straightforward code cleanups, UI removals, static documentation, and simple TypeScript fixes.

#### Risk of Regression
**Low** - Simple text/styling adjustments or code deletions with minimal runtime risk.

#### Blocking Tasks
* **Blocks**: PATH-011, PATH-080
* **Blocked By**: PATH-004

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Documentation updated
- [ ] Acceptance criteria satisfied

---

### [PATH-006] Define canonical v1 User/Route/Hike/Point/Metric DTOs
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: None
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:architect`, `platform:domain`, `area:general`, `status:ready`
- **Engineer Level**: 🟣 Principal / Architect
- **Primary AI**: Sol Ultra
- **Reason**: Stops silent contract loss

#### Review Required
### Sol Ultra Review

#### Description
Define canonical v1 User/Route/Hike/Point/Metric DTOs inside the component area: Domain. Stops silent contract loss.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Stops silent contract loss

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-007, PATH-008, PATH-013, PATH-030, PATH-037, PATH-043, PATH-048, PATH-080
* **Blocked By**: None

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-007] Forbid unknown API fields and add string/list/body/range bounds
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: PATH-006
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:api`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Validation and document safety

#### Review Required
### Terra Review

#### Description
Forbid unknown API fields and add string/list/body/range bounds inside the component area: API. Validation and document safety.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Validation and document safety

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-006

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-008] Add migration/index/schema-validation command
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: PATH-006
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:database`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Reproducible production state

#### Review Required
### Terra Review

#### Description
Add migration/index/schema-validation command inside the component area: Database. Reproducible production state.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Reproducible production state

#### Definition of Done Verification
* Database schema validation checks and indexes created/applied successfully.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-009, PATH-012, PATH-030, PATH-031, PATH-072, PATH-073, PATH-080
* **Blocked By**: PATH-006

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Database migrations validated

---

### [PATH-009] Fix TTL BSON date, atomic cheer, health error redaction
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: PATH-008
- **Estimated Effort**: S (1 Day)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:backend`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Correct retention/concurrency/exposure

#### Review Required
### Terra Review

#### Description
Fix TTL BSON date, atomic cheer, health error redaction inside the component area: Backend. Correct retention/concurrency/exposure.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Correct retention/concurrency/exposure

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-068, PATH-080
* **Blocked By**: PATH-008

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-010] Redact capability URLs, emails, and location from logs
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: None
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:observability`, `area:security`, `status:ready`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Protect sensitive telemetry

#### Review Required
### Terra Review

#### Description
Redact capability URLs, emails, and location from logs inside the component area: Observability/security. Protect sensitive telemetry.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Protect sensitive telemetry

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-064, PATH-070, PATH-080
* **Blocked By**: None

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-011] Create mandatory CI: types, zero-warning lint, tests, web export
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: PATH-004–005
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:ci`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Prevent red builds from shipping

#### Review Required
### Terra Review

#### Description
Create mandatory CI: types, zero-warning lint, tests, web export inside the component area: CI. Prevent red builds from shipping.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Prevent red builds from shipping

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-076, PATH-080
* **Blocked By**: PATH-004, PATH-005

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-012] Add API/DB integration environment to CI
- **Priority**: P0
- **Milestone**: Milestone 0: Location Safety and Data Integrity Foundation (M0)
- **Dependencies**: PATH-008
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:ci`, `area:backend`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Test real indexes/atomic behaviour

#### Review Required
### Terra Review

#### Description
Add API/DB integration environment to CI inside the component area: CI/backend. Test real indexes/atomic behaviour.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Test real indexes/atomic behaviour

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-076, PATH-080
* **Blocked By**: PATH-008

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

---

## Milestone 1: Durable Active Hike Recorder (M1)

### [PATH-013] Add Expo SQLite and local database migration framework
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-004, PATH-006
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:mobile data`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Durable active source of truth

#### Review Required
### Sol Ultra Review

#### Description
Add Expo SQLite and local database migration framework inside the component area: Mobile data. Durable active source of truth.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Durable active source of truth

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.
* Database schema validation checks and indexes created/applied successfully.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-014, PATH-047, PATH-080
* **Blocked By**: PATH-004, PATH-006

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS
- [ ] Database migrations validated

---

### [PATH-014] Create local hike, point, event, summary, and outbox schemas
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-013
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile data`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Foundation for recording/sync

#### Review Required
### Terra Review

#### Description
Create local hike, point, event, summary, and outbox schemas inside the component area: Mobile data. Foundation for recording/sync.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Foundation for recording/sync

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.
* Database schema validation checks and indexes created/applied successfully.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-015, PATH-017, PATH-024, PATH-027, PATH-028, PATH-061, PATH-080
* **Blocked By**: PATH-013

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS
- [ ] Database migrations validated

---

### [PATH-015] Implement orthogonal lifecycle/GPS/connectivity/storage/share state
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-014
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:recording domain`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Avoid ambiguous combinatorial state

#### Review Required
### Sol Ultra Review

#### Description
Implement orthogonal lifecycle/GPS/connectivity/storage/share state inside the component area: Recording domain. Avoid ambiguous combinatorial state.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Avoid ambiguous combinatorial state

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**Medium** - Requires complex state management rehydration, physical device caching logic, or geospatial coordinates snap transformations.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-016, PATH-021, PATH-022, PATH-025, PATH-080
* **Blocked By**: PATH-014

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-016] Isolate Expo Location/TaskManager platform adapter
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-015
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile platform`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Testable OS boundary

#### Review Required
### Terra Review

#### Description
Isolate Expo Location/TaskManager platform adapter inside the component area: Mobile platform. Testable OS boundary.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Testable OS boundary

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-017, PATH-022, PATH-026, PATH-080
* **Blocked By**: PATH-015

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-017] Persist every background batch point transactionally
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-014, PATH-016
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:recording`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Prevent background data loss

#### Review Required
### Sol Ultra Review

#### Description
Persist every background batch point transactionally inside the component area: Recording. Prevent background data loss.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Prevent background data loss

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**Low** - Highly complex multi-system transaction safety, background daemon states, concurrent worker mutex leases, or network failure recovery.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-018, PATH-022, PATH-080
* **Blocked By**: PATH-014, PATH-016

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-018] Preserve observed/received time, accuracy, speed, heading, sequence
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-017
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:gps data`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Filtering/audit/reprocessing

#### Review Required
### Terra Review

#### Description
Preserve observed/received time, accuracy, speed, heading, sequence inside the component area: GPS data. Filtering/audit/reprocessing.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Filtering/audit/reprocessing

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-019, PATH-022, PATH-031, PATH-080
* **Blocked By**: PATH-017

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-019] Implement versioned validation, duplicate/order/speed filters
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-018
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:gps engine`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Reject drift without losing evidence

#### Review Required
### Sol Ultra Review

#### Description
Implement versioned validation, duplicate/order/speed filters inside the component area: GPS engine. Reject drift without losing evidence.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Reject drift without losing evidence

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-020, PATH-022, PATH-052, PATH-080
* **Blocked By**: PATH-018

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-020] Implement cumulative distance/elevation/time golden algorithms
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-019
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:statistics`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Correct core metrics

#### Review Required
### Sol Ultra Review

#### Description
Implement cumulative distance/elevation/time golden algorithms inside the component area: Statistics. Correct core metrics.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Correct core metrics

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-022, PATH-038, PATH-071, PATH-080
* **Blocked By**: PATH-019

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-021] Persist pause/resume segment and timing events
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-015
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:recording`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Accurate pause semantics

#### Review Required
### Terra Review

#### Description
Persist pause/resume segment and timing events inside the component area: Recording. Accurate pause semantics.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Accurate pause semantics

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-022, PATH-080
* **Blocked By**: PATH-015

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-022] Make recorder start/stop/finalise atomic with rollback
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-015–021
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:recording`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Truthful active/completed state

#### Review Required
### Sol Ultra Review

#### Description
Make recorder start/stop/finalise atomic with rollback inside the component area: Recording. Truthful active/completed state.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Truthful active/completed state

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-023, PATH-024, PATH-039, PATH-080
* **Blocked By**: PATH-015, PATH-016, PATH-017, PATH-018, PATH-019, PATH-020, PATH-021

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-023] Recover active session, refs/projection, gaps, and task state
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-022
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:recording`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Crash/restart continuity

#### Review Required
### Sol Ultra Review

#### Description
Recover active session, refs/projection, gaps, and task state inside the component area: Recording. Crash/restart continuity.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Crash/restart continuity

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**Medium** - Requires complex state management rehydration, physical device caching logic, or geospatial coordinates snap transformations.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-026, PATH-080
* **Blocked By**: PATH-022

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-024] Navigate active/finish UI by local hike ID
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-014, PATH-022
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile navigation`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Remove full-track params/data loss

#### Review Required
### Terra Review

#### Description
Navigate active/finish UI by local hike ID inside the component area: Mobile navigation. Remove full-track params/data loss.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Remove full-track params/data loss

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-047, PATH-080
* **Blocked By**: PATH-014, PATH-022

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-025] Add GPS/storage/degraded/interrupted UI and accessibility labels
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-015
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:recording ux`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Honest operational status

#### Review Required
### Terra Review

#### Description
Add GPS/storage/degraded/interrupted UI and accessibility labels inside the component area: Recording UX. Honest operational status.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Honest operational status

#### Definition of Done Verification
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-015

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-026] Build deterministic GPS simulation and process-kill test harness
- **Priority**: P0
- **Milestone**: Milestone 1: Durable Active Hike Recorder (M1)
- **Dependencies**: PATH-016–023
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:testing`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Protect mission-critical lifecycle

#### Review Required
### Sol Ultra Review

#### Description
Build deterministic GPS simulation and process-kill test harness inside the component area: Testing. Protect mission-critical lifecycle.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Protect mission-critical lifecycle

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-016, PATH-017, PATH-018, PATH-019, PATH-020, PATH-021, PATH-022, PATH-023

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

---

## Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)

### [PATH-027] Namespace/migrate local data by immutable account ID
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-014
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile privacy`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Prevent cross-account disclosure

#### Review Required
### Terra Review

#### Description
Namespace/migrate local data by immutable account ID inside the component area: Mobile privacy. Prevent cross-account disclosure.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Prevent cross-account disclosure

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-028, PATH-035, PATH-036, PATH-080
* **Blocked By**: PATH-014

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-028] Replace JSON queue with transactional typed outbox
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-014, PATH-027
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:sync`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Durable command sync

#### Review Required
### Sol Ultra Review

#### Description
Replace JSON queue with transactional typed outbox inside the component area: Sync. Durable command sync.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Durable command sync

#### Definition of Done Verification
* Synchronization loops verify zero loss or duplication of coordinate point sequences on reconnect tests.

#### AI Confidence
**Low** - Highly complex multi-system transaction safety, background daemon states, concurrent worker mutex leases, or network failure recovery.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-029, PATH-034, PATH-035, PATH-036, PATH-039, PATH-050, PATH-080
* **Blocked By**: PATH-014, PATH-027

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-029] Add serial sync-worker lease, reconnect/app-active triggers, jitter
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-028
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:sync`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Prevent duplicate/stalled replay

#### Review Required
### Sol Ultra Review

#### Description
Add serial sync-worker lease, reconnect/app-active triggers, jitter inside the component area: Sync. Prevent duplicate/stalled replay.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Prevent duplicate/stalled replay

#### Definition of Done Verification
* Synchronization loops verify zero loss or duplication of coordinate point sequences on reconnect tests.

#### AI Confidence
**Low** - Highly complex multi-system transaction safety, background daemon states, concurrent worker mutex leases, or network failure recovery.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-033, PATH-034, PATH-036, PATH-080
* **Blocked By**: PATH-028

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-030] Add stable client hike IDs and idempotent create/finalise
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-006, PATH-008
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:api`, `area:database`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Retry without duplicate hikes

#### Review Required
### Terra Review

#### Description
Add stable client hike IDs and idempotent create/finalise inside the component area: API/database. Retry without duplicate hikes.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Retry without duplicate hikes

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.
* Database schema validation checks and indexes created/applied successfully.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-037, PATH-080
* **Blocked By**: PATH-006, PATH-008

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Database migrations validated

---

### [PATH-031] Add bounded `hike_point_batches` collection and indexes
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-008, PATH-018
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:database`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Avoid unbounded documents

#### Review Required
### Terra Review

#### Description
Add bounded `hike_point_batches` collection and indexes inside the component area: Database. Avoid unbounded documents.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Avoid unbounded documents

#### Definition of Done Verification
* Database schema validation checks and indexes created/applied successfully.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-032, PATH-044, PATH-072, PATH-080
* **Blocked By**: PATH-008, PATH-018

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Database migrations validated

---

### [PATH-032] Implement owner/bounds/sequence/idempotency point ingest
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-031
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:backend recording`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Safe canonical ingestion

#### Review Required
### Terra Review

#### Description
Implement owner/bounds/sequence/idempotency point ingest inside the component area: Backend recording. Safe canonical ingestion.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Safe canonical ingestion

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-033, PATH-034, PATH-036, PATH-038, PATH-059, PATH-080
* **Blocked By**: PATH-031

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-033] Add acknowledgements, checksums, catch-up, and final sequence
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-029, PATH-032
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:sync`, `area:backend`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Detect partial/missing sync

#### Review Required
### Sol Ultra Review

#### Description
Add acknowledgements, checksums, catch-up, and final sequence inside the component area: Sync/backend. Detect partial/missing sync.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Detect partial/missing sync

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.
* Synchronization loops verify zero loss or duplication of coordinate point sequences on reconnect tests.

#### AI Confidence
**Low** - Highly complex multi-system transaction safety, background daemon states, concurrent worker mutex leases, or network failure recovery.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-034, PATH-036, PATH-037, PATH-059, PATH-071, PATH-080
* **Blocked By**: PATH-029, PATH-032

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-034] Add dead-letter state, retry/export UI, truthful queue counts
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-028–033
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:sync ux`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Never silently drop work

#### Review Required
### Terra Review

#### Description
Add dead-letter state, retry/export UI, truthful queue counts inside the component area: Sync UX. Never silently drop work.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Never silently drop work

#### Definition of Done Verification
* Synchronization loops verify zero loss or duplication of coordinate point sequences on reconnect tests.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-036, PATH-080
* **Blocked By**: PATH-028, PATH-029, PATH-030, PATH-031, PATH-032, PATH-033

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-035] Quarantine/clear owned local data correctly on logout
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-027–028
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:auth`, `area:privacy`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Safe account switching

#### Review Required
### Terra Review

#### Description
Quarantine/clear owned local data correctly on logout inside the component area: Auth/privacy. Safe account switching.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Safe account switching

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-036, PATH-080
* **Blocked By**: PATH-027, PATH-028

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-036] Test 60-minute/20-minute-offline, lost response, account switch
- **Priority**: P0
- **Milestone**: Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)
- **Dependencies**: PATH-027–035
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:testing`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Measurable sync acceptance

#### Review Required
### Sol Ultra Review

#### Description
Test 60-minute/20-minute-offline, lost response, account switch inside the component area: Testing. Measurable sync acceptance.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Measurable sync acceptance

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**Low** - Highly complex multi-system transaction safety, background daemon states, concurrent worker mutex leases, or network failure recovery.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-069, PATH-080
* **Blocked By**: PATH-027, PATH-028, PATH-029, PATH-030, PATH-031, PATH-032, PATH-033, PATH-034, PATH-035

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

---

## Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)

### [PATH-037] Persist canonical completed-hike metadata and metric versions
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-006, PATH-030–033
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:backend`, `area:domain`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Stop field loss

#### Review Required
### Terra Review

#### Description
Persist canonical completed-hike metadata and metric versions inside the component area: Backend/domain. Stop field loss.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Stop field loss

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-039, PATH-040, PATH-041, PATH-044, PATH-057, PATH-080
* **Blocked By**: PATH-006, PATH-030, PATH-031, PATH-032, PATH-033

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-038] Implement backend final metric processor/revision
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-020, PATH-032
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:statistics`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Canonical trustworthy summaries

#### Review Required
### Sol Ultra Review

#### Description
Implement backend final metric processor/revision inside the component area: Statistics. Canonical trustworthy summaries.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Canonical trustworthy summaries

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-042, PATH-080
* **Blocked By**: PATH-020, PATH-032

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-039] Rebuild Finish as durable local completion/retry view
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-022, PATH-028, PATH-037
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile ux`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Recoverable finish journey

#### Review Required
### Terra Review

#### Description
Rebuild Finish as durable local completion/retry view inside the component area: Mobile UX. Recoverable finish journey.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Recoverable finish journey

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-046, PATH-080
* **Blocked By**: PATH-022, PATH-028, PATH-037

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-040] Add paginated hike summary endpoint without full paths
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-037
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:api`, `area:performance`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Complete scalable history

#### Review Required
### Terra Review

#### Description
Add paginated hike summary endpoint without full paths inside the component area: API/performance. Complete scalable history.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Complete scalable history

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-041, PATH-042, PATH-080
* **Blocked By**: PATH-037

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-041] Correct Activity/detail altitude, duration, units, images, pending state
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-037–040
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Truthful review

#### Review Required
### Terra Review

#### Description
Correct Activity/detail altitude, duration, units, images, pending state inside the component area: Mobile. Truthful review.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Truthful review

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-043, PATH-046, PATH-080
* **Blocked By**: PATH-037, PATH-038, PATH-039, PATH-040

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-042] Consolidate lifetime statistics into one owner aggregate
- **Priority**: P1
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-038, PATH-040
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P1`, `engineer:mid`, `platform:statistics`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Remove conflicting totals

#### Review Required
### Terra Review

#### Description
Consolidate lifetime statistics into one owner aggregate inside the component area: Statistics. Remove conflicting totals.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Remove conflicting totals

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-038, PATH-040

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-043] Implement unit/locale preference end to end
- **Priority**: P1
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-006, PATH-041
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P1`, `engineer:mid`, `platform:product`, `area:domain`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Consistent presentation

#### Review Required
### Terra Review

#### Description
Implement unit/locale preference end to end inside the component area: Product/domain. Consistent presentation.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Consistent presentation

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-006, PATH-041

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-044] Add owner hike deletion with explicit point/share cleanup
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-031, PATH-037
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:privacy`, `area:api`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: User control/data minimisation

#### Review Required
### Terra Review

#### Description
Add owner hike deletion with explicit point/share cleanup inside the component area: Privacy/API. User control/data minimisation.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- User control/data minimisation

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-045, PATH-046, PATH-080
* **Blocked By**: PATH-031, PATH-037

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-045] Add secure account export and account deletion jobs
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-044
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:privacy`, `area:api`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Rights/launch readiness

#### Review Required
### Sol Ultra Review

#### Description
Add secure account export and account deletion jobs inside the component area: Privacy/API. Rights/launch readiness.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Rights/launch readiness

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-046, PATH-072, PATH-074, PATH-080
* **Blocked By**: PATH-044

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-046] Add record→finish→offline sync→activity→detail E2E
- **Priority**: P0
- **Milestone**: Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)
- **Dependencies**: PATH-039–045
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:testing`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Protect core product journey

#### Review Required
### Terra Review

#### Description
Add record→finish→offline sync→activity→detail E2E inside the component area: Testing. Protect core product journey.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Protect core product journey

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-039, PATH-040, PATH-041, PATH-042, PATH-043, PATH-044, PATH-045

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

---

## Milestone 4: Honest Route Guidance and Offline Maps (M4)

### [PATH-047] Replace selected-route JSON params/effect loop with route ID
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-013, PATH-024
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:route`, `area:mobile`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Stable navigation

#### Review Required
### Terra Review

#### Description
Replace selected-route JSON params/effect loop with route ID inside the component area: Route/mobile. Stable navigation.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Stable navigation

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-013, PATH-024

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-048] Build bounded cancellable routing client and degraded mode
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-006
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:route planning`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: No silent unsafe straight line

#### Review Required
### Terra Review

#### Description
Build bounded cancellable routing client and degraded mode inside the component area: Route planning. No silent unsafe straight line.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- No silent unsafe straight line

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-049, PATH-080
* **Blocked By**: PATH-006

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-049] Validate route geometry/start/end/limits before save/start
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-048
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:route domain`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Prevent invalid routes

#### Review Required
### Terra Review

#### Description
Validate route geometry/start/end/limits before save/start inside the component area: Route domain. Prevent invalid routes.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Prevent invalid routes

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-050, PATH-051, PATH-056, PATH-080
* **Blocked By**: PATH-048

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-050] Store routes locally first and sync through typed outbox
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-028, PATH-049
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:route`, `area:offline`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Offline saved-route truth

#### Review Required
### Sol Ultra Review

#### Description
Store routes locally first and sync through typed outbox inside the component area: Route/offline. Offline saved-route truth.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Offline saved-route truth

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-053, PATH-055, PATH-056, PATH-080
* **Blocked By**: PATH-028, PATH-049

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-051] Implement distance-based monotonic route progress
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-049
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:guidance`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Correct loops/crossings

#### Review Required
### Sol Ultra Review

#### Description
Implement distance-based monotonic route progress inside the component area: Guidance. Correct loops/crossings.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Correct loops/crossings

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**Medium** - Requires complex state management rehydration, physical device caching logic, or geospatial coordinates snap transformations.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-052, PATH-056, PATH-080
* **Blocked By**: PATH-049

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-052] Implement accuracy-aware off-route status and segment guidance
- **Priority**: P1
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-019, PATH-051
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P1`, `engineer:senior`, `platform:guidance`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Useful deviation signal

#### Review Required
### Sol Ultra Review

#### Description
Implement accuracy-aware off-route status and segment guidance inside the component area: Guidance. Useful deviation signal.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Useful deviation signal

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.
* Versioned distance, elapsed time, and smoothed elevation calculations conform to golden test tolerances.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-056, PATH-080
* **Blocked By**: PATH-019, PATH-051

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-053] Implement offline corridor pack repository/download lifecycle
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: Provider/licence ADR, PATH-050
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:offline maps`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Core poor-signal requirement

#### Review Required
### Sol Ultra Review

#### Description
Implement offline corridor pack repository/download lifecycle inside the component area: Offline maps. Core poor-signal requirement.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Core poor-signal requirement

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**Medium** - Requires complex state management rehydration, physical device caching logic, or geospatial coordinates snap transformations.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-054, PATH-055, PATH-080
* **Blocked By**: PATH-050, Provider/licence ADR

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-054] Add pack size/progress/failure/delete/settings UI
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-053
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:offline maps ux`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Manage storage honestly

#### Review Required
### Terra Review

#### Description
Add pack size/progress/failure/delete/settings UI inside the component area: Offline maps UX. Manage storage honestly.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Manage storage honestly

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-055, PATH-080
* **Blocked By**: PATH-053

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-055] Add restart/airplane-mode route+map acceptance tests
- **Priority**: P0
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-050, PATH-053–054
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:testing`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Prove offline promise

#### Review Required
### Terra Review

#### Description
Add restart/airplane-mode route+map acceptance tests inside the component area: Testing. Prove offline promise.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Prove offline promise

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-056, PATH-080
* **Blocked By**: PATH-050, PATH-053, PATH-054

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-056] Add truthful route detail/summary/start-now flow
- **Priority**: P1
- **Milestone**: Milestone 4: Honest Route Guidance and Offline Maps (M4)
- **Dependencies**: PATH-049–055
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P1`, `engineer:mid`, `platform:product`, `area:mobile`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Coherent planning journey

#### Review Required
### Terra Review

#### Description
Add truthful route detail/summary/start-now flow inside the component area: Product/mobile. Coherent planning journey.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Coherent planning journey

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-049, PATH-050, PATH-051, PATH-052, PATH-053, PATH-054, PATH-055

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

---

## Milestone 5: Safe Live Share V1 (M5)

### [PATH-057] Define one Live Share session linked to hike; migrate/delete legacy
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-002, PATH-037
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:architect`, `platform:live domain`, `area:general`, `status:blocked`
- **Engineer Level**: 🟣 Principal / Architect
- **Primary AI**: Sol Ultra
- **Reason**: Single ownership/lifecycle

#### Review Required
### Sol Ultra Review

#### Description
Define one Live Share session linked to hike; migrate/delete legacy inside the component area: Live domain. Single ownership/lifecycle.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Single ownership/lifecycle

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-058, PATH-069, PATH-080
* **Blocked By**: PATH-002, PATH-037

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-058] Add token hash, expiry, status, version, privacy, timestamps
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-057
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:live`, `area:database`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Secure capability lifecycle

#### Review Required
### Terra Review

#### Description
Add token hash, expiry, status, version, privacy, timestamps inside the component area: Live/database. Secure capability lifecycle.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Secure capability lifecycle

#### Definition of Done Verification
* Database schema validation checks and indexes created/applied successfully.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-059, PATH-061, PATH-064, PATH-067, PATH-080
* **Blocked By**: PATH-057

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Database migrations validated

---

### [PATH-059] Derive compact sequenced snapshot from accepted point ingest
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-032–033, PATH-058
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:live`, `area:backend`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Remove full-track timer writes

#### Review Required
### Sol Ultra Review

#### Description
Derive compact sequenced snapshot from accepted point ingest inside the component area: Live/backend. Remove full-track timer writes.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Remove full-track timer writes

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-060, PATH-062, PATH-066, PATH-080
* **Blocked By**: PATH-032, PATH-033, PATH-058

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-060] Implement terminal end/revoke CAS and late-update rejection
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-058–059
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:live`, `area:backend`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Stop cannot reactivate

#### Review Required
### Sol Ultra Review

#### Description
Implement terminal end/revoke CAS and late-update rejection inside the component area: Live/backend. Stop cannot reactivate.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Stop cannot reactivate

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-058, PATH-059

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-061] Persist hiker Live Share control/intent locally and recover it
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-014, PATH-058
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:live`, `area:mobile`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Crash/restart management

#### Review Required
### Terra Review

#### Description
Persist hiker Live Share control/intent locally and recover it inside the component area: Live/mobile. Crash/restart management.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Crash/restart management

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-068, PATH-080
* **Blocked By**: PATH-014, PATH-058

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-062] Build server/client freshness classifier and viewer states
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-058–059
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:live product`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Never show stale as live

#### Review Required
### Sol Ultra Review

#### Description
Build server/client freshness classifier and viewer states inside the component area: Live product. Never show stale as live.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Never show stale as live

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-063, PATH-071, PATH-080
* **Blocked By**: PATH-058, PATH-059

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-063] Preserve last view on outage; distinguish invalid/410/service/offline
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-062
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:live web`, `area:native`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Truthful viewer failure UX

#### Review Required
### Terra Review

#### Description
Preserve last view on outage; distinguish invalid/410/service/offline inside the component area: Live web/native. Truthful viewer failure UX.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Truthful viewer failure UX

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-062

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-064] Add no-store/noindex/no-referrer and log-token redaction tests
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-010, PATH-058
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:live privacy`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Limit leakage/caching

#### Review Required
### Terra Review

#### Description
Add no-store/noindex/no-referrer and log-token redaction tests inside the component area: Live privacy. Limit leakage/caching.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Limit leakage/caching

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-067, PATH-080
* **Blocked By**: PATH-010, PATH-058

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-065] Configure and test production dynamic share URL/rewrite
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: Web-hosting ADR
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:web`, `area:deployment`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Links must actually open anonymously

#### Review Required
### Sol Ultra Review

#### Description
Configure and test production dynamic share URL/rewrite inside the component area: Web/deployment. Links must actually open anonymously.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Links must actually open anonymously

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-076, PATH-080
* **Blocked By**: Web-hosting ADR

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-066] Implement privacy zones/approximate location and disclosure UX
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-058–059
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:live privacy`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Reduce home/destination exposure

#### Review Required
### Sol Ultra Review

#### Description
Implement privacy zones/approximate location and disclosure UX inside the component area: Live privacy. Reduce home/destination exposure.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Reduce home/destination exposure

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**Medium** - Requires complex state management rehydration, physical device caching logic, or geospatial coordinates snap transformations.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-058, PATH-059

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-067] Add expiry/retention/revocation jobs and 410 behaviour
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-058, PATH-064
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:live privacy`, `area:backend`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Old links stop exposing history

#### Review Required
### Terra Review

#### Description
Add expiry/retention/revocation jobs and 410 behaviour inside the component area: Live privacy/backend. Old links stop exposing history.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Old links stop exposing history

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-074, PATH-080
* **Blocked By**: PATH-058, PATH-064

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-068] Use atomic cheer and show acknowledged cheer count to hiker
- **Priority**: P1
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-009, PATH-061
- **Estimated Effort**: S (1 Day)
- **Labels**: `priority:P1`, `engineer:mid`, `platform:live reactions`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Complete minimal encouragement loop

#### Review Required
### Terra Review

#### Description
Use atomic cheer and show acknowledged cheer count to hiker inside the component area: Live reactions. Complete minimal encouragement loop.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Complete minimal encouragement loop

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-069, PATH-080
* **Blocked By**: PATH-009, PATH-061

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-069] Add stale/network/crash/race/privacy/concurrency/live-load tests
- **Priority**: P0
- **Milestone**: Milestone 5: Safe Live Share V1 (M5)
- **Dependencies**: PATH-057–068
- **Estimated Effort**: XL (14 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:testing`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Safety acceptance gate

#### Review Required
### Sol Ultra Review

#### Description
Add stale/network/crash/race/privacy/concurrency/live-load tests inside the component area: Testing. Safety acceptance gate.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Safety acceptance gate

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**Low** - Highly complex multi-system transaction safety, background daemon states, concurrent worker mutex leases, or network failure recovery.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-077, PATH-078, PATH-080
* **Blocked By**: PATH-057, PATH-058, PATH-059, PATH-060, PATH-061, PATH-062, PATH-063, PATH-064, PATH-065, PATH-066, PATH-067, PATH-068

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

---

## Milestone 6: Launch Hardening and Field Beta (M6)

### [PATH-070] Add mobile crash/error reporting with location/token scrubbing
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-010
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:observability`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Detect failures safely

#### Review Required
### Sol Ultra Review

#### Description
Add mobile crash/error reporting with location/token scrubbing inside the component area: Observability. Detect failures safely.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Detect failures safely

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-077, PATH-080
* **Blocked By**: PATH-010

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-071] Instrument six launch metrics and dashboards/alerts
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-020, PATH-033, PATH-062
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:observability`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Operational launch visibility

#### Review Required
### Sol Ultra Review

#### Description
Instrument six launch metrics and dashboards/alerts inside the component area: Observability. Operational launch visibility.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Operational launch visibility

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-078, PATH-079, PATH-080
* **Blocked By**: PATH-020, PATH-033, PATH-062

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-072] Prove Mongo backup, point restore, deletion, and disaster runbooks
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-008, PATH-031, PATH-045
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:architect`, `platform:reliability`, `area:general`, `status:blocked`
- **Engineer Level**: 🟣 Principal / Architect
- **Primary AI**: Sol Ultra
- **Reason**: Recover production data

#### Review Required
### Sol Ultra Review

#### Description
Prove Mongo backup, point restore, deletion, and disaster runbooks inside the component area: Reliability. Recover production data.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Recover production data

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-079, PATH-080
* **Blocked By**: PATH-008, PATH-031, PATH-045

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-073] Harden sessions, identity uniqueness, `is_active`, config guards
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-008
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:auth`, `area:security`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Production account safety

#### Review Required
### Sol Ultra Review

#### Description
Harden sessions, identity uniqueness, `is_active`, config guards inside the component area: Auth/security. Production account safety.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Production account safety

#### Definition of Done Verification
* Pydantic validators and schema validation tests execute successfully.
* FastAPI router integration tests verify expected status codes (e.g. 200, 404, 422) for correct/incorrect payloads.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Critical** - Modifies fundamental data structures, auth filters, or background database files which could corrupt user state or leak private coordinates.

#### Blocking Tasks
* **Blocks**: PATH-077, PATH-080
* **Blocked By**: PATH-008

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-074] Complete DPIA, processor/transfer/retention inventory, legal review
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-045, PATH-058, PATH-067
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:architect`, `platform:privacy`, `area:product`, `status:blocked`
- **Engineer Level**: 🟣 Principal / Architect
- **Primary AI**: Sol Ultra
- **Reason**: UK/EU launch gate

#### Review Required
### Sol Ultra Review

#### Description
Complete DPIA, processor/transfer/retention inventory, legal review inside the component area: Privacy/product. UK/EU launch gate.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- UK/EU launch gate

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-077, PATH-080
* **Blocked By**: PATH-045, PATH-058, PATH-067

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-075] Accessibility/outdoor-usability audit and remediation
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: Stable UI
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:mid`, `platform:mobile ux`, `area:general`, `status:blocked`
- **Engineer Level**: 🟡 Mid-Level
- **Primary AI**: Terra Medium
- **Reason**: Operable critical controls

#### Review Required
### Terra Review

#### Description
Accessibility/outdoor-usability audit and remediation inside the component area: Mobile UX. Operable critical controls.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Operable critical controls

#### Definition of Done Verification
* TypeScript checks compile with zero errors across mobile and web modules.
* ESLint runs with zero warnings or errors on changed UI elements.
* Manual verification completed on both Android and iOS simulator environments, with layout adjustments recorded.

#### AI Confidence
**High** - Terra Medium has comprehensive knowledge of FastAPI router mappings, Pydantic validation parameters, and standard mobile UI layout creation.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-077, PATH-080
* **Blocked By**: Stable UI

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied
- [ ] Layout verified on Android & iOS

---

### [PATH-076] Create repeatable Android/iOS/web/backend release+rollback pipeline
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-011–012, PATH-065
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:release`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Controlled production delivery

#### Review Required
### Sol Ultra Review

#### Description
Create repeatable Android/iOS/web/backend release+rollback pipeline inside the component area: Release. Controlled production delivery.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Controlled production delivery

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**High** - Refactors critical calculations, outbox processing pipelines, or spatial tracking math.

#### Blocking Tasks
* **Blocks**: PATH-077, PATH-080
* **Blocked By**: PATH-011, PATH-012, PATH-065

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-077] Run poor-signal/long-hike Android and iOS field beta
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-069–076
- **Estimated Effort**: XL (14 Days)
- **Labels**: `priority:P0`, `engineer:senior`, `platform:qa`, `area:product`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Real outdoor evidence

#### Review Required
### Sol Ultra Review

#### Description
Run poor-signal/long-hike Android and iOS field beta inside the component area: QA/product. Real outdoor evidence.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Real outdoor evidence

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**Medium** - Requires complex state management rehydration, physical device caching logic, or geospatial coordinates snap transformations.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-079, PATH-080
* **Blocked By**: PATH-069, PATH-070, PATH-071, PATH-072, PATH-073, PATH-074, PATH-075, PATH-076

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-078] Run scale/cost/body-size/map-provider acceptance tests
- **Priority**: P1
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-069, PATH-071
- **Estimated Effort**: L (7 Days)
- **Labels**: `priority:P1`, `engineer:senior`, `platform:performance`, `area:general`, `status:blocked`
- **Engineer Level**: 🔴 Senior
- **Primary AI**: Terra High
- **Reason**: Bound launch envelope

#### Review Required
### Sol Ultra Review

#### Description
Run scale/cost/body-size/map-provider acceptance tests inside the component area: Performance. Bound launch envelope.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Bound launch envelope

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-069, PATH-071

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---

### [PATH-079] Publish support, incident, stale-share, and data-loss runbooks
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-071–077
- **Estimated Effort**: M (3 Days)
- **Labels**: `priority:P0`, `engineer:junior`, `platform:operations`, `area:general`, `status:blocked`
- **Engineer Level**: 🟢 Junior
- **Primary AI**: Luna
- **Reason**: Recover failures consistently

#### Review Required
### None

#### Description
Publish support, incident, stale-share, and data-loss runbooks inside the component area: Operations. Recover failures consistently.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Recover failures consistently

#### Definition of Done Verification
* Markdown documentation compiles correctly, or static styling adjustments verify cleanly on simulator screen reviews.

#### AI Confidence
**Very High** - Luna is highly capable of executing straightforward code cleanups, UI removals, static documentation, and simple TypeScript fixes.

#### Risk of Regression
**Low** - Simple text/styling adjustments or code deletions with minimal runtime risk.

#### Blocking Tasks
* **Blocks**: PATH-080
* **Blocked By**: PATH-071, PATH-072, PATH-073, PATH-074, PATH-075, PATH-076, PATH-077

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Documentation updated
- [ ] Acceptance criteria satisfied

---

### [PATH-080] Formal V1 go/no-go review against measurable gates
- **Priority**: P0
- **Milestone**: Milestone 6: Launch Hardening and Field Beta (M6)
- **Dependencies**: PATH-001–079
- **Estimated Effort**: S (1 Day)
- **Labels**: `priority:P0`, `engineer:architect`, `platform:product`, `area:cto`, `status:blocked`
- **Engineer Level**: 🟣 Principal / Architect
- **Primary AI**: Sol Ultra
- **Reason**: Prevent scope/quality exceptions

#### Review Required
### Sol Ultra Review

#### Description
Formal V1 go/no-go review against measurable gates inside the component area: Product/CTO. Prevent scope/quality exceptions.

#### Acceptance Criteria
- Task is fully implemented without deviations.
- Prevent scope/quality exceptions

#### Definition of Done Verification
* Code builds cleanly without TypeScript or lint warnings.
* Integration test runs verify logic correctness and return expected properties.

#### AI Confidence
**High** - Standard senior implementation task which is fully covered by existing test cases and design guidelines.

#### Risk of Regression
**Medium** - Typical feature addition or test config change that interacts with isolated business logic layers.

#### Blocking Tasks
* **Blocks**: None
* **Blocked By**: PATH-001, PATH-002, PATH-003, PATH-004, PATH-005, PATH-006, PATH-007, PATH-008, PATH-009, PATH-010, PATH-011, PATH-012, PATH-013, PATH-014, PATH-015, PATH-016, PATH-017, PATH-018, PATH-019, PATH-020, PATH-021, PATH-022, PATH-023, PATH-024, PATH-025, PATH-026, PATH-027, PATH-028, PATH-029, PATH-030, PATH-031, PATH-032, PATH-033, PATH-034, PATH-035, PATH-036, PATH-037, PATH-038, PATH-039, PATH-040, PATH-041, PATH-042, PATH-043, PATH-044, PATH-045, PATH-046, PATH-047, PATH-048, PATH-049, PATH-050, PATH-051, PATH-052, PATH-053, PATH-054, PATH-055, PATH-056, PATH-057, PATH-058, PATH-059, PATH-060, PATH-061, PATH-062, PATH-063, PATH-064, PATH-065, PATH-066, PATH-067, PATH-068, PATH-069, PATH-070, PATH-071, PATH-072, PATH-073, PATH-074, PATH-075, PATH-076, PATH-077, PATH-078, PATH-079

#### Suggested Validation Checklist
- [ ] Code reviewed
- [ ] Tests written
- [ ] Existing tests still pass
- [ ] Lint passes
- [ ] TypeScript passes
- [ ] Manual testing completed
- [ ] Acceptance criteria satisfied

---
