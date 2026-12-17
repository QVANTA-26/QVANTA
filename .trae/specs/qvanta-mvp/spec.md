# QVANTA — Product Requirements Document (MVP)

> **Architecture note (current).** QVANTA is **local-first**. Accounts, learning
> progress and chat threads live in the learner's browser; the backend is a
> **stateless** service that only proxies AI and simulation work. There is no
> server database, no Stripe billing and no OAuth. This document describes the
> product as shipped. See [`docs/architecture.md`](../../../docs/architecture.md)
> for the authoritative data-flow reference.

## Overview
- **Summary**: QVANTA is an AI-powered interactive quantum computing learning platform. The MVP delivers device-local accounts, a 3D quantum circuit builder with a synced code editor, Qiskit-based simulation with histograms, a stateless 3D virtual AI tutor grounded in the shipped curriculum, and a Paper Lab that turns research papers into runnable circuits.
- **Purpose**: Democratize quantum computing education through immersive 3D visualization, hands-on circuit building, and an always-available AI tutor — without requiring paid backend infrastructure.
- **Target Users**: Individual learners. Accounts are per-browser/device, so there is no multi-tenant or institutional administration in the MVP.

## Goals
- Deliver a working MVP monorepo with 3 apps (web, api, simulator) and 2 packages (ui, types) under the documented folder structure.
- A learner can create an account, log in, and land on a dashboard — with **all account and progress data stored in the browser**, requiring no database.
- A learner can build quantum circuits in a 3D drag-and-drop scene (qubit rails + gate objects) and simultaneously in a synced Monaco code editor (Qiskit syntax).
- A learner can run a circuit simulation via the FastAPI microservice using Qiskit Aer and view measurement outcome histograms.
- A 3D Three.js avatar tutor answers circuit/content questions, speaks with TTS lip-synced to visemes, and keeps conversation threads **in browser state**.
- A learner can paste a research-paper link or upload a PDF in Paper Lab and receive a plain-language summary plus extracted, runnable circuits.
- Code compiles; apps start locally; lint/type-check passes.

## Non-Goals
- Server-side user accounts, multi-tenancy, organisations or classrooms.
- Billing, subscriptions, tier enforcement or payment providers.
- OAuth / third-party identity providers and email verification flows.
- Persisting conversations, circuits or progress on the server.
- Multi-backend quantum SDKs (PennyLane, Cirq); the MVP uses only Qiskit Aer.
- Full mood/gesture state machine for the avatar; the MVP covers idle + talking + 3 viseme mouth shapes.
- Live circuit collaboration.
- Adaptive learning paths, full assessments, instructor dashboards, progress analytics.
- Production cloud deployment (Dockerfiles + structure only, no Terraform/AWS).

## Background & Context
- Spec Mode artifact: defines "what" before "how" (see tasks.md for the implementation breakdown).
- **Stateless API note**: the Express API exposes only `/tutor`, `/simulations`, `/papers` and `/health`. It holds no database connection and no session state.
- LLM note: `GEMINI_API_KEY` and `ANTHROPIC_API_KEY` are optional and environment-configurable; when unset, the tutor falls back to a deterministic teaching path so the UX remains intact.
- RAG note: tutoring context is retrieved by keyword scoring over the checked-in curriculum (`apps/web/src/data/curriculum.json`); there is no vector database.
- Quantum note: Qiskit Aer requires a working Python 3.11 environment; the simulator microservice wraps it.
- 3D avatar note: the MVP uses a procedurally-generated Three.js avatar (geometric primitives with morph targets for visemes) so no external GLTF binary asset is required.

## Functional Requirements

### A. Device-local Accounts & Progress
- **FR-A1**: Email/password sign-up and login handled entirely in the browser (`apps/web/src/lib/local-auth.ts`), storing password hashes (PBKDF2, 120k iterations, Web Crypto) in `localStorage`.
- **FR-A2**: A single session record persists the signed-in learner across reloads on the same browser; accounts do not sync to any other device.
- **FR-A3**: Role/tier fields are retained on the local user record for forward compatibility, but the MVP always self-assigns a student on the free tier.
- **FR-A4**: Learning progress (module status, mastery, XP, checkpoints) is stored per-browser keyed by the local user id.
- **FR-A5**: The dashboard and protected routes redirect to `/login` when no local session exists.

