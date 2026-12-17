# QVANTA
## Smart India Hackathon Technical Proposal

### Project Type
Quantum computing education and simulation platform.

### Implementation Basis
This document describes the behavior implemented in the QVANTA codebase. It does not add product features or claims that are not represented in the repository.

## 1. Problem Addressed

Quantum computing concepts are difficult to learn because students need to understand theory, circuit construction, code, simulation output, and measurement behavior together.

QVANTA addresses this learning workflow through an application that combines:

- interactive quantum circuit construction
- Qiskit-based circuit simulation
- measurement result visualization
- lesson modules and device-local progress
- an AI tutor connected to lesson content and circuit context
- a Paper Lab that turns research papers into runnable circuits
- device-local accounts, so learners need no hosted backend to sign in

## 2. Proposed Solution

QVANTA provides a browser-based quantum learning environment. A learner can create a circuit, place gates, edit the equivalent Qiskit-style code, run the circuit through a simulator, inspect measurement histograms, ask the tutor questions about quantum computing or the current circuit, and lift circuits out of a research paper.

The system is divided into three runtime applications:

1. **Web application**: React and Vite frontend.
2. **Platform API**: stateless Node.js and Express service.
3. **Simulator service**: Python FastAPI service using Qiskit Aer.

Accounts, learning progress, tutor threads, and saved circuits are stored in the learner's browser. The API keeps no database, so the product runs without paid infrastructure.

## 3. System Architecture

```text
Browser
  |
  | React + Vite frontend
  | local storage: accounts, progress, tutor threads, circuits
  | /api requests (stateless, no auth tokens)
  v
Node.js Express API
  |
  |-- Tutor (Gemini/Claude + local RAG over the checked-in curriculum)
  |-- Simulation bridge -> SIMULATOR_URL
  |-- Paper Lab analysis (link or PDF -> circuits)
  |-- Health
  v
Python FastAPI Simulator
  |
  |-- Qiskit circuit parsing (QASM 2, JSON AST, restricted Qiskit code)
  |-- Qiskit Aer execution
  |-- Optional Redis job state
  v
Simulation results
```

### Repository Components

- `apps/web`: frontend pages, routing, state management, circuit UI, tutor UI, Paper Lab, and simulation result display.
- `apps/api`: stateless tutor, simulation bridge, paper analysis, and health routes.
- `apps/simulator`: FastAPI service that parses and executes circuit representations.
- `packages/types`: shared TypeScript types.
- `packages/ui`: shared React UI components and Tailwind configuration.
- `infra`: Dockerfiles and Docker Compose configuration for infrastructure services.

## 4. Backend Implementation

### Express API

The API starts in `apps/api/src/main.ts`. It configures:

- Helmet security headers
- CORS with an origin allow-list
- JSON request parsing
- route modules
- centralized application and unexpected-error responses

The available route groups are:

- `/tutor`
- `/simulations`
- `/papers`
- `/health`

The API is stateless: it holds no user records and issues no tokens. Requests carry no authentication headers.

### Device-local Accounts

Authentication is handled entirely in the browser in `apps/web/src/lib/local-auth.ts`. There is no `/auth` route on the server.

- Email and password accounts are stored in browser local storage.
- Passwords are never stored in clear text: each account keeps a salted PBKDF2-SHA256 digest derived with the Web Crypto API (a keyed FNV-1a stretch is used only when `crypto.subtle` is unavailable, such as on an insecure origin).
- The signed-in session is a small record in local storage.
- The trade-off is explicit: an account and its data exist only in the browser profile that created them.

### Simulation API

The API validates simulation requests and forwards them to the Python simulator. It supports these circuit representations:

- `qasm2`
- `json_ast`
- `qiskit_code`

Each request carries `circuit_repr` with a `kind` and `value`, a `backend` (`qiskit_aer`), and a shot count clamped to a maximum of 65,536. The API returns the simulator response or a JSON error; when the simulator is unreachable it returns a `502` that the UI surfaces cleanly.

### Tutor API

The tutor is a single stateless turn. The browser owns the conversation thread and sends the last few turns with each request. The tutor backend supports:

- prompt, optional circuit context, optional module context, and recent history
- local retrieval-augmented generation (RAG) scored from the checked-in `apps/web/src/data/curriculum.json` — no database
- circuit warning detection
- an overall time ceiling per turn

When a `GEMINI_API_KEY` is configured the service calls Google Gemini; when only an `ANTHROPIC_API_KEY` is present it calls Claude. With neither key, it uses a deterministic keyword-coaching engine over the same curriculum, so the tutor works fully offline without secrets.

The circuit checks include:

- missing Measure gates after circuit logic
- CNOT control and target using the same qubit
- qubit indices outside the circuit range

### Paper Lab API

