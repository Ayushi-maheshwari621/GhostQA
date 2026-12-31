import { History, Details, Evidence } from "../testing/Evidence"
import { useEffect, useState } from "react"
import { z } from "zod"
import { RunEventSchema, RunSummarySchema, BugReportSchema, type Action, type RunEvent, type RunSummary, type BugReport } from "@ghostqa/contracts"
import { api } from "./api"
function describe(step: Action) {
  if (step.type === "navigate") return step.url
  if (step.type === "press") return JSON.stringify(step.key)
  const { by, value, name } = step.target
  const locator = by + " " + JSON.stringify(value) + (name === undefined ? "" : " named " + JSON.stringify(name))
  return locator + ("value" in step ? " with " + JSON.stringify(step.value) : "")
}

const runId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const run = z.object({ events: z.array(RunEventSchema).optional(), status: z.string().optional(), summary: RunSummarySchema.nullish() })
interface Socket {
  on: (key: string, fn: (data: unknown) => void) => void
  emit: (key: string, id: string) => void
  disconnect: () => void
}
declare global { interface Window { io?: (options: { auth: { token: string | null } }) => Socket } }
let script: Promise<void> | undefined
function client() {
  return script ??= new Promise<void>((resolve, reject) => {
    const tag = document.createElement("script")
    tag.src = "/socket.io/socket.io.js"
    tag.onload = () => resolve()
    tag.onerror = () => { script = undefined; reject(Error("Live updates unavailable")) }
    document.head.append(tag)
  })
}
export function Run({ project }: { project: string }) {
  const key = "run:" + project
  const [id, set] = useState(() => sessionStorage.getItem(key) ?? "")
  const [status, update] = useState("")
  const [summary, show] = useState<RunSummary>()
  const [bugs, report] = useState<BugReport[]>([])
  const [events, log] = useState<RunEvent[]>([])
  const [error, warn] = useState("")
  const [offline, live] = useState(false)
  const [busy, wait] = useState(false)
  const [retry, refresh] = useState(0)
  useEffect(() => {
    if (!id || !runId.safeParse(id).success) return
    let active = true, socket: Socket | undefined, timer: number | undefined
    const path = "runs/" + id
    async function poll() {
      try {
        const data = await api<unknown>(path)
        const result = run.parse(data)
        const completed = result.summary ?? RunSummarySchema.safeParse(data).data
        if (!active) return
        if (result.events) log(result.events.filter(e => e.runId === id))
        update(result.status ?? (completed ? "completed" : "running"))
        if (completed) { show(completed); report(completed.bugs) }
        if (completed || ["finished", "completed", "failed", "cancelled", "canceled"].includes(result.status ?? "")) {
          const raw = await api<unknown>(path + "/bugs")
          if (active) report(z.union([z.array(BugReportSchema), z.object({ bugs: z.array(BugReportSchema) }).transform(v => v.bugs)]).parse(raw))
          return
        }
        timer = window.setTimeout(poll, 2500)
      } catch { if (active) warn("Cannot read run. Check the run service and your session.") }
    }
    void poll()
    void client().then(() => {
      if (!active) return
      const connection = window.io!({ auth: { token: sessionStorage.getItem("token") } })
      socket = connection
      connection.on("connect", () => { live(false); connection.emit("run:join", id) })
      connection.on("connect_error", () => live(true))
      connection.on("run:event", raw => {
        const event = RunEventSchema.safeParse(raw).data
        if (active && event?.runId === id) log(prev => prev.some(e=>e.at===event.at && e.agent===event.agent && e.message===event.message) ? prev : [...prev.slice(-249), event])
      })
    }).catch(() => { if (active) live(true) })
    return () => { active = false; clearTimeout(timer); socket?.disconnect() }
  }, [id, retry])
  const [selection, select] = useState<string[]>([])
  const pending = summary?.scenarios.filter(c=>c.requiresApproval && !summary.results.some(r=>r.scenarioId===c.id)) ?? []
  async function action(cancel = false, approve = false) {
    wait(true); warn("")
    try {
      if (cancel) { await api("runs/" + runId.parse(id) + "/cancel", "POST"); refresh(n => n + 1) }
      else {
        const next = z.object({ runId }).parse(await api("runs", "POST", { projectId: project, review: approve ? {runId:id,cases:selection} : undefined }))
        select([]); sessionStorage.setItem(key, next.runId); set(next.runId); show(undefined); report([]); log([]); update("queued")
      }
    } catch (err) { warn(err instanceof Error ? err.message : "Run request failed") }
    finally { wait(false) }
  }
  const running = ["running", "queued", "pending", "started"].includes(status.toLowerCase())
  return <section className="run">
    <div className="tools">
    <button disabled={busy || running} onClick={() => action()}>{busy ? "Working…" : "Start run"}</button>
    {id && <button disabled={busy} className="quiet" onClick={() => action(true)} hidden={!running}>Cancel run</button>}
    </div>
    {error && <p role="alert">{error} {id && <button onClick={() => { warn(""); refresh(n => n + 1) }}>Retry</button>}</p>}
    <History project={project} id={id} status={status} pick={value=>{
      select([]); sessionStorage.setItem(key,value); set(value);update("");show(undefined);report([]);log([]);warn("")
    }}/>
    {id && <><p className="identifier">{id} · {status || "Loading…"}</p>
      {summary && <p className="totals">{summary.scenarios.length} planned · {summary.results.length} executed · {summary.results.filter(r => r.status === "failed").length} failed</p>}
      <h3>Agent timeline</h3>{offline && <p>Live feed unavailable. Checking run status over HTTP.</p>}
      {!events.length && <p>No events received yet.</p>}
      <ol className="timeline" aria-live="polite" tabIndex={0}>{events.map((e, i) => <li key={i}><time dateTime={e.at} title={e.at}>{e.at.slice(11,19)} UTC</time><small>{e.agent} / {e.type}</small><span>{e.message}</span></li>)}</ol>
      <div className="columns"><div>
      <Details key={id} id={id} events={events} summary={summary}/>
      </div><div>
      {summary && <h3>Report · {bugs.length} findings</h3>}
      {summary && !bugs.length && <p>No confirmed findings to display.</p>}
      {bugs.map(b => <details key={b.id}><summary>{b.severity} · {b.title} · {b.verdict}</summary>
        <p>{b.url}</p><h4>Reproduction steps</h4><ol className="steps">{b.reproductionSteps.map((step,i)=><li key={i}><b>{step.type}</b> {describe(step)}</li>)}</ol>
        <h4>Expected</h4><p>{b.expected}</p><h4>Observed</h4><p>{b.actual}</p>
        <Evidence id={id} bug={b}/></details>)}
      {pending.length>0 && <fieldset>
        <legend>Review skipped interactions</legend>
        <p>Select actions for one new run, including up to three failure rechecks. Changed or unchecked actions stay blocked. Form submissions remain disabled.</p>
        {pending.map(c=><label key={c.id}><input type="checkbox" checked={selection.includes(c.id)}
          onChange={e=>select(e.target.checked?[...selection,c.id]:selection.filter(x=>x!==c.id))}/>
          {c.name} · {c.startUrl}
          {c.steps.map((step,i)=><span className="step" key={i}>{i+1}. <b>{step.type}</b> {describe(step)}</span>)}</label>)}
        <button disabled={busy || !selection.length} onClick={()=>action(false,true)}>Approve selected and rerun ({selection.length})</button>
      </fieldset>}
      {summary && <details open><summary>Site map · {summary.siteMap.pages.length} pages</summary>
        {summary.siteMap.pages.map((p, i) => <div key={i}><b>{p.title}</b> {p.url}
          {summary.siteMap.edges.filter(e => e.from === p.url).map((e, j) => <div key={j}>↳ {e.to}</div>)}</div>)}
        </details>}
      </div></div>
    </>}
  </section>
}