### B. Learning Modules & Curriculum
- **FR-B1**: A checked-in curriculum (`apps/web/src/data/curriculum.json`) drives the Learn/Curriculum pages and the tutor's retrieval corpus.
- **FR-B2**: Lesson content is browsable without a server round-trip.
- **FR-B3**: Per-learner module progress is written to browser storage and surfaced as a simple list/status on the dashboard.

### C. 3D Circuit Builder
- **FR-C1**: Three.js (R3F + Drei) scene with N horizontal parallel 3D rails representing qubits (default N=3).
- **FR-C2**: Gate library palette (H, X, Y, Z, CNOT, Measure and more) as 3D draggable objects snapped to rails at discrete timestep slots.
- **FR-C3**: OrbitControls for camera zoom/pan/rotate.
- **FR-C4**: Gates can be deleted and repositioned.
- **FR-C5**: One-way sync: the 3D builder state serializes to an internal AST and then to Qiskit Python code. Two-way sync: Monaco edits that parse update the 3D builder (best-effort; invalid code shows a marker and does not mutate 3D state).
- **FR-C6**: Export a circuit as QASM-like text and as JSON.

### D. Simulation Engine
- **FR-D1**: FastAPI microservice at `/simulate` accepting a typed circuit representation (`json_ast` / `qasm2` / Qiskit code) plus `backend` and `shots`.
- **FR-D2**: Executes Qiskit Aer in a sandbox; raw user Python strings are never `exec`/`eval`'d — they are parsed by Qiskit or the builder's safe AST.
- **FR-D3**: Returns a measurement-counts histogram plus per-qubit final statevector data for Bloch-sphere rendering.
- **FR-D4**: Redis-backed async job queue for large shot counts (>2s work); the client polls job status and the final result.
- **FR-D5**: There is no server-side per-user usage cap; the API is stateless.

### E. 3D Visualization Suite
- **FR-E1**: Per-qubit 3D Bloch spheres (R3F) updated after each gate step during circuit execution animation.
- **FR-E2**: Measurement histogram (2D chart) rendered next to/under the 3D scene.
- **FR-E3**: Entanglement links (simple 3D lines between qubits that share entangling gates) — optional nice-to-have.

### F. Virtual Human AI Tutor (stateless)
- **FR-F1**: 3D Three.js avatar with a head (sphere), eyes, mouth. Mouth has at least 3 viseme morph targets (A, O, closed).
- **FR-F2**: Text-to-Speech via the Web Speech API (`SpeechSynthesis`). Utterance events drive time-based viseme interpolation.
- **FR-F3**: Chat panel where the learner asks questions. `POST /tutor/chat` takes `{ prompt, circuit?, moduleContext?, history? }` and returns `{ reply: TutorMessage }`; the server keeps no conversation state.
- **FR-F4**: The tutor detects common circuit mistakes (e.g. a missing Measure gate) and proactively suggests fixes.
- **FR-F5**: Conversation threads live in browser state (`Thread[]`), so refreshing restores the current session's chat from local storage.
- **FR-F6**: Avatar customization: the learner can toggle among appearance presets (colors + shapes) via a settings drawer; the choice is stored as a local user preference.
- **FR-F7**: If no AI provider key is configured (or the provider times out), the tutor uses a deterministic teaching path so the UX remains functional without secrets.

### G. Paper Lab
- **FR-G1**: `POST /papers/analyze` accepts `{ url? }` or `{ pdfBase64? }` and returns a `PaperAnalysis` (title, summary, key takeaways, extracted circuits, warnings).
- **FR-G2**: Extraction uses an AI provider with a hard overall timeout ceiling so the request cannot hang indefinitely; the client allows up to 180s.
- **FR-G3**: PDF uploads are size-limited client-side (6 MB) and never persisted server-side.
- **FR-G4**: Each extracted circuit can be loaded into the circuit builder.

