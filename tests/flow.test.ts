import { checkLayout } from "./layout"
import { it, expect, vi } from "vitest"
import {readFile} from "node:fs/promises"
import { spawn, execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import type { Server } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import express from "express"
import mongoose from "mongoose"
import { chromium } from "playwright"
import { createApp } from "../apps/api/src/index"
import { demo } from "../demo-websites"

// Socket.IO v4 over the built-in loopback WebSocket. Acknowledge join without
// subscribing to any room owned by the other disposable test account.
async function joinAsOther(origin:string,runId:string){
 const auth=await fetch(origin+"/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({email:"other@example.org",password:randomUUID()})})
 const {token}=await auth.json()
 const denied=await fetch(origin+"/api/runs/"+runId+"/artifacts/report.pdf",{headers:{Authorization:"Bearer "+token}})
 expect(denied.status).toBe(404)
 const socket=new WebSocket(origin.replace("http:","ws:")+"/socket.io/?EIO=4&transport=websocket")
 try{
  return await new Promise<boolean>((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error("Join timed out")),4000)
   socket.onclose=()=>clearTimeout(timeout)
   socket.onerror=()=>reject(Error("Socket unavailable"))
   socket.onmessage=({data})=>{
    if(data.startsWith("0"))socket.send("40"+JSON.stringify({token}))
    if(data.startsWith("40"))socket.send("421"+JSON.stringify(["run:join",runId]))
    if(data.startsWith("431"))resolve(JSON.parse(data.slice(3))[0].allowed)
   }
  })
 }finally{socket.close()}
}
async function address(server:Server){
 await once(server,"listening")
 const addr=server.address()
 if(!addr||typeof addr==="string")throw Error()
 return "http://127.0.0.1:"+addr.port
}
it.skipIf(!process.env.TEST_MONGO_URI||!process.env.TEST_REDIS_URL||process.env.GHOSTQA_TEST_QWEN!=="1")("runs Chromium UI through BullMQ worker and local Qwen to real evidence",async()=>{
 const mongo=new URL(process.env.TEST_MONGO_URI!)
 const redis=new URL(process.env.TEST_REDIS_URL!)
 if([mongo,redis].some(u=>u.hostname!=="127.0.0.1"))throw Error("Loopback test services required")
 const dbName="ghostqa_flow_"+randomUUID().replaceAll("-","")
 mongo.pathname="/"+dbName
 const dir=await realpath(await mkdtemp(join(tmpdir(),"ghostqa-flow-")))
 const site=demo().listen(0,"127.0.0.1")
 const base=await address(site)
 const control=demo(true).listen(0,"127.0.0.1")
 const clean=await address(control)
 const env={NODE_ENV:"development",ALLOW_LOCALHOST:"true",JWT_SECRET:randomUUID(),MONGO_URI:mongo.href,
  REDIS_URL:redis.href,GHOSTQA_NAMESPACE:randomUUID(),GHOSTQA_ARTIFACTS:dir,
  GHOSTQA_TEST_ORIGINS:base+","+clean,OLLAMA_MODEL:"qwen2.5:3b"}
 for(const [k,v] of Object.entries(env))vi.stubEnv(k,v)
 const {routes}=await import("../apps/api/src/runs")
 const {attachSockets}=await import("../apps/api/src/sockets")
 await mongoose.connect(mongo.href,{serverSelectionTimeoutMS:4000})
 const app=createApp(a=>{a.use("/api/runs",routes);a.use(express.static("apps/web/dist"))})
 const server=app.listen(0,"127.0.0.1")
 const origin=await address(server)
 const io=attachSockets(server)
 const worker=spawn(process.execPath,["--import","tsx","apps/worker/src/queue/index.ts"],{
   env:{...process.env,...env},stdio:"inherit"
 })
 const browser=await chromium.launch({timeout:10000})
 const page=await browser.newPage()
 page.setDefaultTimeout(8000)
 let live=false
 page.on("websocket",ws=>ws.on("framereceived",frame=>{if(String(frame.payload).includes("run:event"))live=true}))
 try{
  await page.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  for(const url of [base,clean]){
    const direct=await browser.newPage()
    await direct.route("**/*",r=>new URL(r.request().url()).origin===url?r.continue():r.abort())
    await direct.goto(url)
    expect(await direct.getByText("Reset password").isVisible()).toBe(url===clean)
    const receipt=direct.waitForResponse(url+"/receipt.svg")
    await direct.goto(url+"/checkout")
    expect((await receipt).status()).toBe(url===clean?200:500)
    await direct.close()
  }
  async function exportsFor(count:number){
    for(const ext of ["json","html","pdf"]){
      const downloading=page.waitForEvent("download")
      await page.getByText("Download "+ext.toUpperCase(),{exact:true}).click()
      const file=await downloading
      expect(file.suggestedFilename()).toBe("report."+ext)
      const path=await file.path()
      const bytes=await readFile(path)
      if(ext==="json"){
        expect(bytes.toString()).not.toContain("sentinelValue")
        const bugs=JSON.parse(bytes.toString())
        expect(bugs).toHaveLength(count)
        for(const bug of bugs){
          expect(bug.reproductionSteps).toEqual([{type:"navigate",url:bug.url}])
          expect(bug.screenshots).toHaveLength(4)
          expect(bug.specPath).toBeTruthy()
          expect(bug.verdict).toBe("reproduced")
        }
        continue
      }
      if(ext==="pdf")expect(bytes.subarray(0,4).toString()).toBe("%PDF")
      if(ext==="pdf"&&process.platform!=="darwin")continue
      const text=ext==="html"?bytes.toString():execFileSync("/usr/bin/osascript",["-l","JavaScript","-e",
        'ObjC.import("PDFKit"); function run(args){return ObjC.unwrap($.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(args[0])).string)}',path],{encoding:"utf8"})
      expect(text).toContain(count+" confirmed findings")
      expect(text).not.toContain("sentinelValue")
      if(count){
        expect(text.match(/Reproduction steps/g)).toHaveLength(2)
        expect(text).toContain("Open "+base+"/checkout")
        expect(text).toContain("Reset password")
        expect(text).toContain("500 "+base+"/receipt.svg")
      }
    }
  }
  await page.goto(origin)
  await checkLayout(page)
  await page.getByText("Create account").click()
  await page.getByLabel("Email",{exact:true}).fill("fixture@example.org")
  await page.getByLabel(/Password/).fill(randomUUID())
  await page.getByText("Register").click()
  await page.getByRole("button",{name:/Add project/}).click()
  await page.getByLabel("Project name").fill("Fixture")
  await page.getByLabel("Website you own").fill(base+"/")
  await page.getByLabel(/Requirements/).fill("Expect text "+base+"/ :: Reset password\nExpect text "+base+"/ :: Password: sentinelValue")
  await page.getByRole("checkbox").check()
  await page.getByText("Save").click()
  const created=page.waitForResponse(r=>r.url()===origin+"/api/runs"&&r.request().method()==="POST")
  await page.getByText("Start run").click()
  const {runId}=await (await created).json()
  await page.getByText(/Report · 2 findings/).waitFor({timeout:140000})
  expect(await joinAsOther(origin,runId)).toBe(false)
  expect((await fetch(origin+"/api/runs/"+runId+"/artifacts/report.pdf")).status).toBe(401)
  const {jobQueue}=await import("../apps/worker/src/queue/transport")
  const queue=jobQueue()
  try {
    await vi.waitFor(async()=>expect(await queue.getJobState(runId)).toBe("completed"),{timeout:5000})
    const job=await queue.getJob(runId)
    expect(job?.returnvalue).toBe("completed")
    expect(job?.attemptsStarted).toBe(1)
  } finally { await queue.close() }
  expect(live).toBe(true)
  await page.getByText(/unsafe or malformed text requirements omitted/).waitFor()
  expect(await page.locator("body").innerText()).not.toContain("sentinelValue")
  await page.getByText(/Site map · 2 pages/).waitFor()
  await page.getByText(/medium · .*reproduced/).first().click()
  await page.getByText("View spec",{exact:true}).first().click()
  await page.locator("pre").filter({hasText:"GhostQA replay"}).first().waitFor()
  await page.locator("img").first().waitFor()
  expect(await page.locator("img").count()).toBeGreaterThanOrEqual(5)
  await page.getByText(/8 planned · 5 executed · 2 failed/).waitFor()
  expect(await page.locator("fieldset input").count()).toBe(3)
  await checkLayout(page)
  await exportsFor(2)
  for(const finding of await page.locator("details").filter({has:page.locator("summary").filter({hasText:/medium · .*reproduced/})}).all()){
    await finding.evaluate(el=>el.setAttribute("open",""))
    expect(await finding.innerText()).toContain("navigate")
    await vi.waitFor(async()=>expect(await finding.locator("img").evaluateAll(images=>images.filter(i=>(i as HTMLImageElement).naturalWidth>0).length)).toBe(4))
  }
  await page.reload()
  await page.getByText(/Report · 2 findings/).waitFor()
  await page.getByText(/Run finished/).waitFor()
  for(const box of await page.locator("fieldset input").all())await box.check()
  await page.getByText(/Approve selected and rerun/).click()
  await page.getByText(/8 planned · 8 executed · 3 failed/).waitFor({timeout:150000})
  await page.getByText(/Report · 2 findings/).waitFor()
  expect(await page.getByText("inconclusive",{exact:true}).count()).toBe(0)
  await exportsFor(2)
  await page.getByText("Edit",{exact:true}).click()
  await page.getByLabel("Website you own").fill(clean+"/")
  await page.getByLabel(/Requirements/).fill("Expect text "+clean+"/ :: Reset password")
  await page.getByRole("checkbox").check()
  await page.getByText("Save",{exact:true}).click()
  await page.getByText("Save",{exact:true}).waitFor({state:"hidden"})
  await page.getByText("Start run").click()
  await page.getByText(/8 planned · 5 executed · 0 failed/).waitFor({timeout:150000})
  await page.getByText(/Report · 0 findings/).waitFor()
  expect(await page.getByText("passed",{exact:true}).count()).toBe(5)
  const cleanRun=await page.evaluate(()=>Object.keys(sessionStorage).find(k=>k.startsWith("run:"))!)
  const original=await page.evaluate(k=>sessionStorage.getItem(k)!,cleanRun)
  await exportsFor(0)
  await page.locator("fieldset input").first().check()
  await page.getByText(/Approve selected and rerun/).click()
  await page.getByText(/8 planned · 6 executed · 0 failed/).waitFor({timeout:150000})
  expect(await page.locator("fieldset input").count()).toBe(2)
  expect(await page.getByText("passed",{exact:true}).count()).toBe(6)
  await page.getByText(/Run history ·/).click()
  await page.locator("details button.quiet:not(:disabled)").filter({hasText:/· completed/}).first().click()
  await page.getByText(original+" · completed",{exact:true}).waitFor()
  for(const box of await page.locator("fieldset input").all())await box.check()
  await page.getByText(/Approve selected and rerun/).click()
  await page.getByText(/8 planned · 8 executed · 0 failed/).waitFor({timeout:150000})
  expect(await page.getByText("passed",{exact:true}).count()).toBe(8)
  await page.getByText(/Report · 0 findings/).waitFor()
  await exportsFor(0)
  await page.getByText("Start run").click()
  await page.getByText("Cancel run").click()
  await page.getByText(/· cancelled/).first().waitFor()
 }catch(err){
  console.error((await page.locator("body").innerText()).slice(-650))
  throw err
 }finally{
  await browser.close()
  if(worker.exitCode===null){
    const exit=once(worker,"exit")
    worker.kill("SIGTERM")
    const timer=setTimeout(()=>worker.kill("SIGKILL"),5000)
    await exit;clearTimeout(timer)
  }
  await io.close()
  site.close();control.close()
  if(mongoose.connection.name===dbName)await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
  await rm(dir,{recursive:true,force:true})
  vi.unstubAllEnvs()
 }
},800000)
