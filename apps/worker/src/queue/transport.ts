import {execFile,spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {promisify} from "node:util"
import {id} from "./store"

const url=new URL(process.env.REDIS_URL??"redis://127.0.0.1:6379")
if(url.protocol!=="redis:"||url.hostname!=="127.0.0.1"||url.password||url.username||url.pathname.replace("/",""))throw Error("Expected loopback Redis without credentials")
const connection={host:url.hostname,port:Number(url.port||6379)}
const args=["-h",connection.host,"-p",String(connection.port),"--raw"]
const key="ghostqa-"+(process.env.GHOSTQA_NAMESPACE??"local")
if(!/^ghostqa-[a-z0-9-]+$/.test(key))throw Error("Invalid queue namespace")
const local=process.env.GHOSTQA_QUEUE==="local-redis"&&process.env.NODE_ENV==="development"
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
type Processor=(runId:string)=>Promise<void>
interface BullModule {
 Queue:new(name:string,options:{connection:typeof connection})=>{
  add:(name:string,data:{runId:string},opts:{jobId:string;attempts:number})=>Promise<unknown>
  close:()=>Promise<void>
 }
 Worker:new(name:string,processor:(job:{data:{runId:string}})=>Promise<void>,options:{connection:typeof connection;concurrency:number})=>{
  on:(event:"error",callback:()=>void)=>void
  close:()=>Promise<void>
 }
}
async function bull():Promise<BullModule>{
 const dependency="bullmq"
 return import(dependency)
}
export async function enqueue(raw:string){
 const runId=id.parse(raw)
 if(local){
   const size=await redis("RPUSH",key,runId)
   if(!/^\d+$/.test(size))throw Error("Queue unavailable")
   return
 }
 const {Queue}=await bull()
 const q=new Queue(key,{connection})
 try{await q.add("test",{runId},{jobId:runId,attempts:1})}finally{await q.close()}
}
export async function consume(processor:Processor,signal:AbortSignal){
 if(!local){
  const {Worker}=await bull()
  const worker=new Worker(key,job=>processor(id.parse(job.data.runId)),{connection,concurrency:1})
  worker.on("error",()=>console.error(JSON.stringify({event:"queue_error"})))
  await new Promise<void>(resolve=>signal.addEventListener("abort",()=>resolve(),{once:true}))
  await worker.close()
  return
 }
 while(!signal.aborted){
  const response=await redis("BLPOP",key,"1")
  if(!response)continue
  const runId=id.parse(response.split("\n")[1])
  await processor(runId)
 }
}
