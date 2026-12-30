import {permitted} from "../../../ownership"
import { Router } from "express"
import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import {validateScope} from "@ghostqa/contracts/origins"
import {requireAuth,getOwnedProject} from "../index"
import {RunSummarySchema} from "@ghostqa/contracts"
import {accessible,reserveRun,Runs,id,runDir,scopeKey,actionKey} from "../../../worker/src/queue/store"
import {enqueue,publish} from "../../../worker/src/queue/transport"
import {safeUrl} from "../../../worker/src/browser/transport"

const input=z.strictObject({projectId:id})
export const routes=Router()
routes.use(requireAuth)
routes.post("/",async(req,res)=>{
 const {projectId,review}=input.extend({review:z.strictObject({
   runId:id,cases:z.array(z.string().regex(/^case-[1-9][0-9]?$/)).min(1).max(30)
 }).optional()}).parse(req.body)
 const project=await getOwnedProject(projectId,req.userId!)
 if(!project){res.sendStatus(404);return}
 if(!await permitted(req.userId!,project.allowedOrigins)){
   res.status(403).json({error:"Origin grant or DNS verification missing"});return
 }
 try{safeUrl(project.baseUrl);await validateScope(project.baseUrl,project.allowedOrigins)}
 catch{res.status(400).json({error:"Unsafe run scope"});return}
 const scope=scopeKey(project)
 const approvedActions:string[]=[]
 if(review){
   const prior=await Runs.findOne({_id:review.runId,projectId,...accessible(req.userId!),status:"completed",scope},"summary").lean()
   if(!prior){res.status(409).json({error:"Review unavailable or project changed. Start a new run."});return}
   const {scenarios,results}=RunSummarySchema.parse(prior.summary)
   for(const key of new Set(review.cases)){
     const c=scenarios.find(s=>s.id===key)
     if(!c?.requiresApproval||results.some(r=>r.scenarioId===key)){
       res.status(400).json({error:"Only pending interactions may be approved"});return
     }
     approvedActions.push(actionKey(c))
   }
 }
 const run=await reserveRun({projectId,owner:req.userId!,scope,approvedActions})
 if(!run){
   res.status(429).json({error:"Too many active runs. Wait or cancel an existing run."});return
 }
 try{await enqueue(run.id)}
 catch{
   // Mongo has accepted the request. Return its ID even on an ambiguous Redis timeout.
   console.warn(JSON.stringify({event:"enqueue_deferred",runId:run.id}))
 }
 res.status(202).json({runId:String(run._id)})
})
routes.get("/",async(req,res)=>{
 const {projectId}=input.parse(req.query)
 if(!await getOwnedProject(projectId,req.userId!)){res.sendStatus(404);return}
 const rows=await Runs.find({projectId,...accessible(req.userId!)},"status createdAt").sort({_id:-1}).limit(30).lean()
 res.json(rows.map(row=>({runId:String(row._id),status:row.status,at:row.createdAt})))
})
routes.get("/:id",async(req,res)=>{
 const run=await Runs.findOne({_id:id.parse(req.params.id),...accessible(req.userId!)},"status events summary projectId createdAt").lean()
 if(!run){res.sendStatus(404);return}
 res.json(run)
})
routes.get("/:id/bugs",async(req,res)=>{
 const run=await Runs.findOne({_id:id.parse(req.params.id),...accessible(req.userId!)},"summary.bugs").lean()
 if(!run){res.sendStatus(404);return}
 res.json(run.summary?.bugs??[])
})
routes.post("/:id/cancel",async(req,res)=>{
 z.strictObject({}).parse(req.body??{})
 const key=id.parse(req.params.id)
 const row=await Runs.findOneAndUpdate({_id:key,owner:req.userId,status:{$in:["queued","running"]}},{$set:{status:"cancelled"}})
 if(!row){res.sendStatus(404);return}
 await publish("cancel",key).catch(()=>console.warn(JSON.stringify({event:"cancel_poll_fallback"})))
 res.sendStatus(204)
})
const fileName=z.string().regex(/^(?:[0-9a-f-]{36}\.(?:png|json|spec\.ts)|report\.(?:html|json|pdf))$/)
routes.get("/:id/artifacts/:name",async(req,res)=>{
 const key=id.parse(req.params.id), name=fileName.parse(req.params.name)
 const run=await Runs.exists({_id:key,...accessible(req.userId!),status:{$in:["running","completed"]}})
 if(!run){res.sendStatus(404);return}
 try{
   const file=await open(join(await runDir(key),name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
   try{
     const stat=await file.stat()
     if(!stat.isFile()||stat.nlink!==1||stat.size>25000000)throw Error()
     const bytes=await file.readFile()
     res.set({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox; default-src 'none'"})
     res.attachment(name).type(name.endsWith(".png")?"image/png":"application/octet-stream").send(bytes)
   }finally{await file.close()}
 }catch{res.sendStatus(404)}
})
