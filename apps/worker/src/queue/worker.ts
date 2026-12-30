import {permitted} from "../../../ownership"
import {filteredRequirements} from "../agents/planner"
import mongoose from "mongoose"
import {RunEventSchema,type RunEvent} from "@ghostqa/contracts"
import {getOwnedProject} from "../../../api/src/index"
import {pipelineForReview} from "../graph"
import {createBrowserEngine} from "../browser"
import {scrub} from "../browser/transport"
import {Runs,namespace,runDir,scopeKey,actionKey} from "./store"
import {type Outcome,consume,reconcile,publish,subscribe} from "./transport"

export async function work(key:string,shutdown:AbortSignal):Promise<Outcome>{
 const job=await Runs.findOneAndUpdate({_id:key,namespace,status:"queued",expiresAt:{$gt:new Date()}},{$set:{status:"running",claimedAt:new Date()}},{returnDocument:"after"})
 if(!job){
   const row=await Runs.findById(key,"status").lean()
   if(row?.status==="cancelled"||row?.status==="completed")return row.status
   throw Error("Run not claimable")
 }
 const cancel=new AbortController()
 const signal=AbortSignal.any([cancel.signal,shutdown,AbortSignal.timeout(600000)])
 const stop=subscribe("cancel",id=>{if(key===id)cancel.abort()})
 const poll=setInterval(()=>{
  void Runs.exists({_id:key,status:"running"}).then(active=>{if(!active)cancel.abort()}).catch(()=>cancel.abort())
 },750)
 let pending=Promise.resolve()
 const emit=(event:RunEvent)=>{
   const safe=RunEventSchema.parse({...event,runId:key,message:scrub(event.message)})
   pending=pending.then(async()=>{
    const saved=await Runs.updateOne({_id:key,status:"running"},{$push:{events:{$each:[safe],$slice:-250}}})
    if(saved.modifiedCount)await publish("event",key).catch(()=>console.warn(JSON.stringify({event:"notification_unavailable"})))
   }).catch(()=>{cancel.abort()})
 }
 try{
  const project=await getOwnedProject(job.projectId,job.owner)
  if(!project || !await permitted(job.owner,project.allowedOrigins))throw Error("Project no longer available")
  const artifactsDir=await runDir(key,true)
  if(job.scope!==scopeKey(project))throw Error("Project changed")
  const approved=new Set(job.approvedActions)
  const runPipeline=pipelineForReview(c=>approved.delete(actionKey(c)))
  const {instructions,omitted}=filteredRequirements(project.instructions)
  if(omitted)emit({agent:"planner",runId:key,type:"progress",at:new Date().toISOString(),message:omitted+" unsafe or malformed text requirements omitted"})
  const summary=await runPipeline({
   runId:key,baseUrl:project.baseUrl,allowedOrigins:project.allowedOrigins,
   instructions,artifactsDir,maxPages:8,maxDepth:2,allowSensitive:approved.size>0
  },createBrowserEngine(),emit,signal)
  await pending
  signal.throwIfAborted()
  // Exclude arbitrary page text from durable records.
  for(const page of summary.siteMap.pages)page.visibleText=""
  const saved=await Runs.updateOne({_id:key,status:"running"},{$set:{status:"completed",summary}})
  if(!saved.modifiedCount)throw Error("Run stopped")
  return "completed"
 }catch{
  await pending
  const updated=await Runs.updateOne({_id:key,status:"running"},{$set:{status:"failed"}})
  if(!updated.modifiedCount&&await Runs.exists({_id:key,status:"cancelled"}))return "cancelled"
  throw Error("Pipeline failed")
 }finally{clearInterval(poll);stop()}
}
export async function worker(signal:AbortSignal){
 await mongoose.connect(process.env.MONGO_URI??"mongodb://127.0.0.1:27017/ghostqa",{serverSelectionTimeoutMS:5000})
 let current:Promise<void>|undefined
 const sweep=()=>{
   if(!current&&!signal.aborted)current=reconcile().catch(()=>{
     console.error(JSON.stringify({event:"reconciliation_failed"}))
   }).finally(()=>{current=undefined})
 }
 const timer=setInterval(sweep,30_000)
 try{
   await Runs.init()
   sweep()
   await consume(key=>work(key,signal),signal)
 }finally{clearInterval(timer);await current;await mongoose.disconnect()}
}
