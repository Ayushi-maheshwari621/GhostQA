import { createRequire } from "node:module"
import { it, vi, expect } from "vitest"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import type { ScopedEngine } from "../apps/worker/src/graph/control"

const resolve = createRequire(new URL("../apps/worker/package.json", import.meta.url)).resolve
function available() {
  try { resolve("@langchain/langgraph"); resolve("@langchain/core/runnables"); return true }
  catch { return false }
}
it.skipIf(!available() && process.env.REQUIRE_GRAPH !== "true")("invokes the LangGraph supervisor with a guarded fixture engine", async () => {
  const { runPipeline } = await import("../apps/worker/src/graph")
  const dir = await mkdtemp(join(tmpdir(), "ghostqa-graph-"))
  const baseUrl = "http://127.0.0.1:5011"
  const engine: ScopedEngine = {
    withPolicy() { return this },
    async explore() { return { edges: [], pages: [{ url: baseUrl, title: "Test", visibleText: "", elements: [], consoleErrors: [], networkErrors: [] }] } },
    async execute(c) { return { scenarioId: c.id, status: "passed", failedAssertions: [], screenshots: [], consoleErrors: [], networkErrors: [], durationMs: 1 } },
    verify: vi.fn(), writeSpec: vi.fn()
  }
  vi.stubEnv("ALLOW_LOCALHOST", "true"); vi.stubEnv("NODE_ENV", "development")
  vi.stubGlobal("fetch", async (url: string) => url.endsWith("/show") ? Response.json({ details: { format: "gguf" } }) : Response.json({ message: { content: '{"order":[0]}' } }))
  try {
    const result = await runPipeline({ runId: "test", baseUrl, allowedOrigins: [baseUrl], maxPages: 1, maxDepth: 0, artifactsDir: dir, allowSensitive: false }, engine, vi.fn(), new AbortController().signal)
    expect(result.results.map(r => r.status)).toEqual(["passed"])
    expect(engine.verify).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await rm(dir, { recursive: true, force: true }) }
}, 40000)