### H. Stateless Platform API
- **FR-H1**: Routes are exactly `/tutor`, `/simulations`, `/papers` and `/health`.
- **FR-H2**: The API performs no authentication, owns no database and stores nothing between requests.
- **FR-H3**: `/health` reports service status without any database probe.

## Non-Functional Requirements
- **NFR-1**: Mobile-responsive layout; 3D scene has a global "Lite 2D Fallback" toggle that collapses 3D rails into a flat 2D circuit-diagram representation.
- **NFR-2**: Accessibility: the circuit builder supports keyboard navigation (arrow keys navigate the grid, Enter places the selected gate, Delete removes).
- **NFR-3**: Performance: route-level code-splitting via React Router lazy; Three.js scenes are Suspense-wrapped. AI-provider calls enforce request timeouts.
- **NFR-4**: **Data residency**: all learner data (accounts, progress, threads, circuits) stays on the learner's device. No personal data is persisted on the server.
- **NFR-5**: Security: submitted code is parsed through Qiskit or the safe AST; raw user strings never reach `exec`/`eval`. CORS is restricted to `WEB_ORIGIN`.
- **NFR-6**: Observability: structured logging in the API and FastAPI; unhandled errors return JSON Problem Details.
- **NFR-7**: All three apps (web/api/simulator) start from a clean `npm ci` with documented env vars.

## Constraints
- **Technical**:
  - Monorepo structure exactly as specified: `apps/web`, `apps/api`, `apps/simulator`, `packages/ui`, `packages/types`, `infra/`.
  - Frontend: React 18 + TypeScript + Vite + TailwindCSS.
  - 3D: `@react-three/fiber`, `@react-three/drei`, Three.js.
  - Code editor: `@monaco-editor/react` with Qiskit syntax highlighting.
  - Platform API: Node.js + Express (stateless).
  - Simulator: Python 3.11 + FastAPI; `qiskit`, `qiskit-aer`, `redis` (optional queue).
  - AI: Gemini / Anthropic SDKs on the API side, optional, with timeout ceilings.
  - Storage: browser `localStorage` only (accounts, progress, threads). Redis is used only for the simulator job queue.
  - Infra: Dockerfiles per app; `infra/docker-compose.yml` provisions Redis only.
- **Business**: the MVP is a Smart India Hackathon deliverable — zero-cost infrastructure, no paid managed database.
- **Dependencies**: Qiskit Aer is heavy on first install; the simulator Dockerfile pins Python 3.11.

## Assumptions
- Local development needs no database; only the simulator optionally needs Redis.
- AI provider keys are provided via `.env` when available; otherwise the tutor degrades to its deterministic path.
- RAG degrades to keyword scoring over the checked-in curriculum (no embeddings service required).
- Web Speech API voices depend on the browser; a voice picker uses `speechSynthesis.getVoices()`.
- The MVP uses procedurally generated avatar geometry; no external GLTF model downloads.
- Clearing browser storage removes the local account and its progress — this is an accepted trade-off for zero-cost, local-first storage.

## Acceptance Criteria

### AC-1: Monorepo structure matches spec
- **Type**: `rule`
- **Given**: A fresh checkout and install
- **When**: The folder tree is inspected
- **Then**: `apps/web`, `apps/api`, `apps/simulator`, `packages/ui`, `packages/types`, `infra/` all exist with appropriate package.json / requirements.txt / Dockerfiles
- **Pass Condition**: All required directories and key config files exist; `npm run build` completes without error
- **Evidence**: Build output; tree listing

### AC-2: Device-local auth works end-to-end
- **Type**: `rule`
- **Given**: A browser with no prior QVANTA session
- **When**: A learner registers with email/password, logs out, logs in again
- **Then**: Both paths create/restore a session and grant access to `/dashboard`; protected routes redirect to `/login` without a session; data survives reload and never leaves the device
- **Pass Condition**: Manual browser flow passes registration, dashboard access, reload persistence and redirect checks with no network auth call
- **Evidence**: Screenshots; `localStorage` key dump

