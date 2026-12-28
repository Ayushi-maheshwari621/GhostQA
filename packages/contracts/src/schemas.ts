import { z } from "zod"
import type * as C from "./index"
const s = z.string(), list = z.array(s), bool = z.boolean(), n = z.number(), url = z.url({ protocol: /^https?$/ })
export const LocatorSchema = z.strictObject({ by: z.enum(["testId", "role", "label", "placeholder", "text", "css"]), value: s.min(1), name: s.optional() }) satisfies z.ZodType<C.Locator>
const target = LocatorSchema
export const PageElementSchema = z.strictObject({ id: s, type: z.enum(["link", "button", "input", "select", "textarea", "checkbox", "radio", "other"]), label: s, locator: target, inputType: s.optional(), required: bool.optional(), href: s.optional() }) satisfies z.ZodType<C.PageElement>
export const NetworkErrorSchema = z.strictObject({ url: s, method: s, status: n.optional(), error: s.optional() }) satisfies z.ZodType<C.NetworkError>
const errors = { consoleErrors: list, networkErrors: z.array(NetworkErrorSchema) }
export const PageStateSchema = z.strictObject({ url, title: s, visibleText: s, elements: z.array(PageElementSchema), ...errors, screenshotPath: s.optional() }) satisfies z.ZodType<C.PageState>
export const SiteMapSchema = z.strictObject({ pages: z.array(PageStateSchema), edges: z.array(z.strictObject({ from: s, to: s })) }) satisfies z.ZodType<C.SiteMap>
const literal = z.literal
export const ActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: literal("navigate"), url }), z.strictObject({ type: literal("click"), target }),
  z.strictObject({ type: literal("fill"), target, value: s }), z.strictObject({ type: literal("select"), target, value: s }), z.strictObject({ type: literal("press"), key: s })
]) satisfies z.ZodType<C.Action>
export const AssertionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: literal("urlContains"), value: s }), z.strictObject({ type: literal("textContains"), value: s }),
  z.strictObject({ type: literal("visible"), target }), z.strictObject({ type: literal("hidden"), target }),
  z.strictObject({ type: literal("noConsoleErrors") }), z.strictObject({ type: literal("noFailedRequests") })
]) satisfies z.ZodType<C.Assertion>
export const RunConfigSchema = z.strictObject({ runId: s.min(1), baseUrl: url, allowedOrigins: z.array(url).nonempty(), maxPages: z.int().min(1).max(50), maxDepth: z.int().min(0).max(8), instructions: s.max(4000).optional(), artifactsDir: s.min(1), allowSensitive: bool }) satisfies z.ZodType<C.RunConfig>
export const TestScenarioSchema = z.strictObject({ id: s.min(1), name: s.min(1), category: z.enum(["positive", "negative", "edge"]), priority: z.union([literal(1), literal(2), literal(3)]), startUrl: url, steps: z.array(ActionSchema).max(20), assertions: z.array(AssertionSchema).min(1).max(10), requiresApproval: bool }) satisfies z.ZodType<C.TestScenario>
export const TestResultSchema = z.strictObject({ scenarioId: s, status: z.enum(["passed", "failed", "inconclusive"]), failedAssertions: z.array(z.strictObject({ assertion: AssertionSchema, actual: s })), ...errors, screenshots: list, tracePath: s.optional(), durationMs: n.nonnegative() }) satisfies z.ZodType<C.TestResult>
const verdict = z.enum(["reproduced", "intermittent", "unconfirmed"])
export const VerificationSchema = z.strictObject({ scenarioId: s, attempts: z.int().nonnegative(), failures: z.int().nonnegative(), verdict, evidence: z.array(TestResultSchema) }) satisfies z.ZodType<C.Verification>
export const BugReportSchema = z.strictObject({ id: s, runId: s, scenarioId: s, title: s, severity: z.enum(["low", "medium", "high", "critical"]), category: s, url, reproductionSteps: z.array(ActionSchema), expected: s, actual: s, verdict, screenshots: list, specPath: s.optional() }) satisfies z.ZodType<C.BugReport>
export const RunEventSchema = z.strictObject({ runId: s, at: s, agent: z.enum(["supervisor", "explorer", "planner", "executor", "detector", "verifier", "reporter"]), type: z.enum(["started", "progress", "finished", "error"]), message: s, data: z.unknown().optional() }) satisfies z.ZodType<C.RunEvent>
export const RunSummarySchema = z.strictObject({ siteMap: SiteMapSchema, scenarios: z.array(TestScenarioSchema), results: z.array(TestResultSchema), bugs: z.array(BugReportSchema) }) satisfies z.ZodType<C.RunSummary>
