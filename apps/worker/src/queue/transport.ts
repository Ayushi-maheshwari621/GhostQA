import { Queue, Worker, UnrecoverableError } from "bullmq"
import {execFile,spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {promisify} from "node:util"
import {id,Runs} from "./store"

const url=new URL(process.env.REDIS_URL??"redis://127.0.0.1:6379")
if(url.protocol!=="redis:"||url.hostname!=="127.0.0.1"||url.password||url.username||url.pathname.replace("/",""))throw Error("Expected loopback Redis without credentials")
const connection={host:url.hostname,port:Number(url.port||6379)}
const args=["-h",connection.host,"-p",String(connection.port),"--raw"]
const key="ghostqa-"+(process.env.GHOSTQA_NAMESPACE??"local")
if(!/^ghostqa-[a-z0-9-]+$/.test(key))throw Error("Invalid queue namespace")
async function redis(...parts:string[]){
  const result=await promisify(execFile)("redis-cli",[...args,...parts],{timeout:4000})
  const data=result.stdout.trim()
  if(result.stderr||/^(ERR|NOAUTH|WRONGTYPE|MISCONF)/.test(data))throw Error("Redis unavailable")
  return data
}
export async function publish(kind:"event"|"cancel",runId:string){
  await redis("PUBLISH",key+"-"+kind,id.parse(runId))
}
export function subscribe(kind:"event"|"cancel",listener:(runId:string)=>void){
  // Notifications carry only an opaque ID. Read the authoritative data from MongoDB.
  const child=spawn("redis-cli",[...args,"SUBSCRIBE",key+"-"+kind],{stdio:["ignore","pipe","ignore"]})
  const lines=createInterface({input:child.stdout})
  lines.on("line",line=>{if(id.safeParse(line).success)listener(line)})
  child.on("error",()=>console.error(JSON.stringify({event:"redis_subscriber_error"})))
  child.on("exit",()=>{if(!child.killed)console.warn(JSON.stringify({event:"redis_subscriber_closed"}))})
  return ()=>{lines.close();child.kill()}
}

export type Outcome = "completed" | "cancelled"
type Payload = {runId:string}

export function jobQueue() {
  const queue = new Queue<Payload,Outcome,"test">(key, {
    connection: {...connection, maxRetriesPerRequest:1, connectTimeout:3000, retryStrategy:()=>null}
  })
  queue.on("error",()=>console.error(JSON.stringify({event:"queue_connection_error"})))
  return queue
}
export async function enqueue(raw:string){
  const runId=id.parse(raw)
  const queue=jobQueue()
  try{
    await queue.add("test",{runId},{jobId:runId,attempts:1,removeOnComplete:1000,removeOnFail:1000})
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
        await Runs.updateOne({_id:runId,status:{$in:["queued","running"]}},{$set:{status:"failed"}})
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
