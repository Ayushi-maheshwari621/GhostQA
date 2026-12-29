import { Router } from "express"
import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { join } from "node:path"
import { z } from "zod"
import {validateScope} from "@ghostqa/contracts/origins"
import {requireAuth,getOwnedProject} from "../index"
import {Runs,id,runDir} from "../../../worker/src/queue/store"
import {enqueue,publish} from "../../../worker/src/queue/transport"
import {safeUrl} from "../../../worker/src/browser/transport"

const input=z.strictObject({projectId:id})
export const routes=Router()
routes.use(requireAuth)
routes.post("/",async(req,res)=>{
 const {projectId}=input.parse(req.body)
 const project=await getOwnedProject(projectId,req.userId!)
 if(!project){res.sendStatus(404);return}
 const approved=(process.env.GHOSTQA_TEST_ORIGINS??"").split(",").map(o=>o.trim())
 if(project.allowedOrigins.some(o=>!approved.includes(o))){
   res.status(403).json({error:"Origin is not enabled by the local operator"});return
 }
 try{safeUrl(project.baseUrl);await validateScope(project.baseUrl,project.allowedOrigins)}
 catch{res.status(400).json({error:"Unsafe run scope"});return}
 const run=await Runs.create({projectId,owner:req.userId})
 try{await enqueue(run.id)}
 catch{
   await Runs.updateOne({_id:run.id,status:"queued"},{$set:{status:"failed"}})
   res.status(503).json({error:"Queue unavailable. Check Redis and the configured transport."});return
 }
 res.status(202).json({runId:String(run._id)})
})
routes.get("/",async(req,res)=>{
 const {projectId}=input.parse(req.query)
 if(!await getOwnedProject(projectId,req.userId!)){res.sendStatus(404);return}
 const rows=await Runs.find({projectId,owner:req.userId},"status createdAt").sort({_id:-1}).limit(30).lean()
 res.json(rows.map(row=>({runId:String(row._id),status:row.status,at:row.createdAt})))
})
routes.get("/:id",async(req,res)=>{
 const run=await Runs.findOne({_id:id.parse(req.params.id),owner:req.userId},"status events summary projectId createdAt").lean()
 if(!run){res.sendStatus(404);return}
 res.json(run)
})
routes.get("/:id/bugs",async(req,res)=>{
 const run=await Runs.findOne({_id:id.parse(req.params.id),owner:req.userId},"summary.bugs").lean()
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
 const run=await Runs.exists({_id:key,owner:req.userId,status:{$in:["running","completed"]}})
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