`POST /papers/analyze` accepts a paper link or an uploaded PDF (base64). A link is fetched and extracted, or the PDF is decoded, then Gemini is asked to lift the circuits out of the text. The response is a `PaperAnalysis` with a summary, key takeaways, one or more circuits, and non-fatal warnings. Each returned circuit can be rendered and simulated through the existing `/simulations` endpoint.

### Health API

The health endpoint reports the API's own liveness. It does not check a database, because there is none.

## 5. Simulator Implementation

The simulator is a FastAPI application in `apps/simulator`.

It uses:

- Qiskit
- Qiskit Aer
- NumPy
- optional Redis

The simulator can parse:

- OpenQASM 2
- the QVANTA JSON circuit AST
- a restricted Qiskit Python-code format

It supports the full gate set shared in `packages/types`: single-qubit gates (including `H`, `X`, `Y`, `Z`, phase and `sqrt` gates), parameterized rotations (`RX`, `RY`, `RZ`, `P`), two-qubit controlled and SWAP gates, three-qubit gates (`CCX`, `CSWAP`, `CCZ`), and the non-unitary `Measure`, `Barrier`, and `Reset` operations.

The service validates qubit indices, control targets, gate names, and supported angle expressions. It returns simulation results including measurement counts and per-qubit Bloch data when available.

When Redis is available, the simulator queue stores job state for a limited period and publishes simulation jobs. The FastAPI application also supports inline operation when Redis is unavailable.

## 6. Frontend Implementation

### Routes

The React application defines these routes:

- `/`: public landing page
- `/home`: animated homepage showcase
- `/login`: device-local login page
- `/register`: device-local registration page
- `/terms`, `/privacy`: legal baseline pages
- `/dashboard`: protected dashboard
- `/learn`: protected learning workspace
- `/algorithms`: protected algorithm modules
- `/curriculum`: protected curriculum explorer
- `/circuit/:id?`: protected circuit builder
- `/tutor`: protected AI tutor
- `/papers`: protected Paper Lab
- `*`: not-found

Protected routes require a device-local session; unauthenticated users are redirected to `/login`.

### Authentication State

The frontend uses Zustand to store the current user and session state. The Axios API client is a plain client: requests carry no tokens and there is no refresh/retry interceptor, because the server is stateless.

### Dashboard

The dashboard shows the learner's device-local profile, module progress, and quick actions for the circuit builder, tutor, and Paper Lab.

### Circuit Builder

The circuit builder uses Zustand for circuit state. It manages:

- qubit count
- timestep count
- gate operations
- selected gate
- keyboard cursor position
- circuit reset and updates

The interface contains:

- a 3D circuit scene
- a Lite 2D fallback scene
- a Bloch visualization panel
- a Monaco editor
- simulation controls
- measurement result charts

The editor converts circuit state into Qiskit-style code. Code can be parsed back into circuit operations, and parse errors are shown as Monaco editor markers.

### Simulation Results

The frontend sends the circuit to `/simulations` as a `json_ast` representation, polls the job until it finishes, and displays measurement counts in a Recharts bar chart. The result view shows the backend name, shot count, number of outcomes, outcome labels, measurement counts, outcome percentages, and the most frequent outcome.

### AI Tutor Interface

The tutor interface provides prompt input, optional current-circuit attachment, displayed user and assistant messages, lesson context labels returned by the API, speech synthesis, and avatar preset selection. Conversation threads are kept in the browser.

### Paper Lab

Paper Lab accepts a paper link or a PDF upload (capped at 6 MB), sends it to `/papers/analyze`, and renders each extracted circuit in 3D or 2D. Each circuit can be run on the simulator or opened in the circuit builder.

### Homepage

The landing and homepage routes are composed of animated React sections using the homepage components and GSAP hook already present in `apps/web/src/components/homepage`.

## 7. End-to-End User Flow

1. The user opens the web application.
2. The user registers or logs in locally; the account is saved in the browser.
3. The user opens the dashboard.
4. The user opens the circuit builder.
5. The user places gates in the 3D or Lite 2D view, or edits the Qiskit-style code.
6. The frontend converts the circuit into the JSON AST representation.
7. The Express API validates the request and forwards it to the FastAPI simulator.
8. Qiskit Aer executes the circuit.
9. The frontend displays the returned measurement histogram.
10. The user can attach the current circuit to a tutor question; the browser sends the recent turns with the request.
11. The user can open Paper Lab to turn a paper into circuits and run them.

## 8. Technology Stack

### Frontend

- React
- TypeScript
- Vite
- React Router
- Zustand
- TanStack React Query
- Axios
- Tailwind CSS
- React Three Fiber
- Three.js
- Monaco Editor
- Recharts
- GSAP

### Backend

- Node.js
- Express
- TypeScript
- Zod
- Winston
- Web Crypto PBKDF2 (browser-side auth)

### Simulator

