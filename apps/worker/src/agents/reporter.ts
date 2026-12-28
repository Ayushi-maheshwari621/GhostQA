import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { chromium } from "playwright"
import { BugReportSchema, type BugReport } from "@ghostqa/contracts"
import { bounded } from "../graph/control"
import type { Reporter } from "../graph/stages"

function escapeText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}
export function html(bugs: BugReport[]) {
  return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>GhostQA report</title><style>body{font:16px system-ui;max-width:900px;margin:3em auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}article{border-top:1px solid #999}</style><h1>GhostQA · ' + bugs.length + ' confirmed findings</h1>' + bugs.map(b => '<article><h2>' + escapeText(b.title) + '</h2><pre>' + escapeText(JSON.stringify(b, null, 2)) + '</pre></article>').join("")
}
export async function exportReports(bugs: BugReport[], dir: string, signal: AbortSignal) {
  signal.throwIfAborted()
  await mkdir(dir, { recursive: true })
  const markup = html(bugs)
  await writeFile(join(dir, "report.json"), JSON.stringify(bugs, null, 2), { signal })
  await writeFile(join(dir, "report.html"), markup, { signal })
  await bounded(signal, 30000, async s => {
    const browser = await chromium.launch({ timeout: 12000 })
    const close = () => { void browser.close().catch(() => undefined) }
    s.addEventListener("abort", close, { once: true })
    try {
      s.throwIfAborted()
      const page = await browser.newPage({ javaScriptEnabled: false, offline: true })
      await page.setContent(markup, { timeout: 10000 })
      const pdf = await page.pdf({ format: "A4" })
      await writeFile(join(dir, "report.pdf"), pdf, { signal: s })
    } finally { s.removeEventListener("abort", close); await browser.close() }
  })
}
export const report: Reporter = async (summary, verified, config, write, signal) => {
  const seen = new Set<string>()
  for (const v of verified) {
    signal.throwIfAborted()
    const c = summary.scenarios.find(x => x.id === v.scenarioId)
    const original = summary.results.find(x => x.scenarioId === v.scenarioId && x.status === "failed")
    const failures = v.evidence.filter(e => e.status === "failed" && e.scenarioId === v.scenarioId)
    if (v.attempts !== v.evidence.length || v.evidence.some(e => e.scenarioId !== v.scenarioId)) continue
    if (!c || !original || v.verdict === "unconfirmed" || !failures.length || failures.length !== v.failures || v.failures > v.attempts) continue
    if (v.verdict === "reproduced" && v.attempts !== v.failures) continue
    if (v.verdict === "intermittent" && (!v.evidence.some(e => e.status === "passed") || v.failures === v.attempts)) continue
    let specPath: string | undefined
    for (const issue of original.failedAssertions) {
      const expected = JSON.stringify(issue.assertion)
      if (!c.assertions.some(a => JSON.stringify(a) === expected)) continue
      const matches = failures.filter(f => f.failedAssertions.some(a => JSON.stringify(a.assertion) === expected))
      if (!matches.length || v.verdict === "reproduced" && matches.length !== failures.length) continue
      const id = createHash("sha256").update(JSON.stringify([config.runId, c.startUrl, c.steps, expected, issue.actual])).digest("hex")
      if (seen.has(id)) continue
      seen.add(id)
      specPath ??= await write(c.id)
      summary.bugs.push(BugReportSchema.parse({ id, runId: config.runId, scenarioId: c.id, title: c.name + " · " + issue.assertion.type, severity: v.verdict === "reproduced" ? "medium" : "low", category: c.category, url: c.startUrl, reproductionSteps: c.steps, expected, actual: issue.actual, verdict: v.verdict, screenshots: [...new Set([original, ...matches].flatMap(e => e.screenshots))], specPath }))
    }
  }
  await exportReports(summary.bugs, config.artifactsDir, signal)
}
