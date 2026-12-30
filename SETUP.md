# Running the integrated local workspace

## Already provisioned machine

Use the project root. No dependency changes are needed for the local Redis demo. Tested with Node 26.8.1, pnpm 11.25.0, the locked workspace dependencies, the existing Playwright Chromium binary, mongod, redis-server 8.10.1, redis-cli and the existing loopback Ollama service with qwen2.5:3b. Node 24+ is recommended. The launcher expects the executables on PATH. Keep Ollama cloud features and third-party tracing disabled.

```sh
pnpm demo
```

The launcher builds the web UI, starts its own loopback MongoDB, Redis, static fixtures, API with Socket.IO and separate worker on temporary ports, and prints three URLs. Use the printed workspace rather than a previously running Vite tab. It creates a random JWT secret and restricts testing to that session's two fixture origins. The user’s .env, MongoDB, Redis and running web/API processes are not used. The local Ollama service is shared. Stop with Ctrl+C to discard this session's temporary directory. An ungraceful process kill may leave temporary files.

Use the matching URL and requirement from the terminal. The planted defects are a missing Reset password phrase on the login page and a receipt image returning HTTP 500 on checkout. No credentials, purchases or real transactions are required.

## Verification

```sh
pnpm check:local
```

This command uses fresh service ports, temporary databases and a private evidence directory. It runs pnpm check with TEST_MONGO_URI, TEST_REDIS_URL and GHOSTQA_TEST_QWEN=1. Tests include real Chromium, Redis, MongoDB, LangGraph and Qwen. Ordinary pnpm check without these settings skips platform, run-ownership, queue and full-flow tests, and uses fixture inference for the graph smoke test. CI supplies MongoDB but does not provision Qwen or Redis.

Useful targeted commands are `pnpm test:scope`, `pnpm typecheck`, `pnpm exec vitest run tests/browser.test.ts` and `pnpm build`. The committed lockfile is for the existing workspace only. A fresh checkout needs matching dependencies and a compatible Playwright browser.

## Optional separate processes

Use a dedicated development environment with a private unused database, Redis instance, artifact folder and ports. Copy .env.example only when no .env already exists. Generate a random JWT_SECRET of at least 32 bytes, for example with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`. Set MONGO_URI and the same REDIS_URL, GHOSTQA_NAMESPACE and absolute canonical GHOSTQA_ARTIFACTS for API and worker. Use 127.0.0.1 with no DB path and match REDIS_PASSWORD to the dedicated instance. Production requires authentication. The isolated launcher sets a temporary password. Keep this development stack isolated.

For the fixed fixture ports set NODE_ENV=development, ALLOW_LOCALHOST=true and GHOSTQA_TEST_ORIGINS=http://127.0.0.1:4310,http://127.0.0.1:4311. Only use origins you control and are permitted to test. The operator list is empty by default. In separate terminals use `pnpm sites`, `pnpm api`, `pnpm worker`, `pnpm web`. These fixed defaults require available ports 4310, 4311, 4000 and 5173. The Vite proxy targets API port 4000. The matching login requirements are in demo-websites/expected.json. For the current machine prefer pnpm demo to avoid port conflicts.

The existing Compose definition covers MongoDB and Redis only. It uses fixed default service ports and a persistent Mongo volume. Do not start it over an existing installation. On a separately provisioned system with images already cached, use `docker compose up --pull never -d`. Compose and hosted CI remain unverified.

## BullMQ and Redis

The worker package declares bullmq ^5.81.6. The pnpm lockfile resolves 5.81.6 from the npm registry (https://registry.npmjs.org/). It is installed here. No optional queue switch or Redis-list fallback remains. In a fully cached environment, the reproducible install command is `pnpm install --offline --frozen-lockfile --ignore-scripts`. A fresh machine without cached packages requires provisioning separately.

The API and worker must share MONGO_URI, REDIS_URL, GHOSTQA_NAMESPACE, GHOSTQA_TEST_ORIGINS and the private canonical GHOSTQA_ARTIFACTS path. GHOSTQA_NAMESPACE must contain lowercase letters, digits or hyphens only. Jobs use BullMQ. The existing redis-cli executable handles ID-only notifications. MongoDB is authoritative for ownership, status and report details. The isolated demo supplies all settings automatically.

Run `pnpm check:local` with mongodump and mongorestore installed to exercise the real queue and recovery drill. The queue test starts its own workers, stops them gracefully and force-terminates one of its own workers to test lock expiry. Allow time for BullMQ's stalled-job check. Do not point the tests at a production database or Redis server.
