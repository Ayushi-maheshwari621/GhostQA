# GhostQA

**[Explore the interactive replay](https://wispy-frost-e7d6.ayushimaheshwari9494.workers.dev/)** · **[Watch the two-minute walkthrough](https://raw.githubusercontent.com/Ayushi-maheshwari621/GhostQA/main/docs/GhostQA.webm)**

Compare four recorded runs without a login. To view the replay offline, [download the project ZIP](https://github.com/Ayushi-maheshwari621/GhostQA/archive/refs/heads/main.zip), extract it, and open `docs/index.html` in a browser. To run new checks with Chromium and Qwen, follow the local setup below.

GhostQA tests authorized static websites in Chromium and turns repeatable failures into bug reports. A local Qwen model ranks checks. Playwright runs them, records evidence and repeats failures three times.

**Try the same requirement on two versions of a shop.** One is missing “Reset password” and returns HTTP 500 for a receipt image. The other is a clean control. Comparing the two makes false positives visible.

[Quick start](#run-the-demo) · [Results](#demo-results) · [Architecture](#how-a-run-works) · [Verification](#verification) · [Operations](#single-host-operations)

## Run the demo

Use Node.js 24+, pnpm 11.25.0, Playwright Chromium, MongoDB (`mongod`), Redis (`redis-server` and `redis-cli`), and a running loopback Ollama service with `qwen2.5:3b` available locally. Keep cloud inference and remote tracing disabled.

From a fresh checkout with those prerequisites available, run the following from the repository root. Skip the first two commands if the locked dependencies and matching Chromium are already installed.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec playwright install chromium
pnpm demo
```

The launcher prints **Workspace**, **Buggy** and **Clean** URLs with temporary ports. It starts a private MongoDB instance, password-protected Redis, two shop fixtures, the API and a separate worker. Only the existing Ollama service is shared. No project `.env` is needed.

1. Open **Workspace** and register a temporary account.
2. Choose **Add project**. Paste the **Buggy** URL and its matching `Expect text` line from the terminal. Check the permission box, save and select **Start run**.
3. Open both findings. Compare the original screenshot with the three rechecks, inspect the read-only spec and download the PDF.
4. Under **Review skipped interactions**, inspect the field targets, select all three cases and choose **Approve selected and rerun**.
5. Repeat with the **Clean** URL and its own requirement. Compare the reports.

Save downloads before stopping the launcher with Ctrl+C. The session removes its temporary accounts and evidence on normal shutdown.

Use the exact login URL, including the port, in each expectation. The format is `Expect text <absolute URL> :: <public text>`. Use synthetic data only. Project requirements are stored as entered, and masking is best effort.

## Demo results

These results were verified locally with the supplied demo sites and Qwen 2.5 3B. Each run planned eight scenarios.

| Shop | Approved interactions | Executed | Passed | Failed | Unique findings |
| --- | --- | ---: | ---: | ---: | ---: |
| Buggy | None | 5 | 3 | 2 | 2 |
| Buggy | All three | 8 | 5 | 3 | 2 |
| Clean | None | 5 | 5 | 0 | 0 |
| Clean | One | 6 | 6 | 0 | 0 |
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
- **Plan.** Observed fields, page loads and explicit text requirements produce candidate checks. Qwen ranks up to 30 checks using predefined descriptions and page indexes. Zod validates its ranking. Page content and owner prose stay out of the prompt.
- **Execute.** Field interactions require explicit approval. A new run matches reviewed actions against the current project scope and plan. Changed actions stay blocked. The demo checks field blur with Tab and never submits an order.
- **Verify and report.** Matching observations across retries determine which failures enter the report. JSON, HTML and PDF include reproduction steps beginning with navigation. Screenshots, action logs and eligible spec files are separate owner-authenticated downloads. GhostQA never executes generated code.
- **Recover.** MongoDB stores run state. A worker can restore a missing queued job, but an interrupted action is never automatically replayed. This avoids repeating a potentially sensitive operation following a crash.

### Authorization and browser isolation

The API authenticates the account and checks project ownership. Socket.IO checks run ownership when a client joins a room. In production, the API and worker also require account-specific grants and DNS proof for every enabled origin.

The browser adapter binds the cancellation signal and origin policy before exploration. The GET transport checks destinations before connecting, pins approved addresses and repeats the check at each redirect. The Node-only origin helpers live outside the browser bundle.

### Why interactions need review

The owner selects skipped checks from a completed run. The API derives action hashes from stored scenarios. On the next run the worker checks the project scope and matches each selection to its original URL, locator, value and key. A changed action stays blocked.

The demo uses Tab to move focus away from a field. Pressing Enter can trigger a sandbox error because form submission is disabled. The field checks measure browser errors on blur and make no claim about server-side validation.

A normal run resets approval. To review another selection, reopen the original completed run in history. Sensitive findings omit replay files. The downloadable trace is a redacted JSON action log. The generated Node test uses the repository’s guarded Playwright helper and is intended for manual review.

### Code map

| Area | Responsibility |
| --- | --- |
| [Web](apps/web/src) | React workspace, timeline, scenario review and evidence viewer |
| [API](apps/api/src) | Express routes, authentication, project ownership and Socket.IO |
| [Worker](apps/worker/src) | LangGraph orchestration, Chromium sessions, BullMQ jobs and exports |
| [Contracts](packages/contracts/src) | Shared TypeScript types, Zod schemas and origin policy |
| [Local model](packages/llm/src) | Ollama requests, output validation, timeouts and bounded retries |

## Verification

```sh
pnpm check:local
```

The full suite requires `mongodump` and `mongorestore` in addition to the demo prerequisites. It uses temporary databases, dedicated ports and a private evidence directory. Keep tests separate from production services.

**Last local verification** passed 4 origin-policy tests and 29 Vitest tests across 9 files, with no skips. TypeScript, ESLint and the production web build also passed. The local environment used Node 26.8.1, pnpm 11.25.0, Redis 8.10.1, Playwright 1.66.1, LangGraph 1.8.2 and Qwen 2.5 3B.

| Test | What it verifies |
| --- | --- |
| [Live browser flow](tests/flow.test.ts) | Registration, both shops, live Qwen ranking, scoped reruns, socket events, four screenshots per finding, cancellation and authenticated exports. PDFKit checks PDF text on macOS. |
| [Browser policy](tests/browser.test.ts) | Real Chromium with fixture inference. Blocked redirects never reach the forbidden destination. Page scripts stay disabled. |
| [Queue](tests/queue.test.ts) | Cancellation, missing jobs, worker loss and admission limits. A burst of 12 requests admitted five runs and rejected seven. |
| [Runtime](tests/runtime.test.ts) | Configuration rejection, browser environment isolation and simulated DNS ownership records. |
| [Recovery](tests/production.test.ts) | Provisioning, startup, readiness, shutdown, MongoDB restore into a fresh database and authenticated retrieval of copied synthetic evidence. |

The launcher also restarts authenticated Redis with append-only persistence and verifies a waiting BullMQ job survives. The [platform](tests/platform.test.ts) and [graph](tests/graph.test.ts) tests isolate components with fixture routes or a fixture browser engine.

`pnpm check` skips service-dependent tests when their environment variables are absent. The [GitHub Actions workflow](.github/workflows/check.yml) supplies MongoDB and skips the live Redis and Qwen flow.

<details>
<summary>Development commands and separate processes</summary>

| Command | Purpose |
| --- | --- |
| `pnpm test:scope` | Run origin checks |
| `pnpm typecheck` | Check TypeScript |
| `pnpm exec vitest run tests/browser.test.ts` | Exercise static Chromium behavior |
| `pnpm build` | Build the React workspace |
| `pnpm install --offline --frozen-lockfile --ignore-scripts` | Use an already populated dependency cache |


Use a dedicated development environment with a private unused database, Redis instance, artifact folder and ports. Copy .env.example only when no .env already exists. Generate a random JWT_SECRET of at least 32 bytes, for example with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`. Set MONGO_URI and the same REDIS_URL, GHOSTQA_NAMESPACE and absolute canonical GHOSTQA_ARTIFACTS for API and worker. Use 127.0.0.1 with no DB path and match REDIS_PASSWORD to the dedicated instance. Production requires authentication. The isolated launcher sets a temporary password. Keep this development stack isolated.

For the fixed fixture ports set NODE_ENV=development, ALLOW_LOCALHOST=true and GHOSTQA_TEST_ORIGINS=http://127.0.0.1:4310,http://127.0.0.1:4311. Only use origins you control and are permitted to test. The operator list is empty by default. In separate terminals use `pnpm sites`, `pnpm api`, `pnpm worker`, `pnpm web`. These fixed defaults require available ports 4310, 4311, 4000 and 5173. The Vite proxy targets API port 4000. The matching login requirements are in [the fixture manifest](demo-websites/expected.json).

The existing Compose definition covers MongoDB and Redis only. It uses fixed default service ports and a persistent Mongo volume. Do not start it over an existing installation. On a separately provisioned system with images already cached, use `docker compose up --pull never -d`. Compose and hosted CI remain unverified.


</details>

## Scope and limitations

Test only sites you are authorized to inspect. Localhost requires development mode and explicit opt-in. The sandbox disables target JavaScript, service workers and form submissions. The transport rejects query strings, fragments and selected action-like paths. Blocked resources or script-dependent pages can produce inconclusive results.

GhostQA covers static HTML and selected image responses. It does not test authenticated journeys, completed transactions or JavaScript applications. A clean report covers only the scenarios executed. Public deployment, real-domain DNS verification, Docker Compose, sustained load and distributed failover remain unverified.

## Single-host operations

This is a restricted staging profile. Keep it on a dedicated trusted host. Do not expose MongoDB, Redis, Ollama, the worker or the Node listener publicly. Production requires authenticated loopback Redis. Use a dedicated OS identity, a private network boundary and a TLS reverse proxy that preserves Host, Origin and Socket.IO upgrades. Restrict access and rate-limit at the proxy. Keep probes internal. Obtain written authorization for each user and target before provisioning. Static GETs can still have side effects. Use non-mutating test environments only.

<details>
<summary>Configuration, account provisioning and monitoring</summary>

### Before starting

Use Node 24+, the locked workspace including tsx, existing Chromium with its sandbox enabled, MongoDB, Redis with redis-cli, and a loopback Ollama with local Qwen. Keep cloud features and tracing off. Run from the repository root. Back up MongoDB, private artifacts and Redis together, drain existing jobs and stop old workers before upgrading. Do not mix versions. Legacy rows without namespace or expiry are deliberately excluded from recovery. Review and cancel unfinished legacy runs individually. Never restore queued approvals or interrupted runs into live service without review.

Inject settings via a service manager. Avoid the development .env and use separate credentials per environment.

- Set `NODE_ENV=production`, `ALLOW_LOCALHOST=false` and `OLLAMA_MODEL=qwen2.5:3b`. Leave ambient proxies and remote tracing disabled.
- `MONGO_URI` uses mongodb://127.0.0.1:27017/ghostqa_prod with optional database credentials. Use a dedicated DB and enable authentication.
- `REDIS_URL` uses redis://127.0.0.1:6379. Configure Redis to require authentication for the default user, with appendonly yes, appendfsync everysec and maxmemory-policy noeviction. Inject a separate high-entropy `REDIS_PASSWORD` of at least 32 characters into both services and the provisioning CLI. Startup checks that anonymous PING is denied and authenticated PING succeeds.
- Use a dedicated instance and a unique lowercase `GHOSTQA_NAMESPACE` such as qa-stage-01. A namespace alone does not isolate MongoDB or artifacts.
- Set `GHOSTQA_ARTIFACTS` to a pre-created, canonical absolute directory outside the checkout, owned by the service user with mode 0700. Share this directory between the two processes. Keep it outside any web root.
- `GHOSTQA_TEST_ORIGINS` is a comma-separated list of exact authorized HTTPS origins without trailing slashes. Use DNS names only. Wildcards, IP literals and localhost are rejected. Every origin needs an account grant and DNS proof. IP and redirect guards remain independent of ownership verification.
- Optional `GHOSTQA_EVIDENCE_DAYS` (1 to 3650) expires access to new production run summaries, history, reviews and downloads from creation. Existing rows and physical data remain intact. Set an independent encrypted backup and physical deletion policy.
- Inject a high-entropy `JWT_SECRET` of at least 32 random bytes into API and provisioning only. PORT defaults to 4000. Rotating the secret invalidates tokens. Restart API processes to close existing sockets.

### Start and monitor

1. Run `pnpm check:local` in an isolated checkout before release. It builds the web bundle and exercises temporary local services. Run `pnpm build` for the release bundle.
2. Public registration is disabled. For each account, pipe a single JSON object with email and password from a trusted secret source to `node --import tsx apps/api/src/provision.ts` using the API environment. No interactive input, command-line credentials or overwrites. Check the exit status.

   To grant access, pipe JSON like `{"email":"owner@example.org","origins":["https://qa.example.org"]}` to `node --import tsx apps/api/src/provision.ts --set-origins`. This replaces the account’s entire grant list and rotates its proofs. Publish each printed value as a separate TXT record at its printed name. Keep the records in place. Both API and worker require matching records. Use an empty origins array to revoke future access and cancel active jobs separately. Remove obsolete DNS records. DNS failures block new tests.
3. Supervise `node --import tsx apps/worker/src/queue/index.ts` and `node --import tsx apps/api/src/server.ts` separately. The API serves apps/web/dist on loopback.

   `GET /livez` checks HTTP. `GET /readyz` checks MongoDB, an unpaused queue, registered BullMQ workers, local GGUF model metadata and 512 MiB free in artifact storage. A 503 should remove traffic. Monitor actual inference and browser startup separately. The Mongo-backed login budget allows 30 attempts per observed IP each minute. A reverse proxy shares this budget across its clients. Enforce per-client limits at the edge. Each owner has five atomic active-run slots.
4. Monitor queued age, failed runs, disk usage and structured events enqueue_deferred, restored_queued_job, expired_runs, reconciliation_failed and notification_unavailable. A 202 means MongoDB accepted the run. Keep its ID and poll instead of resubmitting. HTTP polling remains available during event delivery outages.
5. A worker scans every 30 seconds, up to 50 due jobs per pass. Missing queued jobs are eligible after one minute. Queue lifetime is 30 minutes. Worker execution has a 10-minute limit. Claims older than 12 minutes fail closed. Interrupted actions are never automatically replayed. Investigate failures before authorizing a fresh run.
6. Drain traffic and finish or cancel active jobs before SIGTERM. Stop both processes before rollback. Restore a matching release, DB and evidence snapshot in isolation and review pending work before enabling workers.

The bundled Compose file is for development only and does not configure production authentication. Redis now uses a named volume, append-only logging with one-second fsync and no eviction. Existing containers are unchanged. Back up any existing Redis state before changing mounts. Persistence is not a backup. Test restoration before rollout. Establish evidence retention and deletion procedures, per-user authorization policy, secret rotation, monitoring and capacity limits before broader use.

</details>

### Queue behavior and recovery

BullMQ 5.81.6 uses the run ID as its job ID. Each worker processes one job at a time. Redis notifications carry only identifiers. MongoDB keeps up to 250 events per run. Workers check cancellation every 750 ms. A cancelled waiting job stays in Redis until consumed. The queue retains up to 1,000 completed and 1,000 failed jobs.

The recovery test stops a worker during a local request. After lock expiry, the next delivery marks the interrupted run failed without sending the request again. Terminal completed and cancelled states survive redelivery.

Before rollout, rehearse recovery with an encrypted snapshot in isolation. Keep workers stopped, verify grants and artifact integrity, review pending work, and rotate signing credentials before restoring access.

## Project milestones

The first iteration paired a clean shop with a deliberately broken one to test the browser engine and origin policy. The next added authenticated run history, live events and evidence downloads. BullMQ replaced the early Redis list prototype. Later changes added action-specific approval, DNS ownership checks and recovery drills. Git history retains the earlier milestone notes.
