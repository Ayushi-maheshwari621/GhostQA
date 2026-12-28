import { it, vi, expect } from "vitest"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import type { ScopedEngine } from "../apps/worker/src/graph/control"

const live = process.env.GHOSTQA_TEST_QWEN === "1"
const mode = live ? "local qwen2.5:3b" : "fixture inference"

it("runs LangGraph with " + mode + " and a fixture BrowserEngine", async () => {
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
  vi.stubEnv("OLLAMA_MODEL", "qwen2.5:3b")
  if (!live) vi.stubGlobal("fetch", async (url: string) => url.endsWith("/show") ? Response.json({ details: { format: "gguf" } }) : Response.json({ message: { content: '{"order":[0]}' } }))
  const events: string[] = []
  try {
    const result = await runPipeline({ runId: "test", baseUrl, allowedOrigins: [baseUrl], maxPages: 1, maxDepth: 0, instructions: "Expect text " + baseUrl + "/ :: Test", artifactsDir: dir, allowSensitive: false }, engine, event => { if (event.type === "finished") events.push(event.agent) }, new AbortController().signal)
    expect(result.results.map(r => r.status)).toEqual(["passed", "passed"])
    expect(events).toEqual(["explorer", "planner", "executor", "detector", "verifier", "reporter", "supervisor"])
    expect(result.scenarios.flatMap(c => c.assertions)).toContainEqual({ type: "textContains", value: "Test" })
    expect(engine.verify).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await rm(dir, { recursive: true, force: true }) }
}, live ? 165000 : 40000)

it("fails closed before exploring when the request-policy adapter is missing", async () => {
  const { runPipeline } = await import("../apps/worker/src/graph")
  const baseUrl = "http://127.0.0.1:5011"
  const engine = { explore: vi.fn(), execute: vi.fn(), verify: vi.fn(), writeSpec: vi.fn() }
  vi.stubEnv("ALLOW_LOCALHOST", "true")
  vi.stubEnv("NODE_ENV", "development")
  try {
    await expect(runPipeline({
      runId: "no-policy", baseUrl, allowedOrigins: [baseUrl], maxPages: 1,
      maxDepth: 0, artifactsDir: "unused", allowSensitive: false
    }, engine, vi.fn(), new AbortController().signal)).rejects.toThrow("Browser request policy unavailable")
    expect(engine.explore).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllEnvs()
  }
})

it("propagates graph cancellation into the active browser policy", async () => {
  const { runPipeline } = await import("../apps/worker/src/graph")
  const controller = new AbortController()
  const baseUrl = "http://127.0.0.1:5011"
  const stopped = vi.fn()
  const engine: ScopedEngine = {
    withPolicy({ signal, authorize }) {
      return {
        ...this,
        async explore() {
          await authorize(baseUrl)
          return new Promise<never>((_, reject) => {
            signal.addEventListener("abort", () => {
              stopped()
              reject(signal.reason)
            }, { once: true })
            controller.abort(new Error("Cancelled by fixture"))
          })
        }
      }
    },
    explore: vi.fn(), execute: vi.fn(), verify: vi.fn(), writeSpec: vi.fn()
  }
  vi.stubEnv("ALLOW_LOCALHOST", "true")
  vi.stubEnv("NODE_ENV", "development")
  try {
    await expect(runPipeline({
      runId: "cancel", baseUrl, allowedOrigins: [baseUrl], maxPages: 1,
      maxDepth: 0, artifactsDir: "unused", allowSensitive: false
    }, engine, vi.fn(), controller.signal)).rejects.toThrow()
    expect(stopped).toHaveBeenCalledOnce()
    expect(engine.execute).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllEnvs()
  }
})
