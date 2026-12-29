import {useState,useEffect} from "react"
import {z} from "zod"
import type {RunSummary,RunEvent,BugReport} from "@ghostqa/contracts"
import {api,artifact} from "../platform/api"

const history=z.array(z.object({runId:z.string().regex(/^[a-f0-9]{24}$/),status:z.string(),at:z.string()}))
export function History({project,id,status,pick}:{project:string,id:string,status:string,pick:(id:string)=>void}){
 const [rows,set]=useState<z.infer<typeof history>>([])
 const [notice,note]=useState("Loading history…")
 useEffect(()=>{
  let active=true
  api("runs?projectId="+encodeURIComponent(project)).then(raw=>{
    if(active){const data=history.parse(raw);set(data);note(data.length?"":"No runs yet.")}
  }).catch(()=>{if(active)note("History unavailable.")})
  return ()=>{active=false}
 },[project,id,status])
 return <details><summary>Run history · {rows.length}</summary>
 {notice&&<p>{notice}</p>}
 {rows.map(r=><button key={r.runId} className="quiet" disabled={id===r.runId}
 onClick={()=>pick(r.runId)}>{new Date(r.at).toLocaleString()} · {r.status}</button>)}</details>
}
function File({id,name,label}:{id:string,name:string,label:string}){
 const [notice,note]=useState("")
 const [source,show]=useState("")
 async function load(view:boolean){
   note("Loading…")
   try{
     const file=await artifact(id,name)
     if(view)show(await file.text())
     else{
       const url=URL.createObjectURL(file)
       const a=document.createElement("a")
       a.download=name;a.href=url;a.click()
       window.setTimeout(()=>URL.revokeObjectURL(url),15000)
     }
     note("")
   }catch{note("File unavailable")}
 }
 return <>{name.endsWith(".spec.ts")&&<button onClick={()=>source?show(""):load(true)}>{source?"Close spec":"View spec"}</button>}
 <button className="quiet" onClick={()=>load(false)}>Download {label}</button>
 {notice&&<span role="status">{notice}</span>}
 {source&&<pre className="overflow-auto rounded-lg bg-slate-950 p-4 text-sm">{source}</pre>}</>
}
function Image({id,name}:{id:string,name:string}){
 const [src,set]=useState("")
 const [error,warn]=useState(false)
 useEffect(()=>{
   const control=new AbortController()
   let object=""
   artifact(id,name,control.signal).then(file=>{
    if(control.signal.aborted)return
    if(file.type!=="image/png")throw Error()
    object=URL.createObjectURL(file);set(object)
   }).catch(()=>{if(!control.signal.aborted)warn(true)})
   return ()=>{control.abort();if(object)URL.revokeObjectURL(object)}
 },[id,name])
 return src?<figure><img className="rounded-lg" src={src} alt="Masked browser evidence"/><File id={id} name={name} label="image"/></figure>:<p>{error?"Screenshot unavailable":"Loading image…"}</p>
}
export function Evidence({id,bug}:{id:string,bug:BugReport}){
 return <><div className="grid gap-3 sm:grid-cols-2">{bug.screenshots.map(name=><Image key={name} id={id} name={name}/>)}</div>
 {bug.specPath&&<File id={id} name={bug.specPath} label="spec"/>}</>
}
export function Details({id,events,summary}:{id:string,events:RunEvent[],summary?:RunSummary}){
 const shot=events.map(e=>z.object({screenshot:z.string()}).safeParse(e.data).data?.screenshot).filter(Boolean).at(-1)??summary?.siteMap.pages.at(-1)?.screenshotPath
 return <>
 {shot&&<details open className="max-w-lg"><summary>Latest page · sensitive values masked</summary><Image key={shot} id={id} name={shot}/></details>}
 {summary&&<>
 <details open><summary>Scenarios · {summary.scenarios.length}</summary>
 {summary.scenarios.map(c=>{
  const r=summary.results.find(test=>test.scenarioId===c.id)
  return <div className="my-2 border-b border-slate-700 py-2" key={c.id}>
    <small>{r?.status??(c.requiresApproval?"Approval required":"Skipped")}</small> · {c.name}
    <div className="text-sm text-slate-400">{c.startUrl}</div>
    {r?.tracePath&&<File id={id} name={r.tracePath} label="trace"/>}
  </div>
 })}</details>
 {["json","html","pdf"].map(ext=><File key={ext} id={id} name={"report."+ext} label={ext.toUpperCase()}/>)}
 </>}
 </>
}
