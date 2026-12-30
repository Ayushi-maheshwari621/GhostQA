import {it,vi,expect} from "vitest"
import {once} from "node:events"
import {realpath,mkdtemp,writeFile,symlink,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {randomUUID} from "node:crypto"
import mongoose from "mongoose"
import {createApp} from "../apps/api/src/index"

it.skipIf(!process.env.TEST_MONGO_URI)("restricts run data, cancellation and artifact files to their owner",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"ghostqa-api-"))
 vi.stubEnv("GHOSTQA_ARTIFACTS",await realpath(dir))
 vi.stubEnv("JWT_SECRET",randomUUID())
 const {routes}=await import("../apps/api/src/runs")
 const {Runs,runDir}=await import("../apps/worker/src/queue/store")
 const dbName="runs_test_"+randomUUID().replaceAll("-","")
 await mongoose.connect(process.env.TEST_MONGO_URI!,{dbName})
 const app=createApp(a=>a.use("/api/runs",routes)).listen(0,"127.0.0.1")
 await once(app,"listening")
 try{
  const addr=app.address()
  if(!addr||typeof addr==="string")throw Error()
  const base="http://127.0.0.1:"+addr.port+"/api/"
  async function register(email:string){
   const auth=await fetch(base+"auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password:randomUUID()})})
   return {Authorization:"Bearer "+(await auth.json()).token}
  }
  const {allowLogin}=await import("../apps/api/src/index")
  const burst=await Promise.all(Array.from({length:40},()=>allowLogin("synthetic",120000)))
  expect(burst.filter(Boolean)).toHaveLength(30)
  expect(await allowLogin("synthetic",180000)).toBe(true)
  const mine=await register("owner@example.org"),other=await register("other@example.org")
  const owner=await mongoose.connection.collection("users").findOne({email:"owner@example.org"})
  const run=await Runs.create({owner:String(owner!._id),projectId:String(new mongoose.Types.ObjectId()),status:"running"})
  const url=base+"runs/"+run.id
  const root=await runDir(run.id,true)
  await writeFile(join(root,"report.json"),"[]")
  await symlink(join(root,"report.json"),join(root,"report.pdf"))
  for(const suffix of ["","/bugs","/artifacts/report.json","/cancel"]){
   expect((await fetch(url+suffix,{headers:other,method:suffix==="/cancel"?"POST":"GET"})).status).toBe(404)
  }
  expect((await fetch(url+"/artifacts/report.json",{headers:mine})).status).toBe(200)
  expect((await fetch(url+"/artifacts/report.pdf",{headers:mine})).status).toBe(404)
  expect((await fetch(url+"/artifacts/..%2Freport.json",{headers:mine})).status).toBe(400)
  expect((await fetch(url+"/bugs")).status).toBe(401)
  await Runs.updateOne({_id:run.id},{$set:{status:"completed",evidenceUntil:new Date(0)}})
  for(const suffix of ["","/bugs","/artifacts/report.json"]){
    expect((await fetch(url+suffix,{headers:mine})).status).toBe(404)
  }
  expect(await Runs.exists({_id:run.id})).toBeTruthy()
 }finally{
  app.close()
  if(mongoose.connection.name===dbName)await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
  await rm(dir,{recursive:true,force:true})
  vi.unstubAllEnvs()
 }
},20000)
