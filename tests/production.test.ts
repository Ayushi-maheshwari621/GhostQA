import {promisify} from "node:util"
import {execFile,spawn,type ChildProcess} from "node:child_process"
import {once} from "node:events"
import {createServer} from "node:net"
import {mkdtemp,writeFile,mkdir,cp,realpath,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {randomUUID} from "node:crypto"
import mongoose from "mongoose"
import {it,expect,vi} from "vitest"

it.skipIf(!process.env.TEST_MONGO_URI||!process.env.TEST_REDIS_URL)("boots isolated production entry points and drains them without running a target",async()=>{
  const mongo=new URL(process.env.TEST_MONGO_URI!)
  const redis=new URL(process.env.TEST_REDIS_URL!)
  if([mongo,redis].some(u=>u.hostname!=="127.0.0.1"))throw Error("Local services only")
  const db="prod_test_"+randomUUID().replaceAll("-","")
  mongo.pathname="/"+db
  const portProbe=createServer().listen(0,"127.0.0.1")
  await once(portProbe,"listening")
  const addr=portProbe.address()
  if(!addr||typeof addr==="string")throw Error()
  await new Promise<void>(resolve=>portProbe.close(()=>resolve()))
  const origin="http://127.0.0.1:"+addr.port
  const root=await realpath(await mkdtemp(join(tmpdir(),"ghostqa-prod-")))
  const env={...process.env,NODE_ENV:"production",ALLOW_LOCALHOST:"false",JWT_SECRET:randomUUID(),
    PORT:String(addr.port),GHOSTQA_ARTIFACTS:root,GHOSTQA_TEST_ORIGINS:"https://owned.example",
    GHOSTQA_NAMESPACE:randomUUID(),MONGO_URI:mongo.href,REDIS_URL:redis.href,OLLAMA_MODEL:"qwen2.5:3b"}
  const restored=db+"_restore"
  const children:ChildProcess[]=[]
  function launch(path:string,...args:string[]){
    const child=spawn(process.execPath,["--import","tsx",path,...args],{env,stdio:["pipe","ignore","inherit"]})
    children.push(child)
    return child
  }
  async function stop(child:ChildProcess){
    if(child.exitCode!==null||child.signalCode!==null)return
    const exited=once(child,"exit")
    child.kill("SIGTERM")
    const deadline=setTimeout(()=>child.kill("SIGKILL"),8000)
    try{return (await exited)[0]}finally{clearTimeout(deadline)}
  }
  try{
    const account={email:"operator@example.org",password:randomUUID()}
    const seed=launch("apps/api/src/provision.ts")
    const created=once(seed,"exit")
    seed.stdin!.end(JSON.stringify(account))
    expect((await created)[0]).toBe(0)
    const grant=launch("apps/api/src/provision.ts","--set-origins")
    const granted=once(grant,"exit")
    grant.stdin!.end(JSON.stringify({email:account.email,origins:[env.GHOSTQA_TEST_ORIGINS]}))
    expect((await granted)[0]).toBe(0)
    const api=launch("apps/api/src/server.ts")
    const ready=async(code:number)=>vi.waitFor(async()=>{
      expect((await fetch(origin+"/readyz",{signal:AbortSignal.timeout(4500)})).status).toBe(code)
    },{timeout:12000,interval:250})
    await ready(503)
    expect(await (await fetch(origin)).text()).toContain("GhostQA")
    const signIn=()=>fetch(origin+"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(account)})
    const login=await signIn()
    expect(login.status).toBe(200)
    const {token}=await login.json()
    const denied=await fetch(origin+"/api/projects",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
      body:JSON.stringify({name:"Disabled",baseUrl:"https://disabled.example/",allowedOrigins:["https://disabled.example"]})})
    expect(denied.status).toBe(403)
    // Create an isolated evidence fixture for a quiescent restore drill.
    const source=await mongoose.createConnection(mongo.href).asPromise()
    const example=new mongoose.Types.ObjectId()
    const evidence="synthetic restore fixture"
    try{
      const owner=await source.collection("users").findOne({email:account.email})
      await source.collection("runs").insertOne({_id:example,owner:String(owner!._id),projectId:String(new mongoose.Types.ObjectId()),status:"completed"})
      await mkdir(join(root,String(example)),{mode:0o700})
      await writeFile(join(root,String(example),"report.json"),JSON.stringify([evidence]),{flag:"wx",mode:0o600})
    }finally{await source.close()}
    const worker=launch("apps/worker/src/queue/index.ts")
    await ready(200)
    expect(await stop(worker)).toBe(0)
    await ready(503)
    expect(await stop(api)).toBe(0)
    // Quiescent synthetic database only. Restore to a new name without --drop.
    const archive="--archive="+join(root,"fixture.archive")
    const args=["--host","127.0.0.1","--port",mongo.port,archive,"--gzip","--quiet"]
    await promisify(execFile)("mongodump",[...args,"--db",db],{timeout:15000})
    await promisify(execFile)("mongorestore",[...args,"--nsInclude",db+".*","--nsFrom",db+".*","--nsTo",restored+".*","--stopOnError"],{timeout:15000})
    env.GHOSTQA_ARTIFACTS=join(root,"recovered")
    await mkdir(env.GHOSTQA_ARTIFACTS,{mode:0o700})
    await cp(join(root,String(example)),join(env.GHOSTQA_ARTIFACTS,String(example)),{recursive:true,errorOnExist:true,force:false})
    env.MONGO_URI=new URL("/"+restored,mongo).href
    const recovered=launch("apps/api/src/server.ts")
    await ready(503)
    const restoredLogin=await signIn()
    expect(restoredLogin.status).toBe(200)
    const download=await fetch(origin+"/api/runs/"+example+"/artifacts/report.json",{
      headers:{Authorization:"Bearer "+(await restoredLogin.json()).token}
    })
    expect(download.status).toBe(200)
    expect(await download.json()).toEqual([evidence])
    expect(await stop(recovered)).toBe(0)
  }finally{
    for(const child of children.reverse())await stop(child)
    await mongoose.connect(mongo.href,{serverSelectionTimeoutMS:4000})
    if(mongoose.connection.name===db){
      const copy=mongoose.connection.useDb(restored)
      try{
        expect(await copy.collection("origingrants").countDocuments()).toBe(1)
      }finally{
        await copy.dropDatabase()
        await mongoose.connection.dropDatabase()
      }
    }
    await mongoose.disconnect()
    await rm(root,{recursive:true,force:true})
  }
},85000)
