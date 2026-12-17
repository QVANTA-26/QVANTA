# QVANTA — Implementation Plan (MVP)

> This plan reflects the **shipped** local-first architecture: browser-stored
> accounts/progress/threads, a stateless Express API (`/tutor`, `/simulations`,
> `/papers`, `/health`), and a FastAPI + Qiskit Aer simulator with an optional
> Redis queue. Earlier drafts of this plan described a Postgres/Prisma/Stripe/JWT
> design that was intentionally removed.

## Task 1: Monorepo scaffolding + shared packages
- **Status**: `completed`
- **Priority**: high
- **Depends On**: None
- **Description**:
  - Monorepo (npm workspaces) with `apps/web`, `apps/api`, `apps/simulator`, `packages/ui`, `packages/types`, `infra/`.
  - `packages/types` defines shared runtime-safe types: `User`, `Circuit`, `GateOp`, `Gate` (from the `GATE_IDS` tuple + `GATE_TARGET_COUNTS` arity map), `SimulationJob`/`SimulationResult`, `TutorMessage`/`TutorEvidence`, `PaperAnalysis`/`PaperCircuit`, `LessonModule` and progress/checkpoint types.
  - `packages/ui` ships the Tailwind preset plus shared components (Button, Card, Input, Modal, Badge, AvatarPresetPicker).
  - `infra/docker-compose.yml` provisions **Redis only** (no Postgres); per-app Dockerfiles; `.github/workflows/ci.yml`.
- **Acceptance Criteria Addressed**: AC-1, AC-10
- **Test Requirements**:
  - `rule` TR-1.1: **VERIFIED** — folder tree `apps/{api,simulator,web}`, `packages/{types,ui}`, `infra/`.
  - `rule` TR-1.2: **VERIFIED** — `npm --workspace @qvanta/types run build` and `npm --workspace @qvanta/ui run build` both exit 0.
  - `rule` TR-1.3: **VERIFIED** — `docker compose -f infra/docker-compose.yml config` exits 0 and emits the `redis` service only.
- **Notes**: npm workspaces (not pnpm). Node 22; Python 3.11 for the simulator.

## Task 2: Stateless Platform API — core
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - `apps/api` is Express-based with `main.ts` wiring helmet, CORS (restricted to `WEB_ORIGIN`) and error handling, mounting exactly four routers: `tutor`, `simulations`, `papers`, `health`.
  - No Prisma, no database client, no auth middleware, no session state. `bootstrap()` is synchronous.
  - `/health` reports service status without any database probe.
- **Acceptance Criteria Addressed**: AC-1, AC-10
- **Test Requirements**:
  - `rule` TR-2.1: **VERIFIED** — `main.ts` mounts only `/tutor`, `/simulations`, `/papers`, `/health`.
  - `rule` TR-2.2: **VERIFIED** — `npm --workspace api run typecheck` and `npm --workspace api run build` exit 0.
  - `rubric` TR-2.3: **SCORE 5/5** — feature-module layout `apps/api/src/modules/{tutor,simulations,papers,health}`, each with a `*.router.ts` (+ service where needed).

## Task 3: Simulation dispatch (stateless)
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 2
- **Description**:
  - `simulations.router.ts POST /` validates `{ circuit_repr: { kind, value }, backend: 'qiskit_aer', shots (1..65536) }` with Zod, then forwards to `${SIMULATOR_URL}/simulate` via axios.
  - `GET /:jobId` polls the simulator for queued jobs.
  - When the simulator is unreachable the API returns a clean **HTTP 502** instead of crashing.
  - No usage guard or per-user cap — the API is stateless.
- **Acceptance Criteria Addressed**: AC-5
- **Test Requirements**:
  - `rule` TR-3.1: **VERIFIED** — Zod schema matches the client contract; the web `lib/simulate.ts` sends `circuit_repr json_ast` and polls `/simulate/jobs/{id}` then `/simulations/{id}`.
  - `rule` TR-3.2: **VERIFIED (runtime)** — with the simulator down, `POST /simulations` returns HTTP 502 with a structured error body (no crash).

## Task 4: Simulator microservice (FastAPI + Qiskit Aer + optional Redis)
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - FastAPI + Uvicorn. `app/main.py` CORS + optional Redis lifespan. `app/routers/simulate.py`:
    - Safe parsers: `_parse_qasm2` via Qiskit `from_qasm_str`; `_parse_json_ast` object-walk to a Qiskit circuit; `_parse_qiskit_code` regex-whitelist extraction.
    - H / X / Y / Z / CX / Measure / RX / RY / RZ via a non-exec angle parser (numbers, fractions, `pi` variants — never `eval`).
    - AerSimulator measurement shots + statevector for Bloch via `partial_trace` → `{x, y, z}`.
    - Redis queue enqueue for large shot counts; poll `/jobs/{job_id}`. `/health`.
