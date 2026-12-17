# QVANTA architecture

## Scope

This document describes the applications and packages currently present in the
repository. It does not add or assume another service, hosted platform, or data
store.

## Local-first data model

QVANTA keeps no database on the server. Accounts, learning progress, tutor
threads, and saved circuits live in the user's browser (local storage), so the
product runs without any paid infrastructure. The trade-off is explicit: an
account and its data exist only in the browser profile that created them.

The API is therefore stateless compute only. It holds no user records and issues
no tokens.

## Runtime boundary

```text
Browser
  |
  | React + Vite (`apps/web`)
  | local storage: accounts, progress, tutor threads, circuits
  | /api requests (stateless, no auth tokens)
  v
Node.js + Express (`apps/api`)
  |  tutor · simulation bridge · paper analysis · health
  |
  \---- HTTP -> Python FastAPI simulator (`apps/simulator`)
                 |\
                 | \-- Qiskit / Qiskit Aer execution
                 \---- optional Redis job state
```

The web development server proxies `/api` to the API. The API validates
simulation requests and forwards them to `SIMULATOR_URL`. The simulator can run
inline when Redis is unavailable; Redis is provided for local development by
`infra/docker-compose.yml`.

## Repository boundaries

| Path | Responsibility | Build/check entry point |
| --- | --- | --- |
| `apps/web` | React/Vite frontend, routes, circuit UI, tutor UI, Paper Lab, and device-local accounts and progress | `npm --workspace web run typecheck`, `npm --workspace web run build` |
| `apps/api` | Stateless Express API: tutor, simulation bridge, paper analysis, and health routes | `npm --workspace api run typecheck`, `npm --workspace api run build` |
| `apps/simulator` | FastAPI/Qiskit simulation service | Python environment and `requirements.txt`; not part of the npm workspace lockfile |
| `packages/types` | Shared TypeScript types | `npm --workspace @qvanta/types run typecheck` and `build` |
| `packages/ui` | Shared React components and Tailwind preset | `npm --workspace @qvanta/ui run build` |
| `infra` | Local infrastructure and container definitions | `npm run docker:check` builds the web image |

## Build artifact

The release workflow builds `infra/web/Dockerfile`. Its build stage installs the
root npm workspace from `package-lock.json`, builds the web workspace, and copies
the resulting static files into nginx. The image is therefore the web delivery
artifact. API, simulator, and Redis lifecycle management remain outside that
image and outside the tag-publish workflow.
