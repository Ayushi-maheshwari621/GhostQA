# GhostQA

Run authorized, static website checks in Chromium with a local Ollama planner. The included shop has a deliberately broken mode and a clean control. Use an isolated session to avoid changing existing accounts or services.

```sh
pnpm demo
```

Open the **Workspace** URL printed in that terminal. Register a temporary account, add the printed **Buggy** URL and paste its matching **Expect text** line into Requirements. Save and start the run. Open a finding to inspect masked screenshots and the read-only spec. Repeat with the **Clean** pair. Stop with Ctrl+C when finished. The launcher removes its own temporary accounts and artifacts, so download evidence first.

Run `pnpm check:local` for the isolated verification suite. See [setup](SETUP.md), [verification and limits](HANDOFF.md), [decisions](DECISIONS.md) and [progress](PROGRESS.md). No hosted inference is required. Site JavaScript is disabled. The worker uses BullMQ 5.81.6 and Redis.

## Three-minute walkthrough

- **0:00–0:45** Open the printed workspace, register and add the Buggy project. Show the explicit requirement and permission checkbox.
- **0:45–1:30** Start a run. Show actual agent events, the site map, masked capture and skipped sensitive cases. Timing depends on local hardware.
- **1:30–2:20** Inspect the missing-text and HTTP 500 findings if reproduced. Show the original and three replay screenshots, inspect the spec and save a PDF. Explain the static-only boundary.
- **2:20–3:00** Compare the clean control, refresh the timeline, then start and cancel a second run. Show only observed results.
