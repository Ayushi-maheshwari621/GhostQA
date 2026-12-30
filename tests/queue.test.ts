import { expect, it, vi } from "vitest"
import { spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { randomUUID } from "node:crypto"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createServer } from "node:http"
import { setTimeout as delay } from "node:timers/promises"
import mongoose from "mongoose"
import { createApp } from "../apps/api/src/index"

const enabled = process.env.TEST_MONGO_URI && process.env.TEST_REDIS_URL
it.skipIf(!enabled)("BullMQ retains waiting jobs, cancels safely, records failures and recovers a lost worker without repeating actions",async()=>{
  const mongo=new URL(process.env.TEST_MONGO_URI!)
  const redis=new URL(process.env.TEST_REDIS_URL!)
  if([mongo,redis].some(u=>u.hostname!=="127.0.0.1"))throw Error("Local fixtures only")
  const dbName="ghostqa_jobs_"+randomUUID().replaceAll("-","")
  mongo.pathname="/"+dbName
  const root=await realpath(await mkdtemp(join(tmpdir(),"ghostqa-jobs-")))
  let hits=0
  const site=createServer((_req,res)=>{
    hits++
    res.writeHead(200,{"Content-Type":"text/html"})
    res.write("<html><body>Waiting")
  }).listen(0,"127.0.0.1")
  await once(site,"listening")
  const addr=site.address()
  if(!addr||typeof addr==="string")throw Error()
  const base="http://127.0.0.1:"+addr.port
  const env={MONGO_URI:mongo.href,REDIS_URL:redis.href,GHOSTQA_NAMESPACE:randomUUID(),JWT_SECRET:randomUUID(),
    GHOSTQA_TEST_ORIGINS:base,GHOSTQA_ARTIFACTS:root,ALLOW_LOCALHOST:"true",NODE_ENV:"development"}
  for(const [k,v] of Object.entries(env))vi.stubEnv(k,v)
  const {jobQueue,enqueue,reconcile}=await import("../apps/worker/src/queue/transport")
  const {Runs}=await import("../apps/worker/src/queue/store")
  const {routes}=await import("../apps/api/src/runs")
  await mongoose.connect(mongo.href,{serverSelectionTimeoutMS:4000})
  const queue=jobQueue()
  const {health}=await import("../apps/api/src/health")
  const server=createApp(a=>{health(a);a.use("/api/runs",routes)}).listen(0,"127.0.0.1")
  await once(server,"listening")
  const api=server.address()
  if(!api||typeof api==="string")throw Error()
  let worker:ChildProcess|undefined
  const start=()=>{
    worker=spawn(process.execPath,["--import","tsx","apps/worker/src/queue/index.ts"],{env:{...process.env,...env},stdio:"inherit"})
  }
  async function stop(hard=false){
    if(!worker||worker.exitCode!==null||worker.signalCode!==null)return
    const exit=once(worker,"exit")
    worker.kill(hard?"SIGKILL":"SIGTERM")
    const timer=setTimeout(()=>worker?.kill("SIGKILL"),6000)
    await exit
    clearTimeout(timer)
  }
  async function waitFor(test:()=>Promise<boolean>,ms=10000){
    const until=Date.now()+ms
    while(Date.now()<until){
      if(await test())return
      await delay(120)
    }
    throw Error("Queue transition timed out")
  }
  try{
    let token=""
    const post=async(path:string,data:unknown)=>{
      const res=await fetch("http://127.0.0.1:"+api.port+"/api/"+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(data)})
      if(!res.ok)throw Error(path+" "+res.status)
      if(res.status!==204)return res.json()
    }
    token=(await post("auth/register",{email:"queue@example.org",password:randomUUID()})).token
    const {id:projectId}=await post("projects",{name:"Wait",baseUrl:base+"/",allowedOrigins:[base]})
    await expect(post("runs",{projectId,allowSensitive:true})).rejects.toThrow("400")
    await expect(post("runs",{projectId,review:{runId:projectId,cases:["case-1"]}})).rejects.toThrow("409")
    const add=async():Promise<string>=>(await post("runs",{projectId})).runId
    const state=async(key:string)=>queue.getJobState(key)
    const status=async(key:string)=>(await Runs.findById(key).lean())?.status
    const probe=async(path:string)=>(await fetch("http://127.0.0.1:"+api.port+path)).status
    expect(await probe("/livez")).toBe(200)
    expect(await probe("/readyz")).toBe(503)
    const identity={owner:String(new mongoose.Types.ObjectId()),projectId}
    const old=new Date(Date.now()-3600000)
    const orphan=await Runs.create({...identity,reconcileAt:old})
    const stale=await Runs.create({...identity,status:"running",claimedAt:old})
    const expired=await Runs.create({...identity,expiresAt:old})
    const foreign=await Runs.create({...identity,namespace:"different",reconcileAt:old})
    await Promise.all([reconcile(),reconcile()])
    expect(await state(orphan.id)).toBe("waiting")
    expect(await queue.getWaitingCount()).toBe(1)
    expect(await status(stale.id)).toBe("failed")
    expect(await status(expired.id)).toBe("failed")
    expect(await state(stale.id)).toBe("unknown")
    expect(await state(foreign.id)).toBe("unknown")
    await Runs.updateOne({_id:orphan.id},{$set:{status:"cancelled"}})
    const burst=await Promise.allSettled(Array.from({length:12},add))
    const accepted=burst.filter(r=>r.status==="fulfilled")
    expect(accepted).toHaveLength(5)
    for(const r of burst)if(r.status==="rejected")expect(r.reason.message).toContain("429")
    await Promise.all(accepted.map(r=>post("runs/"+r.value+"/cancel",{})))
    const waiting=await add()
    expect(await state(waiting)).toBe("waiting")
    await post("runs/"+waiting+"/cancel",{})
    const active=await add()
    start()
    await waitFor(async()=>hits===1)
    expect(await status(waiting)).toBe("cancelled")
    expect((await queue.getJob(waiting))?.returnvalue).toBe("cancelled")
    expect(await state(active)).toBe("active")
    expect(await probe("/readyz")).toBe(200)
    await post("runs/"+active+"/cancel",{})
    await waitFor(async()=>await state(active)==="completed")
    expect(await status(active)).toBe("cancelled")
    expect((await queue.getJob(active))?.returnvalue).toBe("cancelled")
    expect((await queue.getJob(active))?.attemptsStarted).toBe(1)
    await stop()
    const missing=await Runs.create({owner:String(new mongoose.Types.ObjectId()),projectId:String(new mongoose.Types.ObjectId())})
    await enqueue(missing.id)
    expect(await state(missing.id)).toBe("waiting")
    start()
    await waitFor(async()=>await state(missing.id)==="failed")
    expect(await status(missing.id)).toBe("failed")
    expect((await queue.getJob(missing.id))?.attemptsStarted).toBe(1)
    const lost=await add()
    await waitFor(async()=>hits===2)
    await stop(true)
    expect(await status(lost)).toBe("running")
    start()
    await waitFor(async()=>await state(lost)==="failed",40000)
    expect(await status(lost)).toBe("failed")
    expect((await queue.getJob(lost))?.attemptsStarted).toBe(2)
    expect(hits).toBe(2)
  }finally{
    await stop()
    await queue.close()
    server.close()
    site.closeAllConnections()
    site.close()
    if(mongoose.connection.name===dbName)await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
    await rm(root,{recursive:true,force:true})
    vi.unstubAllEnvs()
  }
},95000)
