# Security and privacy boundaries

## Secrets and configuration

- Real credentials belong in local environment files or the deployment secret
  store. Commit only the existing `*.env.example` templates.
- The repository `.gitignore` excludes `.env` and other environment variants.
- `GEMINI_API_KEY` and `ANTHROPIC_API_KEY` must never be placed in source,
  workflow YAML, or Docker image labels.
- CI uses the GitHub-provided `GITHUB_TOKEN` only to authenticate the GHCR publish.
  The release workflow does not require or request other secrets.

## Application boundaries

- The browser talks to the web application and its configured API routes. The API
  is stateless compute only: it validates requests and calls the simulator or an
  AI provider. It stores no user records and issues no tokens.
- Accounts, learning progress, tutor threads, and saved circuits are kept in the
  browser's local storage. Passwords never leave the device in clear text: each
  local account keeps a salted PBKDF2-SHA256 digest derived with the Web Crypto
  API.
- Redis is used by the simulator's optional job queue when configured; local
  Compose data is not a production backup or retention policy.
- The Gemini and Anthropic tutor and Paper Lab integrations are optional. When
  enabled, the prompt and any attached circuit or paper text leave the browser for
  the API; operators must review the providers' contracts and retention settings
  before production use.

## Privacy boundary

Accounts and learning data live on the user's own device, not on a QVANTA server.
The repository adds no analytics, tracking, or user-data export. The web app
includes a plain-language baseline Terms of Service and Privacy Policy at
`/terms` and `/privacy`; those pages contain explicit placeholders and are not a
substitute for operator- and jurisdiction-specific legal review. Product
operators remain responsible for documenting actual legal bases, retention
periods, deletion processes, and compliance controls for the environment they
deploy.

Do not treat demo-mode defaults or the local Docker Compose credentials as
production configuration.

## Release and deployment boundary

The GHCR workflow builds and publishes the static web image only. It does not apply
infrastructure, launch API/simulator processes, or receive production credentials.
Those actions require a separately reviewed deployment system and
environment-specific controls.
