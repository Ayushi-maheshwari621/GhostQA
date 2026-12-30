import { RunConfigSchema, RunSummarySchema, SiteMapSchema, TestResultSchema, VerificationSchema, RunEventSchema, type BrowserEngine, type RunConfig, type Emit, type RunSummary, type RunEvent, type Verification } from "@ghostqa/contracts"
import { validateScope, authorizeUrl } from "@ghostqa/contracts/origins"
import type { Model } from "@ghostqa/llm"
import { plan } from "../agents/planner"
import { bounded, browser, PipelineError } from "./control"

export type Reporter = (summary: RunSummary, verified: Verification[], config: RunConfig, write: (id: string) => Promise<string>, signal: AbortSignal) => Promise<void>
export const sequence = ["explorer", "planner", "executor", "detector", "verifier", "reporter"] as const
export function stages(input: RunConfig, engine: BrowserEngine, emit: Emit, signal: AbortSignal, model: Model, report: Reporter, approved: (c: RunSummary["scenarios"][number]) => boolean = () => false) {
  const config = RunConfigSchema.parse(input)
  Object.freeze(config.allowedOrigins)
  Object.freeze(config)
  const summary: RunSummary = { siteMap: { pages: [], edges: [] }, scenarios: [], results: [], bugs: [] }
  const verified: Verification[] = []
  let failed: string[] = []
  function event(agent: RunEvent["agent"], type: RunEvent["type"], message: string) {
    emit({ runId: config.runId, at: new Date().toISOString(), agent, type, message })
  }
  const call = <T>(fn: (e: BrowserEngine, send: Emit) => Promise<T>) => bounded(signal, 90000, s => fn(browser(engine, config, s), raw => {
    if (!s.aborted) emit(RunEventSchema.parse({ ...raw, runId: config.runId }))
  }))
  const scenario = (id: string) => summary.scenarios.find(c => c.id === id)!
  const actions = {
    async explorer() {
      await bounded(signal, 10000, () => validateScope(config.baseUrl, config.allowedOrigins))
      const map = SiteMapSchema.parse(await call((e, send) => e.explore(config, send)))
      if (map.pages.length > config.maxPages || map.edges.length > 2000) throw new PipelineError("Exploration limit exceeded")
      const urls = new Set([...map.pages.map(p => p.url), ...map.edges.flatMap(e => [e.from, e.to])])
      await bounded(signal, 15000, async s => { for (const url of urls) { s.throwIfAborted(); await authorizeUrl(url, config.allowedOrigins) } })
      summary.siteMap = map
    },
    async planner() { summary.scenarios = await bounded(signal, 125000, s => plan(summary.siteMap, config.instructions ?? "", model, s)) },
    async executor() {
      for (const c of summary.scenarios) {
        signal.throwIfAborted()
        if (c.requiresApproval && (!config.allowSensitive || !approved(c))) { event("executor", "progress", "Skipped pending approval: " + c.id); continue }
        if (c.requiresApproval) event("executor","progress","Approved interaction: "+c.id)
        const result = TestResultSchema.parse(await call((e, send) => e.execute(structuredClone(c), config, send)))
        if (result.scenarioId !== c.id) throw new PipelineError("Mismatched result")
        summary.results.push(result)
        event("executor", "progress", c.id + " " + result.status)
      }
    },
    async detector() { failed = summary.results.filter(r => r.status === "failed").map(r => r.scenarioId); event("detector", "progress", failed.length + " failures") },
    async verifier() {
      for (const id of failed) {
        const result = VerificationSchema.parse(await call((e, send) => e.verify(structuredClone(scenario(id)), config, send)))
        if (result.scenarioId !== id || result.evidence.some(r => r.scenarioId !== id)) throw new PipelineError("Mismatched verification")
        verified.push(result)
      }
    },
    async reporter() { await report(summary, verified, config, id => call(e => e.writeSpec(structuredClone(scenario(id)), config)), signal) }
  }
  return {
    event, async step(index: number) {
      signal.throwIfAborted()
      const agent = sequence[index]
      if (!agent) throw new PipelineError("Stage limit exceeded")
      event(agent, "started", "Started")
      try { await actions[agent](); signal.throwIfAborted(); event(agent, "finished", "Finished") }
      catch (err) { event(agent, "error", signal.aborted ? "Cancelled" : "Stage failed"); throw err }
    }, finish() { signal.throwIfAborted(); return RunSummarySchema.parse(summary) }
  }
}
