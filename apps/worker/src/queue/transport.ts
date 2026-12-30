import { Queue, Worker, UnrecoverableError } from "bullmq"
import {execFile,spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {promisify} from "node:util"
import {id,Runs,namespace} from "./store"

const url=new URL(process.env.REDIS_URL??"redis://127.0.0.1:6379")
if(url.protocol!=="redis:"||url.hostname!=="127.0.0.1"||url.password||url.username||url.pathname.replace("/",""))throw Error("Expected loopback Redis without credentials")
const password=process.env.REDIS_PASSWORD
const cliEnv={PATH:process.env.PATH,...(password?{REDISCLI_AUTH:password}:{})}
const connection={password,host:url.hostname,port:Number(url.port||6379)}
const args=["-h",connection.host,"-p",String(connection.port),"--raw"]
const key="ghostqa-"+namespace
if(!/^ghostqa-[a-z0-9-]+$/.test(key))throw Error("Invalid queue namespace")
async function redis(...parts:string[]){
  const result=await promisify(execFile)("redis-cli",[...args,...parts],{timeout:4000,env:cliEnv})
  const data=result.stdout.trim()
  if(result.stderr||/^(ERR|NOAUTH|WRONGTYPE|MISCONF)/.test(data))throw Error("Redis unavailable")
  return data
}
export async function publish(kind:"event"|"cancel",runId:string){
  await redis("PUBLISH",key+"-"+kind,id.parse(runId))
}
export function subscribe(kind:"event"|"cancel",listener:(runId:string)=>void){
  // Notifications carry only an opaque ID. Read the authoritative data from MongoDB.
  let stopped=false
  let retry:NodeJS.Timeout|undefined
  function connect(){
    const child=spawn("redis-cli",[...args,"SUBSCRIBE",key+"-"+kind],{env:cliEnv,stdio:["ignore","pipe","ignore"]})
    const lines=createInterface({input:child.stdout})
    lines.on("line",line=>{if(!stopped&&id.safeParse(line).success)listener(line)})
    child.on("error",()=>console.error(JSON.stringify({event:"redis_subscriber_error"})))
    child.once("close",()=>{
      lines.close()
      if(stopped)return
      console.warn(JSON.stringify({event:"redis_subscriber_closed"}))
      retry=setTimeout(()=>{active=connect()},2000)
    })
    return child
  }
  let active=connect()
  return ()=>{stopped=true;clearTimeout(retry);active.kill()}
}

export type Outcome = "completed" | "cancelled"
type Payload = {runId:string}

export function jobQueue() {
  const queue = new Queue<Payload,Outcome,"test">(key, {
    connection: {...connection, maxRetriesPerRequest:1, commandTimeout:4000, connectTimeout:3000, retryStrategy:()=>null}
  })
  queue.on("error",()=>console.error(JSON.stringify({event:"queue_connection_error"})))
  return queue
}
function addJob(queue:ReturnType<typeof jobQueue>,runId:string){
  return queue.add("test",{runId},{jobId:runId,attempts:1,removeOnComplete:1000,removeOnFail:1000})
}
export async function enqueue(raw:string){
  const runId=id.parse(raw)
  const queue=jobQueue()
  try{
    await addJob(queue,runId)
  }finally{await queue.close()}
}

// A claim in MongoDB is the point of no return, even if Redis loses the job.
export async function reconcile(now=new Date()){
  const stale=await Runs.updateMany({namespace,$or:[
    {status:"running",claimedAt:{$lt:new Date(now.getTime()-12*60_000)}},
    {status:"queued",expiresAt:{$lte:now}}
  ]},{$set:{status:"failed"}})
  if(stale.modifiedCount)console.warn(JSON.stringify({event:"expired_runs",count:stale.modifiedCount}))
  const due=await Runs.find({namespace,status:"queued",expiresAt:{$gt:now},reconcileAt:{$lte:now}},"_id")
    .sort({reconcileAt:1}).limit(50).lean()
  if(!due.length)return
  const queue=jobQueue()
  try{
    for(const {_id} of due){
      const runId=String(_id)
      const state=await queue.getJobState(runId)
      const terminal=state==="completed"||state==="failed"
      const changed=await Runs.updateOne({_id,namespace,status:"queued",reconcileAt:{$lte:now}},
        {$set:terminal?{status:"failed"}:{reconcileAt:new Date(now.getTime()+60_000)}})
      if(changed.modifiedCount && state==="unknown"){
        await addJob(queue,runId)
        console.info(JSON.stringify({event:"restored_queued_job",runId}))
      }
    }
  }finally{await queue.close()}
}

export async function consume(processor:(runId:string)=>Promise<Outcome>,signal:AbortSignal){
  if(signal.aborted)return
  const worker=new Worker<Payload,Outcome,"test">(key,async job=>{
    const runId=id.parse(job.data.runId)
    if(job.name!=="test" || job.id!==runId)throw new UnrecoverableError("Invalid job")
    try{
      if(job.attemptsStarted>1){
        // A lost worker may already have performed an action. Never replay it.
        await Runs.updateOne({_id:runId,namespace,status:{$in:["queued","running"]}},{$set:{status:"failed"}})
        const row=await Runs.findById(runId,"status").lean()
        if(row?.status==="completed"||row?.status==="cancelled")return row.status
        throw Error("Interrupted run")
      }
      return await processor(runId)
    }catch{
      throw new UnrecoverableError("GhostQA run failed or was interrupted")
    }
  },{connection,concurrency:1,maxStalledCount:1,stalledInterval:5000,lockDuration:15000})
  worker.on("error",()=>console.error(JSON.stringify({event:"queue_error"})))
  try{
    if(!signal.aborted)await new Promise<void>(resolve=>signal.addEventListener("abort",()=>resolve(),{once:true}))
  }finally{await worker.close()}
}
