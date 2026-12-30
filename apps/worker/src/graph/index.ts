import { Annotation, StateGraph, START, END } from "@langchain/langgraph"
import { RunnableLambda } from "@langchain/core/runnables"
import type { RunPipeline, TestScenario } from "@ghostqa/contracts"
import { Ollama } from "@ghostqa/llm"
import { report } from "../agents/reporter"
import { stages, sequence } from "./stages"
export type { ScopedEngine, BrowserPolicy } from "./control"

const State = Annotation.Root({ index: Annotation<number>() })
export const pipelineForReview = (approved:(c:TestScenario)=>boolean):RunPipeline => async (config, engine, emit, signal) => {
  const run = stages(config, engine, emit, signal, new Ollama(), report, approved)
  const worker = RunnableLambda.from(async ({ index }: typeof State.State) => {
    await run.step(index)
    return { index: index + 1 }
  })
  const graph = new StateGraph(State)
    .addNode("supervisor", ({ index }: typeof State.State) => ({ index }))
    .addNode("stage", worker)
    .addEdge(START, "supervisor")
    .addConditionalEdges("supervisor", ({ index }: typeof State.State) => index < sequence.length ? "stage" : END)
    .addEdge("stage", "supervisor")
    .compile()
  run.event("supervisor", "started", "Run started")
  try {
    await graph.invoke({ index: 0 }, { signal, recursionLimit: 16 })
    const summary = run.finish()
    run.event("supervisor", "finished", "Run finished")
    return summary
  } catch (err) { run.event("supervisor", "error", signal.aborted ? "Cancelled" : "Run failed"); throw err }
}
export const runPipeline = pipelineForReview(() => false)
