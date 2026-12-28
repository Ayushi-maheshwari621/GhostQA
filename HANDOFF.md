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