- Python
- FastAPI
- Qiskit
- Qiskit Aer
- NumPy
- Redis client (optional)

## 9. Application Workflows

### 9.1 Local Registration and Login Workflow

1. The user opens `/register` or `/login` in the React application.
2. The frontend validates the email and password.
3. During registration, the password is salted and hashed with PBKDF2-SHA256 through the Web Crypto API, and a user record is written to local storage.
4. During login, the supplied password is re-derived and compared with the stored digest.
5. A session record is written to local storage and the user is redirected to `/dashboard`.

### 9.2 Dashboard Loading Workflow

1. The protected route checks the device-local session.
2. The dashboard reads the current user and module progress from local storage.
3. The frontend renders the profile, progress, and quick actions.

### 9.3 Circuit Construction Workflow

1. The user opens `/circuit/:id?`.
2. The circuit store initializes a circuit when no circuit is loaded.
3. The user changes the qubit or timestep count through the circuit toolbar.
4. The user places gates using the 3D scene, Lite 2D scene, keyboard cursor, or code editor.
5. The circuit store validates the local dimensions and removes operations outside the updated dimensions.
6. The code editor generates Qiskit-style code from the current circuit state.
7. When code is applied or the editor loses focus, the frontend parses the code and updates the circuit store.
8. Invalid code produces Monaco editor markers and an error status.

### 9.4 Circuit Simulation Workflow

1. The user chooses a shot count and selects Simulate in the code editor.
2. The frontend reads the current circuit from the circuit store and builds a `json_ast` representation.
3. The frontend sends a request to `/simulations`.
4. The Express API validates the payload and forwards the request to the FastAPI simulator at `SIMULATOR_URL`.
5. The simulator parses the circuit representation and creates a Qiskit circuit.
6. Qiskit Aer executes the circuit and produces measurement results.
7. The frontend polls the job until it completes and renders the result as a Recharts measurement histogram.

### 9.5 AI Tutor Workflow

1. The user opens `/tutor`.
2. The browser holds the conversation threads; nothing is loaded from a server.
3. The user enters a question and can attach the current circuit context.
4. The frontend sends the question, recent history, and optional circuit to `/tutor/chat`.
5. The API validates the prompt and optional circuit structure.
6. The tutor service ranks relevant content from the checked-in curriculum.
7. The tutor service checks the circuit for measurement, CNOT, and qubit-index issues.
8. If Gemini (or Claude) is configured, the service sends the relevant context and recent history to the model.
9. Otherwise, the service generates the deterministic keyword-based fallback response.
10. The frontend displays the response and can trigger the tutor speech integration.

### 9.6 Paper Lab Workflow

1. The user opens `/papers`.
2. The user pastes a paper link or uploads a PDF.
3. The frontend sends the request to `/papers/analyze`.
4. The API fetches or decodes the paper and asks Gemini to extract the circuits.
5. The frontend renders each circuit and can run it on the simulator or open it in the builder.

### 9.7 Health Check Workflow

1. A client requests `/health` on the Express API.
2. The API returns HTTP 200 with an `ok` status and the API service state.

### 9.8 Simulator Redis Workflow

1. The simulator attempts to connect to Redis during application startup.
2. If Redis is available, job state can be stored with an expiry and jobs can be published to the simulator channel.
3. If Redis is unavailable, the simulator reports offline mode and uses inline execution behavior.
4. Job lookup reads stored job data when Redis is enabled.

## 10. Demonstrable Features in the Existing Code

The codebase contains implementation for:

- device-local account registration and login
- protected frontend routes
- interactive circuit editing
- 3D and 2D circuit views
- Qiskit-style code editing
- Qiskit Aer simulation requests
- measurement histogram display
- lesson module retrieval and device-local progress
- browser-owned tutor threads
- circuit-aware tutor requests and local curriculum RAG
- optional Gemini or Claude tutor mode
- Paper Lab circuit extraction from a link or PDF
- a health endpoint

## 11. Current Scope Boundaries

The following points are stated from the implementation and configuration currently present:

- Model-based tutor responses depend on a Gemini or Anthropic API key; without a key, the backend uses the implemented deterministic fallback engine.
- Paper Lab circuit extraction depends on Gemini being reachable.
- Simulation requests depend on the FastAPI simulator being available at the configured URL.
- Redis is optional for simulator queue behavior; the simulator can run in offline inline mode.
- Accounts and learning data live on the user's device and are not synced to any server.

## 12. Conclusion

QVANTA is implemented as an integrated quantum education platform. Its main workflow connects interactive circuit construction, editable Qiskit-style code, Qiskit Aer execution, visual measurement results, course data, and circuit-aware tutoring in one web application.

The architecture is separated into a React frontend, a stateless Express platform API, and a FastAPI quantum simulator. Account and progress data live in the browser, with Gemini/Claude as optional AI providers and Redis as an optional simulator queue.
