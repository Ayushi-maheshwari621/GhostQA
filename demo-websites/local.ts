import { randomUUID } from "node:crypto"
import { spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { writeFile, mkdtemp, realpath, rm, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createServer } from "node:net"
import { setTimeout as delay } from "node:timers/promises"
import type { Server } from "node:http"
import express from "express"
import mongoose from "mongoose"
import { demo } from "./index"

const check = process.argv[2] === "check"
const root = await realpath(await mkdtemp(join(tmpdir(),"ghostqa-session-")))
const children = new Set<ChildProcess>()
const servers: Server[] = []
const quit = new AbortController()
for(const sig of ["SIGINT","SIGTERM"] as const) process.once(sig,()=>quit.abort())

async function port(){
  const server=createServer()
  server.listen(0,"127.0.0.1")
  await once(server,"listening")
  const addr=server.address()
  if(!addr||typeof addr==="string")throw Error("No loopback port")
  await new Promise<void>(resolve=>server.close(()=>resolve()))
  return addr.port
}
function start(command:string,args:string[],env:NodeJS.ProcessEnv,quiet=false){
  const child=spawn(command,args,{env,stdio:quiet?["ignore","ignore","inherit"]:"inherit"})
  children.add(child)
  child.once("exit",()=>children.delete(child))
  child.once("error",err=>{console.error(err.message);quit.abort()})
  return child
}
async function shutdown(child:ChildProcess){
  if(!children.has(child)||!child.pid)return
  const exit=once(child,"exit")
  child.kill("SIGTERM")
  const timer=setTimeout(()=>child.kill("SIGKILL"),7000)
  try{await exit}finally{clearTimeout(timer)}
}
async function serve(server:Server){
  server.listen(0,"127.0.0.1")
  await once(server,"listening")
  servers.push(server)
  const addr=server.address()
  if(!addr||typeof addr==="string")throw Error()
  return "http://127.0.0.1:"+addr.port
}
async function main(){
  const dbPort=await port()
  let redisPort=await port()
  while(redisPort===dbPort)redisPort=await port()
  const mongo="mongodb://127.0.0.1:"+dbPort
  const redis="redis://127.0.0.1:"+redisPort
  const uid=randomUUID()
  const env={...process.env,LANGCHAIN_TRACING_V2:"false",LANGSMITH_TRACING:"false",
    TEST_MONGO_URI:mongo,TEST_REDIS_URL:redis,GHOSTQA_TEST_QWEN:"1",
    REDIS_PASSWORD:randomUUID(),REDIS_URL:redis,MONGO_URI:mongo+"/ghostqa",GHOSTQA_ARTIFACTS:join(root,"evidence"),
    GHOSTQA_NAMESPACE:uid,JWT_SECRET:randomUUID(),OLLAMA_MODEL:"qwen2.5:3b",
    ALLOW_LOCALHOST:"true"}
  await mkdir(join(root,"db"))
  const db=start("mongod",["--port",String(dbPort),"--bind_ip","127.0.0.1","--dbpath",join(root,"db"),"--logpath",join(root,"mongo.log")],env,true)
  const config=join(root,"redis.conf")
  await writeFile(config,"requirepass "+env.REDIS_PASSWORD+"\n",{mode:0o600,flag:"wx"})
  const launchRedis=()=>start("redis-server",[config,"--bind","127.0.0.1","--port",String(redisPort),"--dir",root,"--save","","--appendonly","yes","--appendfsync","everysec","--maxmemory-policy","noeviction"],env,true)
  let cache=launchRedis()
  await delay(1500)
  quit.signal.throwIfAborted()
  if(!children.has(db)||!children.has(cache))throw Error("Isolated service failed to start")
  if(check){
    Object.assign(process.env,env)
    const {jobQueue,enqueue}=await import("../apps/worker/src/queue/transport")
    const probe=uid.replaceAll("-","").slice(0,24)
    await enqueue(probe)
    await shutdown(cache)
    cache=launchRedis()
    await delay(1000)
    if(!children.has(cache))throw Error("Redis restart failed")
    const queue=jobQueue()
    try{
      if(await queue.getJobState(probe)!=="waiting")throw Error("Redis did not restore the waiting job")
      await queue.remove(probe)
      console.log("Authenticated Redis restart restored the isolated waiting job")
    }finally{await queue.close()}
    const child=start(process.platform==="win32"?"pnpm.cmd":"pnpm",["check"],env)
    const [status]=await once(child,"exit")
    if(status!==0)throw Error("Isolated checks failed")
    return
  }
  const buggy=await serve(demo()),clean=await serve(demo(true))
  const settings={...env,NODE_ENV:"development",GHOSTQA_TEST_ORIGINS:buggy+","+clean}
  Object.assign(process.env,settings)
  const {createApp}=await import("../apps/api/src/index")
  const {routes}=await import("../apps/api/src/runs")
  const {attachSockets}=await import("../apps/api/src/sockets")
  const {createServer:httpServer}=await import("node:http")
  await mongoose.connect(env.MONGO_URI,{serverSelectionTimeoutMS:5000})
  await Promise.all(Object.values(mongoose.models).map(m=>m.init()))
  const app=createApp(api=>{api.use("/api/runs",routes);api.use(express.static("apps/web/dist"))})
  const server=httpServer(app)
  const ui=await serve(server)
  const io=attachSockets(server)
  try{
    const worker=start(process.execPath,["--import","tsx","apps/worker/src/queue/index.ts"],settings)
    worker.once("exit",()=>{if(!quit.signal.aborted){process.exitCode=1;quit.abort()}})
    console.log("Workspace",ui)
    for(const [label,url] of [["Buggy",buggy],["Clean",clean]]){
      console.log(label,url+"/")
      console.log("Expect text "+url+"/ :: Reset password")
    }
    console.log("Temporary session. Ctrl+C removes its data.")
    if(!quit.signal.aborted)await once(quit.signal,"abort")
  }finally{await io.close()}
}
try{await main()}finally{
  for(const server of servers)if(server.listening)server.close()
  await mongoose.disconnect()
  for(const child of [...children].reverse())await shutdown(child)
  await rm(root,{recursive:true,force:true})
}