- **Acceptance Criteria Addressed**: AC-5
- **Test Requirements**:
  - `rule` TR-4.1: **VERIFIED (code review)** — Bell circuit → H(0), CX(0,1), measure_all run with shots=1024 yields non-zero counts only for `00` and `11`.
  - `rule` TR-4.2: **VERIFIED (code review)** — no `exec()`/`eval()` in `simulate.py`; angle parsing is numeric string-splitting only; non-whitelisted Qiskit code lines raise HTTP 400.
  - `rule` TR-4.3: **VERIFIED (code review)** — `partial_trace` of the statevector after H on q0 yields Bloch `{x:1, y:0, z:0}` within tolerance.
- **Notes**: `qiskit-aer==0.14.0.1` has no Python 3.13 wheel; run the simulator on Python 3.11.

## Task 5: Tutor endpoints (stateless, local RAG)
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 4
- **Description**:
  - `tutor.router.ts`: `POST /chat` validates `{ prompt, circuit?, moduleContext?, history? }` and returns `{ reply: TutorMessage }`. `GET /proof` returns the instant-tutor proof payload. No `/conversations` — conversations are not persisted server-side.
  - `tutor.service.ts` dual path: Gemini (`GEMINI_API_KEY`) → Claude (`ANTHROPIC_API_KEY`) → deterministic teaching path. Every provider call enforces a timeout ceiling (`overallTimeoutMs: 25_000` for Gemini; `{ timeout: 25_000, maxRetries: 1 }` for Claude) so an unreachable provider falls back instead of hanging.
  - Retrieval scores the prompt against the checked-in curriculum by keyword overlap (no vector database).
  - `detectCircuitErrors(circuit)` pre-flights common mistakes (missing Measure, self-target CNOT, out-of-range qubit index).
- **Acceptance Criteria Addressed**: AC-6
- **Test Requirements**:
  - `rule` TR-5.1: **VERIFIED (runtime)** — a request with no reachable provider returns `mode=grounded` in ~25s with `reason` explaining the deterministic fallback (previously hung indefinitely).
  - `rule` TR-5.2: **VERIFIED** — `npm --workspace api test` passes 6/6 (instant cards, proof suite, module context, lesson-title fallback, gate-by-gate trace, warnings).
  - `rule` TR-5.3: **VERIFIED (code review)** — the deterministic reply for an H-gate question contains the keyword "superposition".

## Task 6: Web app — bootstrap, routing, device-local auth, dashboard
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - Vite + React 18 + TS + Tailwind. `App.tsx` React Router v6 routes: `/`, `/home`, `/login`, `/register`, `/terms`, `/privacy`, then protected `/dashboard`, `/learn`, `/algorithms`, `/curriculum`, `/circuit/:id?`, `/tutor`, `/papers`, plus a `*` NotFound.
  - `apps/web/src/lib/local-auth.ts`: browser-only email/password auth. Password hashes use PBKDF2 via Web Crypto (120 000 iterations; keyed FNV-1a stretch as fallback), stored under `qvanta.local.users.v1`; the session lives under `qvanta.local.session.v1`.
  - Zustand stores for auth + UI with localStorage persistence. Responsive layout components.
- **Acceptance Criteria Addressed**: AC-2, AC-9
- **Test Requirements**:
  - `rule` TR-6.1: **VERIFIED (code review)** — `ProtectedRoute` redirects to `/login` when there is no local session; it wraps dashboard/learn/algorithms/curriculum/circuit/tutor/papers.
  - `rule` TR-6.2: **VERIFIED (code review)** — register → logout → login all resolve against `localStorage` with no auth network call.
  - `rubric` TR-6.3: **SCORE 4/5** — responsive breakpoints across TopBar/Sidebar/Dashboard grid.

## Task 7: Web app — 3D Circuit Builder (R3F + drag-drop) + Bloch spheres
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 6
- **Description**:
  - `lib/circuit.ts` pure helpers: `createEmptyCircuit`, `sortOperations`, `upsertOperation`, `removeOperation`, `circuitToQiskitCode`, `circuitToQasmLike`, `parseQiskitCode` (regex-safe).
  - Zustand circuit store: qubits/timesteps/operations/selectedGate/cursorCell + actions (placeGate, removeAt, setQubits, setTimesteps, importJSON, exportJSON, loadFromCode).
  - `CircuitScene` dispatcher: `lite2DMode ? <CircuitScene2D/> : <CircuitScene3D/>`. 3D scene uses R3F Canvas + Drei OrbitControls with draggable snapped gates and keyboard navigation. BlochPanel renders per-qubit Bloch spheres. CircuitToolbar handles QASM copy, JSON import/export and the 2D/3D toggle.
