# GhostQA

GhostQA tests authorized static websites in Chromium and turns repeatable failures into bug reports. A local Qwen model ranks checks. Playwright runs them, records evidence and repeats failures three times.

**Try the same requirement on two versions of a shop.** One is missing “Reset password” and returns HTTP 500 for a receipt image. The other is a clean control. Comparing the two makes false positives visible.

## Run the demo

Use Node.js 24+, pnpm 11.25.0, Playwright Chromium, MongoDB (`mongod`), Redis (`redis-server` and `redis-cli`), and a running loopback Ollama service with `qwen2.5:3b` available locally. Keep cloud inference and remote tracing disabled. See [setup](SETUP.md) for environment details.

From a fresh checkout with those prerequisites available, run the following from the repository root. Skip the first two commands if the locked dependencies and matching Chromium are already installed.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec playwright install chromium
pnpm demo
```

The launcher prints **Workspace**, **Buggy** and **Clean** URLs with temporary ports. It starts separate local services and uses disposable storage. No project `.env` is needed.

1. Open **Workspace** and register a temporary account.
2. Choose **Add project**. Paste the **Buggy** URL and its matching `Expect text` line from the terminal. Check the permission box, save and select **Start run**.
3. Open both findings. Compare the original screenshot with the three rechecks, inspect the read-only spec and download the PDF.
4. Under **Review skipped interactions**, inspect the field targets, select all three cases and choose **Approve selected and rerun**.
5. Repeat with the **Clean** URL and its own requirement. Compare the reports.

Save downloads before stopping the launcher with Ctrl+C. The session removes its temporary accounts and evidence on normal shutdown.

## What to look for

These results were verified locally with the supplied demo sites and Qwen 2.5 3B. Each run planned eight scenarios.

| Shop | Approved interactions | Executed | Passed | Failed | Unique findings |
| --- | --- | ---: | ---: | ---: | ---: |
| Buggy | None | 5 | 3 | 2 | 2 |
| Buggy | All three | 8 | 5 | 3 | 2 |
| Clean | None | 5 | 5 | 0 | 0 |
| Clean | All three | 8 | 8 | 0 | 0 |

**Why do three failures produce two findings?** Loading checkout and checking the delivery address field both encounter the same failing `receipt.svg` request. The reporter groups those observations and keeps the shorter reproduction sequence.

## How a run works

```mermaid
flowchart LR
  UI[React workspace] --> API[Express API]
  API --> DB[(MongoDB)]
  API --> Queue[BullMQ and Redis]
  Queue --> Worker[LangGraph worker]
  Worker --> Browser[Playwright Chromium]
  Worker --> Model[Local Ollama]
  Worker --> DB
  Worker --> Files[Private evidence]
  API --> Files
  API -->|Socket.IO events| UI
```

- **Explore.** A guarded GET transport checks each origin, resolved address and redirect. Chromium renders intercepted static pages with site scripts disabled.
- **Plan.** Observed fields, page loads and explicit text requirements produce candidate checks. Qwen receives predefined descriptions and page indexes. Zod validates its ranking. Page content and owner prose stay out of the prompt.
- **Execute.** Field interactions require explicit approval. A new run matches reviewed actions against the current project scope and plan. Changed actions stay blocked. The demo checks field blur with Tab and never submits an order.
- **Verify and report.** Matching observations across retries determine which failures enter the report. JSON, HTML and PDF include reproduction steps beginning with navigation. Screenshots, action logs and eligible spec files are separate owner-authenticated downloads. GhostQA never executes generated code.
- **Recover.** MongoDB stores run state. A worker can restore a missing queued job, but an interrupted action is never automatically replayed. This avoids repeating a potentially sensitive operation following a crash.

## Verification

```sh
pnpm check:local
```

The full suite also requires `mongodump` and `mongorestore`. It runs origin-policy tests, TypeScript, ESLint, a production web build and Vitest. The browser flow uses the real API, queue, worker and local model. Other tests use controlled fixtures for failure cases, including simulated DNS ownership records. The suite exercises Redis restart recovery and restores a synthetic MongoDB snapshot into a separate database.

`pnpm check` runs a smaller set when service variables are absent. The [GitHub Actions workflow](.github/workflows/check.yml) provides MongoDB and skips the live Redis and Qwen flow.

## Scope and limitations

Use only sites you have permission to test. Localhost requires both development mode and explicit opt-in. Production mode requires an operator allowlist, account-specific grants and DNS proof for each HTTPS origin. Use public labels and synthetic data only. Requirements are stored as entered, and screenshot masking is best effort.

This version checks static HTML and selected image responses. It does not evaluate JavaScript applications, authenticated user journeys or completed form submissions. A clean report covers only the scenarios executed. Public deployment and real-domain verification remain unverified.

[Setup](SETUP.md) · [Deployment and recovery](DEPLOYMENT.md) · [Design decisions](DECISIONS.md) · [Verification history](VERIFICATION.md)
