import { authorizeUrl } from "@ghostqa/contracts/origins"
import type { BrowserEngine, RunConfig } from "@ghostqa/contracts"

export type BrowserPolicy = {
  signal: AbortSignal
  authorize: (url: string) => Promise<string[]>
}
export type ScopedEngine = BrowserEngine & {
  // Bind before creating any context. The engine must pin connections to
  // authorized addresses and apply the policy to each hop and subrequest.
  withPolicy: (policy: BrowserPolicy) => BrowserEngine
}
export class PipelineError extends Error { }
export async function bounded<T>(signal: AbortSignal, ms: number, fn: (s: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const child = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(ms)])
  child.throwIfAborted()
  let stop: () => void = () => { }
  const abort = new Promise<never>((_, reject) => {
    stop = () => reject(child.reason)
    child.addEventListener("abort", stop, { once: true })
  })
  try { return await Promise.race([abort, fn(child)]) }
  finally { child.removeEventListener("abort", stop); controller.abort() }
}
export function browser(engine: BrowserEngine, config: RunConfig, signal: AbortSignal) {
  if (!("withPolicy" in engine) || typeof engine.withPolicy !== "function") throw new PipelineError("Browser request policy unavailable")
  return (engine as ScopedEngine).withPolicy({
    signal, authorize: async url => {
      signal.throwIfAborted()
      const ips = await authorizeUrl(url, config.allowedOrigins)
      signal.throwIfAborted()
      return ips
    }
  })
}
