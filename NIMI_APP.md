# Activepieces — Native REST API v1 Companion

Connect Nimi Desktop directly to your self-hosted Activepieces instance (100% MIT-clean companion; zero enterprise `ee/` code, zero fake local simulators).

## What You Can Do

- **Secure Self-Hosted Connection**: Connect to your own Activepieces server URL with a Bearer API key protected by OS-level Electron `safeStorage` encryption (atomic `0600` storage, never written in plaintext, and never exposed to the renderer process).
- **Live Workspace Inspection**: Browse real projects (`/api/v1/projects`), flows (`/api/v1/flows` & `/api/v1/flows/:id`), flow-run logs and step outputs (`/api/v1/flow-runs` & `/api/v1/flow-runs/:id`), and sanitized app connection metadata (`/api/v1/app-connections`).
- **Fail-Closed Safety Guard**: Starts in **Read-Only Mode** by default. Flow enable/disable, flow deletion, webhook triggers, and run retries are blocked fail-closed in the Electron main-process proxy (HTTP 403) unless you explicitly unlock guarded actions and confirm each irreversible operation.
- **AI Workflow Debugger & Failure Analyst**: Invoke `flow_architect` (`text.generate`) on demand through Nimi Runtime to diagnose failed flow runs, inspect step error traces, and suggest resilient retries or guards without automatically modifying or triggering workflows.

## First Steps

1. Launch your self-hosted Activepieces server (Docker or local instance) and generate a project/platform API key.
2. Enter your Activepieces Server URL (for example `http://127.0.0.1:8080`), Bearer API key, and optional Project ID, then click **Test Connection** and **Connect & Save**.
3. Inspect live flows, step trees, run logs, and app connections in Read-Only Mode.
4. Only toggle **Unlock Guarded Mutations** when you explicitly intend to enable/disable a flow, delete a flow, trigger a webhook, or retry a run.

## Data Handling & Limitations

- All Activepieces API requests are proxied through the Electron main process strictly to your configured server origin (SSRF-filtered, credentials stripped from renderer and query strings).
- Signing out or revoking your Nimi session immediately relocks mutations, clears stored credentials, and resets the account-scoped renderer.
- This companion does not embed PostgreSQL, Redis, or the Activepieces execution worker locally.
- Report issues at [Nimi Issues](https://github.com/nimiplatform/nimi/issues).
