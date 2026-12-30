import {it,expect,vi} from "vitest"
import {createServer,type Server} from "node:http"
import {once} from "node:events"
import {mkdtemp,rm,readFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {demo} from "../demo-websites"
import {createBrowserEngine} from "../apps/worker/src/browser"
import {authorizeUrl} from "@ghostqa/contracts/origins"
import {runPipeline} from "../apps/worker/src/graph"
import type {TestScenario} from "@ghostqa/contracts"

async function listen(server:Server){
  server.listen(0,"127.0.0.1")
  await once(server,"listening")
  const addr=server.address()
  if(!addr||typeof addr==="string")throw Error()
  return "http://127.0.0.1:"+addr.port+"/"
}
async function fixture(server:Server){
  const baseUrl=await listen(server)
  const artifactsDir=await mkdtemp(join(tmpdir(),"gqa-test-"))
  vi.stubEnv("NODE_ENV","development");vi.stubEnv("ALLOW_LOCALHOST","true")
  const config={baseUrl,allowedOrigins:[new URL(baseUrl).origin],artifactsDir,runId:"local",maxPages:3,maxDepth:2,allowSensitive:false,instructions:"Expect text "+baseUrl+" :: Reset password"}
  const engine=createBrowserEngine().withPolicy({authorize:url=>authorizeUrl(url,config.allowedOrigins),signal:AbortSignal.timeout(90000)})
  return {config,engine,async close(){server.close();vi.unstubAllGlobals();vi.unstubAllEnvs();await rm(artifactsDir,{recursive:true,force:true})}}
}
for(const clean of [false,true])it("runs real Chromium against clean="+clean,async()=>{
 const {config,close}=await fixture(demo(clean))
 try{
  vi.stubGlobal("fetch",async(url:string)=>Response.json(url.endsWith("/show")?{details:{format:"gguf"}}:{message:{content:'{"order":[0]}'}}))
  const result=await runPipeline(config,createBrowserEngine(),()=>{},AbortSignal.timeout(90000))
  expect(result.siteMap.pages.length).toBe(2)
  expect(result.results.every(r=>r.status!=="inconclusive")).toBe(true)
  expect(result.bugs.map(b=>b.actual)).toHaveLength(clean?0:2)
  for(const bug of result.bugs){
    expect(bug.verdict).toBe("reproduced")
    expect(bug.screenshots.length).toBe(4)
    expect((await readFile(join(config.artifactsDir,bug.specPath!),"utf8"))).toContain("replay")
  }
 }finally{await close()}
},100000)
it("rejects cross-port redirects and never executes page scripts",async()=>{
 let hits=0
 const other=createServer((_,res)=>{hits++;res.end()})
 const target=await listen(other)
 const {engine,config,close}=await fixture(createServer((req,res)=>{
   if(req.url==="/jump"){res.writeHead(302,{location:target});res.end();return}
   res.setHeader("Content-Type","text/html")
   res.end('<p>Static</p><script>document.body.innerText="Executed";fetch("'+target+'")</script><a href="'+target+'">External</a>')
 }))
 try{
  const map=await engine.explore(config,()=>{})
  expect(map.pages[0].visibleText).not.toContain("Executed")
  expect(map.edges).toHaveLength(0)
  const test:TestScenario={id:"test",name:"check",startUrl:config.baseUrl+"jump",category:"positive",priority:1,steps:[],assertions:[{type:"noConsoleErrors"}],requiresApproval:false}
  expect((await engine.execute(test,config,()=>{})).status).toBe("inconclusive")
  expect((await engine.execute({...test,requiresApproval:true},config,()=>{})).screenshots).toHaveLength(0)
  expect((await engine.execute({...test,startUrl:config.baseUrl},config,()=>{})).status).toBe("inconclusive")
  expect(hits).toBe(0)
 }finally{other.close();await close()}
},30000)

it("distinguishes form sandbox errors from ordinary field blur",async()=>{
 const {config,close}=await fixture(demo(true))
 try{
  const {session}=await import("../apps/worker/src/browser/session")
  await session(config,{authorize:url=>authorizeUrl(url,config.allowedOrigins),signal:AbortSignal.timeout(15000)},async({page,go,consoleErrors})=>{
    await go(config.baseUrl)
    const field=page.getByTestId("email")
    await field.fill("invalid-email")
    await page.keyboard.press("Tab")
    expect(consoleErrors).toHaveLength(0)
    const blocked=page.waitForEvent("console",m=>/sandboxed.*allow-forms/i.test(m.text()))
    await field.press("Enter")
    await blocked
    expect(consoleErrors).toHaveLength(1)
  })
 }finally{await close()}
},20000)