### AC-3: 3D circuit builder drag-drop and gate snap
- **Type**: `rule`
- **Given**: A signed-in learner on `/circuit`
- **When**: The learner drops an H gate on qubit 0, a CNOT control=0 target=1, and Measure gates
- **Then**: Gates appear on their correct rails/slots and the internal circuit AST matches
- **Pass Condition**: AST JSON matches the expected structure; the 3D scene renders gates on rails
- **Evidence**: Exported circuit JSON; 3D snapshot

### AC-4: Code editor ↔ 3D builder bidirectional sync
- **Type**: `rule`
- **Given**: The circuit from AC-3
- **When**: The learner copies the generated Qiskit code, deletes the 3D gates, then pastes the code back
- **Then**: Valid code rebuilds the same gates; invalid code surfaces a Monaco marker without mutating 3D state
- **Pass Condition**: AST after paste == AST before delete
- **Evidence**: AST before/after diff

### AC-5: Qiskit simulation via FastAPI returns histogram
- **Type**: `rule`
- **Given**: A Bell-state circuit (H on 0, CX 0→1, both measured) and a running simulator
- **When**: A simulation is requested with `{shots: 1024}`
- **Then**: The response includes counts for `00` and `11` summing to ~1024 with `01` and `10` zero; the statevector is returned
- **Pass Condition**: `counts["01"]==0` and `counts["10"]==0` across repeated runs
- **Evidence**: HTTP response body

### AC-6: Tutor answers with grounded context, avatar lip-syncs
- **Type**: `rule`
- **Given**: A configured (or fallback) tutor and the circuit from AC-3 loaded
- **When**: The learner asks "What does the Hadamard gate do in my circuit?"
- **Then**: (1) The reply references superposition and/or the H-gate definition, (2) avatar mouth visemes animate during TTS playback, (3) the thread is still present after reload (from browser state)
- **Pass Condition**: Reply contains curriculum keywords; viseme state transitions during playback; the thread restores after reload
- **Evidence**: Reply text; viseme state log; reload snapshot

### AC-7: Paper Lab extracts circuits from a paper
- **Type**: `rule`
- **Given**: A paper URL or a PDF under the size limit
- **When**: The learner submits it to Paper Lab
- **Then**: A summary plus zero or more extracted circuits are returned within the client timeout, with warnings for anything dropped
- **Pass Condition**: Response is a valid `PaperAnalysis`; the request never hangs past the server ceiling
- **Evidence**: HTTP response body; timing

### AC-8: Bloch spheres + histogram 2D overlay
- **Type**: `rule`
- **Given**: H on qubit 0, Measure
- **When**: The step-through animation plays
- **Then**: Before H the qubit-0 Bloch vector is |0⟩ (north pole); after H it is |+⟩ (equator +X); the histogram shows ~50/50
- **Pass Condition**: Bloch vector coordinates match expected values within 0.05 tolerance
- **Evidence**: Snapshot vectors; histogram data

### AC-9: Mobile responsive + lite 2D fallback toggle
- **Type**: `rubric`
- **Dimension**: Mobile & low-power UX
- **Scale**: 1–5
- **Anchors**: 1 = layout breaks at <768px; 3 = layout fits but 3D is laggy on mobile; 5 = layout adapts cleanly at 375px and the 2D fallback toggle hides Three.js and renders a fast SVG circuit diagram
- **Pass Threshold**: >= 4
- **Evidence**: Screenshots at 375px width; toggle state snapshots

### AC-10: Build, lint, type-check pass
- **Type**: `rule`
- **Given**: A clean checkout with env var placeholders (no real secrets required for build)
- **When**: Documented build/typecheck/test commands are executed
- **Then**: All commands exit 0
- **Pass Condition**: `npm test`, `npm run typecheck` and `npm run build` all exit 0
- **Evidence**: Command output snippets

## Open Questions
None required to proceed — structural ambiguities resolved via the Assumptions section.