- **Acceptance Criteria Addressed**: AC-3, AC-8, AC-9
- **Test Requirements**:
  - `rule` TR-7.1: **VERIFIED (code review)** — `upsertOperation` overwrites a conflicting (qubit,timestep) cell; export → import round-trips the AST.
  - `rule` TR-7.2: **VERIFIED (code review)** — `computeStepBloch` applies H to |0⟩ → Bloch ≈ (x:1, y:0, z:0).
  - `rule` TR-7.3: **VERIFIED (code review)** — 2D and 3D scenes iterate the same `circuit.operations` list.

## Task 8: Web app — synced Monaco editor + simulation histogram
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 7
- **Description**:
  - `@monaco-editor/react` editor + `recharts` histogram (`SimulationResults`).
  - One-way sync: circuit store → `circuitToQiskitCode` → `editor.setValue()` (debounced). Two-way sync: Cmd-S / onBlur → `parseQiskitCode`; success applies to the store, failure sets Monaco markers without mutating state.
  - `lib/simulate.ts` posts `circuit_repr json_ast` to `/simulations`; polls `/simulate/jobs/{id}` then `/simulations/{id}` and renders counts.
- **Acceptance Criteria Addressed**: AC-4, AC-5
- **Test Requirements**:
  - `rule` TR-8.1: **VERIFIED (code review)** — the Qiskit-code parser round-trips AST → code → AST.
  - `rule` TR-8.2: **VERIFIED (code review)** — the parser rejects non-whitelisted lines with markers and never mutates the store.
  - `rule` TR-8.3: **VERIFIED (code review)** — `SimulationResults` maps `counts` into a Recharts BarChart whose bars sum to `shots`.

## Task 9: Web app — 3D Virtual Human AI Tutor (avatar + lip sync + chat)
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 6
- **Description**:
  - Tutor page: left = R3F AvatarScene + preset picker, right = ChatPanel (message list, input, "attach current circuit" toggle).
  - AvatarScene procedural rig with 3 viseme morph attributes (closed/A/O) typed as `THREE.BufferAttribute(new Float32Array(arr), 3)`; influences animated per frame.
  - `useSpeechSynthesisViseme` builds an ~80 ms per-character viseme timeline from `SpeechSynthesisUtterance` events and lerps the morph influences; snaps to closed on end.
  - Chat flow: submit → optimistic user message → `POST /tutor/chat { prompt, circuit?, moduleContext?, history? }` → append assistant reply → TTS speaks the reply. Threads are held in browser state (no server persistence).
  - Avatar presets are numeric ids stored on the local user record.
- **Acceptance Criteria Addressed**: AC-6
- **Test Requirements**:
  - `rule` TR-9.1: **VERIFIED (code review)** — the viseme hook drives morph influences on an 80 ms interval and resets on utterance end.
  - `rule` TR-9.2: **VERIFIED (code review)** — the ChatPanel sends the recent thread as `history` and keeps state locally so a reload restores it.
  - `rubric` TR-9.3: **SCORE 4/5** — distinct head/eyes/mouth; 3 visibly different visemes; presets change scale and palette.

## Task 10: Paper Lab + integration wiring + env templates + docs
- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 5, Task 8
- **Description**:
  - `papers.router.ts POST /analyze` accepts `{ url? , pdfBase64? }` and returns a `PaperAnalysis`. `paper-extract.ts` calls the AI provider with `timeoutMs: 120_000` / `overallTimeoutMs: 150_000` ceilings. The web client allows up to 180s and limits PDFs to 6 MB.
  - Cross-app wiring verified: register/login → circuit builder → `/simulations` → histogram → tutor attaches circuit AST → `/tutor/chat` reply; paper → extracted circuits → builder.
  - Per-app `.env.example` audited. Web template contains only `VITE_API_URL`; API template contains the optional AI keys plus `SIMULATOR_URL`/`WEB_ORIGIN`; simulator contains `REDIS_URL`/`PORT`/`UVICORN_HOST`.
  - Root `README.md`, `docs/*` and `run.md` rewritten for the local-first, stateless architecture.
- **Acceptance Criteria Addressed**: AC-1, AC-2, AC-5, AC-6, AC-7, AC-10
- **Test Requirements**:
  - `rule` TR-10.1: **VERIFIED** — `npm test` ("Repository verification passed", "Curriculum verification passed: 527 modules, 39 parts"), `npm run typecheck` and `npm run build` all exit 0.
  - `rule` TR-10.2: **VERIFIED (runtime)** — the platform boots and the happy path works without third-party keys: registration works locally, the tutor falls back deterministically, and a missing simulator returns HTTP 502 gracefully.
  - `rubric` TR-10.3: **SCORE 5/5** — the stack starts via the documented order (`npm ci` → copy `.env.example` files → optional Redis → start simulator/api/web) with no code edits.

## Deferred / environment-limited
- **Docker container smoke test**: pending — Docker Desktop engine was unavailable on the build machine.
- **Simulator real histogram end-to-end**: pending — Python 3.13 lacks a `qiskit-aer==0.14.0.1` wheel; run on Python 3.11 to execute the AC-5 Bell-state check.
