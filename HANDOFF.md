# Developer 2 integration checklist

The shared declarations in packages/contracts/src/index.ts are unchanged. Coordinate the engine adapter before enabling live runs.

## API and sockets

- Import createApp, requireAuth and getOwnedProject from apps/api/src/index.ts. Register the run router through createApp's callback before the final 404 handler. Attach Socket.IO to the same HTTP server. Serve its browser client at /socket.io/socket.io.js.
- Require the bearer JWT on every run endpoint. Resolve the POST body projectId through getOwnedProject(projectId, req.userId) after authentication. Reject missing or foreign projects. Derive origins, instructions, trusted artifact location, limits and approval state on the server.
- POST /api/runs returns {runId}. GET /api/runs/:id can return {status, summary}. GET /api/runs/:id/bugs returns a BugReport array. POST /api/runs/:id/cancel should return JSON or HTTP 204. Check the stored run owner on all three ID routes.
- Verify handshake auth.token with the same JWT secret, HS256, issuer ghostqa and two-hour maximum age. On every run:join, check the authenticated subject against the stored run owner before joining. Emit run:event only to the authorized room. Test a second account against the HTTP routes and socket join.

## Worker

- Call runPipeline from apps/worker/src/graph with the validated config, engine, emit function and cancellation signal. Persist the returned RunSummary. Convert queue cancellation into an abort and stop active browser contexts.
- The local ScopedEngine extension in graph/control.ts requires withPolicy({signal, authorize}). A plain BrowserEngine will fail before browsing. Bind the policy separately for each call. Do not use global mutable policy state.
- Before connecting, validate every destination including redirect hops and subresources. Connect only to a returned IP, preserving the original TLS hostname and HTTP host. Prevent a second DNS resolution from choosing a different destination. Block unmanaged transports. Confirm a blocked redirect never reaches the destination using controlled local fixtures. Checking the final URL alone is insufficient.
- Return one evidence entry per verification attempt with matching scenario IDs and recorded failed assertions. Escape all literal data in generated specs. Keep screenshots, trace and specs inside the run directory. File delivery needs an authenticated owner check.

## Acceptance checks

Run node --test tests/origins.node.ts without dependencies. With the full workspace available, follow SETUP.md and run pnpm check. Then test an owned site using both Qwen variants, including cancellation, a denied redirect, an approval-required case and a reproducible failure. Verify the generated spec independently. The fixture tests do not establish any of those production integrations.

## Local verification after dependency installation

Node 26.8.1 and pnpm 11.25.0 resolved the declared workspaces from npm with install scripts disabled. The lockfile includes @langchain/core 1.5.7, @langchain/langgraph 1.8.2 and Playwright 1.66.1. A second offline frozen install found the workspace up to date. Chromium was already cached. The earlier missing graph imports are resolved.

| Check | Observed result |
| --- | --- |
| pnpm check with an isolated loopback mongod | 4/4 Node scope checks and 14/14 Vitest tests passed across three files, no skips. Full tsc --noEmit, ESLint and Vite production build passed. |
| Graph smoke with fixture inference | All three graph tests passed, including missing-policy rejection before exploration and cancellation reaching the active fixture policy. |
| GHOSTQA_TEST_QWEN=1 pnpm exec vitest run tests/graph.test.ts --reporter=verbose | 3/3 passed on a separate run of the same graph tests. The planning case used live local qwen2.5:3b (Ollama ID 357c53fb659c, 1.9 GB). The graph emitted all six stage completions and supervisor completion. |
| Direct model client | A separate local request asking to prioritize required text over browser errors produced the Zod-validated order [1, 0], matching the explicit priority. This single example does not measure model quality. |
| Platform and reports | Real Chromium exercised the platform and isolated MongoDB. Test-only run routes and Socket.IO supplied timeline data. Reporter tests generated HTML, JSON and PDF from fixture evidence. |

The graph used a fixture BrowserEngine in both modes. Its synthetic passing results did not exercise real browsing, a failing live site, reruns or generated Playwright spec execution. Production request interception, redirect and DNS pinning, cancellation of real browser contexts, run ownership and socket authorization, BullMQ/Redis and artifact delivery still require Developer 2 integration. Domain ownership remains self-attested. Docker Compose, hosted CI and the 7B model were not tested. No stretch milestones were started.
