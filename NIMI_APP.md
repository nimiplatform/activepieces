# Activepieces

Build, simulate, and debug multi-step visual automation workflows locally in your browser—with zero backend setup or account wall.

## What you can do today

- **Design & Run Visual Flows Immediately**: Open directly into pre-built local automation workflows on Activepieces' interactive flow canvas. Click **Run Flow** on any flow to execute every step deterministically in your browser with live expression interpolation (`{{trigger.body.email}}`), branch routing, per-step timing in milliseconds, and a structured JSON Run Inspector.
- **Compose Vertical & Branching Automations**: Add, reorder, configure, and remove **Trigger** (`Webhook`, `Schedule`, `Manual`) and action steps (**Transform**, **Code**, **Filter**, **Branch**, **HTTP Request**, **AI Prompt**, **Delay**, **Output**) using `+` connectors directly on the canvas, including side-by-side True/False branch paths.
- **Manage Flows & Start from Templates**: Toggle flows Active or Paused, search, duplicate, delete, or import/export portable JSON workflow files. Launch new automations in one click from starter templates including *Daily Digest Builder*, *Webhook → JSON Transform → Filter → Notify*, *Customer Feedback Triage Pipeline*, and *Expense Receipt Classifier*.
- **Inspect Persistent Run History**: Every local simulation run is logged under **Runs** with pass, filtered, or failed badges, per-step execution trace, interpolated inputs, structured JSON outputs, and unresolved-expression warnings.
- **Use Nimi AI on demand (`AI Flow Architect`)**:
  - **Natural-Language → Executable Workflow Generator**: Describe an automation goal in plain English to generate a runnable JSON workflow (Trigger + Steps + sample trigger payload) and add it to your workspace in one click.
  - **Flow Debugger & Optimizer**: Review the currently active flow and its latest run output to identify missing error paths, expression typos, or simplification wins.
- **Share Flow & Run Summaries Across Nimi Apps (`io.github.nimiplatform.activepieces.flows.v1`)**: When permitted in Nimi Home Integrations, other local Nimi apps can read your flow catalog (`flows.list`) and local simulation run history (`flows.get_runs`).

## Setup and sign-in

- No sign-in or Nimi PC connection is required to create flows, edit steps, run local simulations, browse templates, inspect run history, or import/export flow JSON.
- Connecting to Nimi PC is requested only on demand when you invoke the **AI Flow Architect** (`flow_architect` text slot). Model selection is managed in Nimi Center, and cross-app integration permissions are managed under Nimi Home Integrations.

## Data and storage

- All automation flows, step configurations, sample trigger payloads, and simulation run logs are stored locally in your browser's `localStorage` and remain private on your device.
- Local flow execution simulates HTTP Requests, Delays, and Output sinks deterministically in-browser without making outbound third-party network calls or requiring external webhook servers or API keys.
- When you use the **AI Flow Architect**, only the workflow goal prompt or compact summary of your active flow and latest run is sent through your chosen Nimi Runtime model.

## Limits and help

- This local-first adaptation runs flows via an in-browser deterministic simulator rather than a remote Node/Redis worker cluster; live third-party OAuth connectors, background cron daemons, and proprietary Enterprise modules (`packages/ee/`) are intentionally excluded.
- Code steps execute safe, deterministic built-in transforms and formulas rather than arbitrary remote server code.
- AI-generated workflows and debugging suggestions are produced by your configured Nimi model—review generated conditions, expressions, and payloads before exporting or relying on them.
- Adapted strictly from the MIT-licensed open-source portions of [Activepieces](https://github.com/activepieces/activepieces) by Activepieces Inc. and contributors. Report Nimi adaptation issues at [nimiplatform/activepieces](https://github.com/nimiplatform/activepieces/issues).
