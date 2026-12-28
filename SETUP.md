# GhostQA · Developer 1

## Local setup

Use Node 24 or newer and pnpm 11.25.0. Run `pnpm install --frozen-lockfile --ignore-scripts` from the root. A matching Playwright Chromium binary must already be available for the platform test and PDF export. With a populated pnpm store you can add `--offline`.

1. Copy .env.example to .env in the root. Generate a fresh JWT_SECRET with `node -p "require('node:crypto').randomBytes(48).toString('hex')"` and save it only in .env.
2. Start local MongoDB. Redis is for the queue integration. With both images already present, `docker compose up --pull never -d` starts loopback-only services. Existing local servers work too.
3. Run `pnpm api` and `pnpm web` in separate terminals. Open the printed loopback Vite URL. Register and add a site you own. For a local demo only, both API and worker need NODE_ENV=development and ALLOW_LOCALHOST=true. Use the exact origin including port. Keep other origins empty unless authorized.
4. For inference, run a trusted local Ollama daemon on 127.0.0.1 port 11434 with cloud features disabled. Supply local GGUF qwen2.5:3b or qwen2.5:7b. Set OLLAMA_MODEL accordingly. The worker process must load the same environment as the API. No hosted fallback exists.
5. Developer 2 must mount the run routes via createApp, attach the Socket.IO server and provide the queue and guarded engine described in DECISIONS.md. The standalone API serves auth and projects only. Run controls display an error until the integration is present.

## Verification

Run `pnpm build` before standalone browser tests. Set TEST_MONGO_URI to a disposable loopback MongoDB instance in the test environment. The platform test creates and drops a random database. Without TEST_MONGO_URI the platform test skips. Run `pnpm check` for URL policy tests, full strict types, lint, build and Vitest. The graph test requires LangGraph and uses fixture inference by default.

For live inference, set GHOSTQA_TEST_QWEN=1 in the test environment and run `pnpm exec vitest run tests/graph.test.ts --reporter=verbose`. This selects local qwen2.5:3b. The BrowserEngine is a fixture in both modes. See [the handoff](HANDOFF.md) for measured results and outstanding integration work.

## Three-minute demo

- **0:00–0:45** Register, add an owned project and show exact allowed origins. Edit the requirements with a line such as `Expect text https://example.org/ :: Welcome`, using the real owned page and its documented requirement.
- **0:45–1:30** Show the ownership and metadata rejection tests. Explain the planner's fixed actions, observed locators and approval gate.
- **1:30–2:15** With Developer 2 connected, start a run and show the actual events and site map. Otherwise show the platform test and identify its run service as a fixture.
- **2:15–3:00** Open a real finding and its generated Playwright spec only if available. Otherwise run the reporter tests and explain the synthetic evidence, deduplication and HTML, JSON and PDF checks. Report only measured results.

For a dependency-free policy check on Node 24+, run `node --test tests/origins.node.ts`. See [Developer 2 handoff](HANDOFF.md) for the integration acceptance checks.
