# GhostQA · Developer 1

## Local setup

Use Node 24 or newer and pnpm 11.25.0. The workspace declares dependencies in the root and child manifests. No lockfile was generated in the offline session. Once dependencies are available, use `pnpm install --offline` with a populated pnpm store. A fresh checkout needs the declared packages, including @langchain/core and @langchain/langgraph 1.x, and the Chromium binary matching Playwright. Review and commit the generated lockfile before relying on repeatable CI.

1. Copy .env.example to .env in the root. Generate a fresh JWT_SECRET with `node -p "require('node:crypto').randomBytes(48).toString('hex')"` and save it only in .env.
2. Start local MongoDB. Redis is for the queue integration. With both images already present, `docker compose up --pull never -d` starts loopback-only services. Existing local servers work too.
3. Run `pnpm api` and `pnpm web` in separate terminals. Open the printed loopback Vite URL. Register and add a site you own. For a local demo only, both API and worker need NODE_ENV=development and ALLOW_LOCALHOST=true. Use the exact origin including port. Keep other origins empty unless authorized.
4. For inference, run a trusted local Ollama daemon on 127.0.0.1 port 11434 with cloud features disabled. Supply local GGUF qwen2.5:3b or qwen2.5:7b. Set OLLAMA_MODEL accordingly. The worker process must load the same environment as the API. No hosted fallback exists.
5. Developer 2 must mount the run routes via createApp, attach the Socket.IO server and provide the queue and guarded engine described in DECISIONS.md. The standalone API serves auth and projects only. Run controls display an error until the integration is present.

## Verification

Run `pnpm build` before browser tests. Provide TEST_MONGO_URI pointing to a disposable local MongoDB instance in the test environment. The platform test creates and drops a random test database. Set REQUIRE_GRAPH=true to require the graph test. Run `pnpm check` for strict types, lint, build and tests. Run `pnpm test` separately if the graph imports are unavailable. Without TEST_MONGO_URI the platform test skips. The graph test uses a fake Ollama response and a typed fixture engine.

The offline audit used existing cached tools and an isolated local mongod. ESLint, Vite production build, strict TypeScript excluding graph/index.ts and graph.test.ts, and 11 Vitest tests passed. The graph test skipped. Full TypeScript reported TS2307 for @langchain/langgraph and @langchain/core/runnables. A separate gemma:2b loopback request returned a validated order. Neither Qwen model, real queue/engine, production socket authorization, Compose, hosted CI nor a clean pnpm install was verified.

## Three-minute demo

- **0:00–0:45** Register, add an owned project and show exact allowed origins. Edit the requirements with a line such as `Expect text https://example.org/ :: Welcome`, using the real owned page and its documented requirement.
- **0:45–1:30** Show the ownership and metadata rejection tests. Explain the planner's fixed actions, observed locators and approval gate.
- **1:30–2:15** With Developer 2 connected, start a run and show the actual events and site map. Otherwise show the platform test and identify its run service as a fixture.
- **2:15–3:00** Open a real finding and its generated Playwright spec only if available. Otherwise run the reporter tests and explain the synthetic evidence, deduplication and HTML, JSON and PDF checks. Report only measured results.

For a dependency-free policy check on Node 24+, run `node --test tests/origins.node.ts`. See [Developer 2 handoff](HANDOFF.md) for the integration acceptance checks.
