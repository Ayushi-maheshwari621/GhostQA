export type Locator = { by: "testId" | "role" | "label" | "placeholder" | "text" | "css"; value: string; name?: string };
export interface PageElement { id: string; type: "link" | "button" | "input" | "select" | "textarea" | "checkbox" | "radio" | "other"; label: string; locator: Locator; inputType?: string; required?: boolean; href?: string }
export interface NetworkError { url: string; method: string; status?: number; error?: string }
export interface PageState { url: string; title: string; visibleText: string; elements: PageElement[]; consoleErrors: string[]; networkErrors: NetworkError[]; screenshotPath?: string }
export interface SiteMap { pages: PageState[]; edges: { from: string; to: string }[] }
export type Action =
  | { type: "navigate"; url: string }
  | { type: "click"; target: Locator }
  | { type: "fill"; target: Locator; value: string }
  | { type: "select"; target: Locator; value: string }
  | { type: "press"; key: string };
export type Assertion =
  | { type: "urlContains"; value: string }
  | { type: "textContains"; value: string }
  | { type: "visible"; target: Locator }
  | { type: "hidden"; target: Locator }
  | { type: "noConsoleErrors" }
  | { type: "noFailedRequests" };
export interface RunConfig { runId: string; baseUrl: string; allowedOrigins: string[]; maxPages: number; maxDepth: number; instructions?: string; artifactsDir: string; allowSensitive: boolean }
export interface TestScenario { id: string; name: string; category: "positive" | "negative" | "edge"; priority: 1 | 2 | 3; startUrl: string; steps: Action[]; assertions: Assertion[]; requiresApproval: boolean }
export interface TestResult { scenarioId: string; status: "passed" | "failed" | "inconclusive"; failedAssertions: { assertion: Assertion; actual: string }[]; consoleErrors: string[]; networkErrors: NetworkError[]; screenshots: string[]; tracePath?: string; durationMs: number }
export interface Verification { scenarioId: string; attempts: number; failures: number; verdict: "reproduced" | "intermittent" | "unconfirmed"; evidence: TestResult[] }
export interface BugReport { id: string; runId: string; scenarioId: string; title: string; severity: "low" | "medium" | "high" | "critical"; category: string; url: string; reproductionSteps: Action[]; expected: string; actual: string; verdict: Verification["verdict"]; screenshots: string[]; specPath?: string }
export interface RunEvent { runId: string; at: string; agent: "supervisor" | "explorer" | "planner" | "executor" | "detector" | "verifier" | "reporter"; type: "started" | "progress" | "finished" | "error"; message: string; data?: unknown }
export type Emit = (event: RunEvent) => void;
export interface RunSummary { siteMap: SiteMap; scenarios: TestScenario[]; results: TestResult[]; bugs: BugReport[] }
// Browser operations available to the pipeline.
export interface BrowserEngine {
  explore(config: RunConfig, emit: Emit): Promise<SiteMap>;
  execute(scenario: TestScenario, config: RunConfig, emit: Emit): Promise<TestResult>;
  verify(scenario: TestScenario, config: RunConfig, emit: Emit): Promise<Verification>;
  writeSpec(scenario: TestScenario, config: RunConfig): Promise<string>;
}
// Entry point for a cancellable test run.
export type RunPipeline = (config: RunConfig, engine: BrowserEngine, emit: Emit, signal: AbortSignal) => Promise<RunSummary>;
export * from "./schemas"
