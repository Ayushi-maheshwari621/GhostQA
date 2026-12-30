import { z } from "zod"
import { TestScenarioSchema, type SiteMap, type TestScenario } from "@ghostqa/contracts"
import type { Model } from "@ghostqa/llm"
import { scrub } from "../browser/transport"

// Explicit expectations become durable assertions. Never substitute a redaction
// marker into a test, or forward owner prose to the ranker.
export function publicLabel(value:string) {
  if (/^(?:(?:reset|forgot|change|new|confirm|current|show|hide|enter) )?password[?!]?$/i.test(value)) return true
  return scrub(value) === value && !/(?:password|passwd|passphrase|secret|token|authorization|api[-_ ]?key|bearer|cookie|credential|private[-_ ]?key|session[-_ ]?id|(?:sk-|gh[pousr]_|AKIA|eyJ)[a-z0-9_-]{5,}|access[-_ ]?key|auth[-_ ]?key|\bpin\b|\botp\b|[=:]|@|[A-Za-z_-]+\d+[A-Za-z_-]+|\d{6}|\[redacted\])/i.test(value)
}

export function filteredRequirements(instructions:string) {
  const lines = instructions.split("\n").map(line=>line.trim()).filter(line=>/^expect text /i.test(line))
  const accepted = lines.filter(line=>{
    const match = /^expect text (https?:\/\/\S+) :: (.+)$/i.exec(line)
    return match && publicLabel(match[2]) && scrub(match[1])===match[1]
  })
  return { instructions:accepted.join("\n"), omitted:lines.length-accepted.length }
}

const ranking = z.strictObject({ order: z.array(z.int().nonnegative()).max(30) })
export function grounded(input: unknown, map: SiteMap) {
  const scenario = TestScenarioSchema.parse(input)
  let page = map.pages.find(p => p.url === scenario.startUrl)
  if (!page) throw Error("Unobserved page")
  for (const item of [...scenario.steps, ...scenario.assertions]) {
    if (item.type === "navigate") {
      page = map.pages.find(p => p.url === item.url)
      if (!page) throw Error("Unobserved navigation")
    }
    if ("target" in item && !page.elements.some(({ locator: l }) => l.by === item.target.by && l.value === item.target.value && l.name === item.target.name)) throw Error("Unknown locator")
  }
  if (scenario.steps.some(s => s.type !== "navigate")) scenario.requiresApproval = true
  return scenario
}
export async function plan(map: SiteMap, instructions: string, model: Model, signal: AbortSignal) {
  const candidates: TestScenario[] = []
  for (const page of map.pages) {
    const add = (name: string, category: TestScenario["category"], steps: TestScenario["steps"], assertions: TestScenario["assertions"]) => {
      candidates.push(grounded({ id: "case-" + (candidates.length + 1), name, category, priority: 2, startUrl: page.url, steps, assertions, requiresApproval: false }, map))
    }
    add("Page loads without browser errors", "positive", [], [{ type: "noConsoleErrors" }, { type: "noFailedRequests" }])
    for (const line of instructions.split("\n").slice(0, 50)) {
      const match = /^expect text (https?:\/\/\S+) :: (.+)$/i.exec(line.trim())
      if (match && publicLabel(match[2]) && URL.canParse(match[1]) && new URL(match[1], page.url).href === new URL(page.url).href) add("Required page text", "positive", [], [{ type: "textContains", value: match[2] }])
    }
    for (const field of page.elements.filter(e => e.required && ["input", "textarea"].includes(e.type) && (!e.inputType || ["email", "text", "search", "tel", "url"].includes(e.inputType))).slice(0, 3)) {
      const target = field.locator
      add("Required field is visible", "positive", [], [{ type: "visible", target }])
      for (const value of field.inputType === "email" ? ["", "invalid-email"] : [""]) {
        add(value ? "Blur malformed email without browser errors" : "Blur empty required field without browser errors", value ? "edge" : "negative", [{ type: "fill", target, value }, { type: "press", key: "Tab" }], [{ type: "noConsoleErrors" }, { type: "noFailedRequests" }])
      }
    }
  }
  const pool = candidates.slice(0, 30)
  if (!pool.length) return []
  const { order } = await model.generate(ranking, JSON.stringify({ task: "Rank checks by importance, returning candidate indexes, most important first.", checks: pool.map((c, index) => ({ index, name: c.name, category: c.category, page: map.pages.findIndex(p => p.url === c.startUrl) })) }), signal)
  const indexes = [...new Set([...order, ...pool.keys()])].filter(i => i < pool.length)
  return indexes.map((i, rank): TestScenario => ({ ...pool[i], priority: rank < 3 ? 1 : rank < 10 ? 2 : 3 }))
}
