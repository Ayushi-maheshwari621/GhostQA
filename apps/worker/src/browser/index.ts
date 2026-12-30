import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { writeFile,mkdir } from "node:fs/promises"
import { TestScenarioSchema,RunConfigSchema,type BrowserEngine,type RunConfig,type TestScenario,type TestResult,type SiteMap } from "@ghostqa/contracts"
import { authorizeUrl } from "@ghostqa/contracts/origins"
import type { BrowserPolicy,ScopedEngine } from "../graph/control"
import { session } from "./session"
import { Blocked,safeUrl,scrub } from "./transport"
import { elements,locate } from "./state"

function guarded(policy:BrowserPolicy):BrowserEngine {
  async function execute(raw:TestScenario,cfg:RunConfig):Promise<TestResult>{
    const s=TestScenarioSchema.parse(raw),config=RunConfigSchema.parse(cfg)
    const start=Date.now()
    const result:TestResult={scenarioId:s.id,status:"inconclusive",failedAssertions:[],consoleErrors:[],networkErrors:[],screenshots:[],durationMs:0}
    policy.signal.throwIfAborted()
    if(!config.allowSensitive&&(s.requiresApproval||s.steps.some(a=>a.type!=="navigate")))return result
    try{
      await session(config,policy,async({page,go,shot,networkErrors,consoleErrors,check})=>{
        await go(s.startUrl)
        if(s.requiresApproval && page.url()!==s.startUrl)throw new Blocked()
        if(await page.locator("script:not([type='application/json']):not([type='application/ld+json']),iframe,object,embed").count())throw new Blocked()
        for(const step of s.steps){
          check()
          if(step.type==="navigate")await go(step.url)
          else if(step.type==="press"){
            if(!["Enter","Tab","Escape","Space"].includes(step.key))throw new Blocked()
            await page.keyboard.press(step.key)
          }else{
            const target=locate(page,step.target)
            if(await target.count()!==1)throw new Blocked()
            if(step.type==="click"){
              const href=await target.getAttribute("href")
              if(href)await go(new URL(href,page.url()).href)
              else await target.click()
            }else if(step.type==="select")await target.selectOption(step.value)
            else await target.fill(step.value)
          }
        }
        if(s.steps.length && await page.locator("script,iframe,object,embed").count())throw new Blocked()
        for(const assertion of s.assertions){
          let ok=false
          switch(assertion.type){
            case "urlContains":ok=page.url().includes(assertion.value);break
            case "textContains":ok=(await page.locator("body").innerText()).includes(assertion.value);break
            case "visible":ok=await locate(page,assertion.target).isVisible();break
            case "hidden":ok=await locate(page,assertion.target).isHidden();break
            case "noConsoleErrors":ok=!consoleErrors.length;break
            case "noFailedRequests":ok=!networkErrors.length;break
          }
          if(!ok)result.failedAssertions.push({assertion,actual:assertion.type==="noFailedRequests"?networkErrors.map(e=>e.status+" "+e.url).join(", "):assertion.type==="textContains"?"Required text absent from rendered body":"Condition not met: "+assertion.type})
        }
        result.screenshots.push(await shot())
        result.networkErrors=networkErrors
        result.consoleErrors=consoleErrors
        result.tracePath=randomUUID()+".json"
        await writeFile(join(config.artifactsDir,result.tracePath),JSON.stringify({actions:s.steps.map(a=>a.type),checks:s.assertions.map(a=>a.type),elapsed:Date.now()-start,networkErrors}),{flag:"wx",mode:0o600,signal:policy.signal})
      })
      result.status=result.failedAssertions.length?"failed":"passed"
    }catch{policy.signal.throwIfAborted();result.failedAssertions=[]}
    result.durationMs=Date.now()-start
    return result
  }
  return {
    async explore(cfg,emit){
      const config=RunConfigSchema.parse(cfg)
      const map:SiteMap={pages:[],edges:[]}
      const queue=[{url:safeUrl(config.baseUrl),depth:0}]
      const seen=new Set<string>()
      while(queue.length&&seen.size<config.maxPages){
        const {url,depth}=queue.shift()!
        if(seen.has(url))continue
        seen.add(url)
        const state=await session(config,policy,async({page,go,shot,networkErrors,consoleErrors})=>{
          await go(url)
          return {url:page.url(),title:scrub(await page.title()),visibleText:scrub(await page.locator("body").innerText()),elements:await elements(page),networkErrors,consoleErrors,screenshotPath:await shot()}
        })
        if(map.pages.some(p=>p.url===state.url))continue
        map.pages.push(state)
        emit({agent:"explorer",type:"progress",runId:config.runId,at:new Date().toISOString(),message:"Captured page "+map.pages.length,data:{screenshot:state.screenshotPath}})
        if(depth>=config.maxDepth)continue
        for(const item of state.elements){
          if(!item.href||!config.allowedOrigins.includes(new URL(item.href).origin))continue
          await policy.authorize(item.href)
          map.edges.push({from:state.url,to:item.href})
          if(!seen.has(item.href))queue.push({url:item.href,depth:depth+1})
        }
      }
      return map
    },
    execute,
    async verify(s,c){
      const evidence:TestResult[]=[]
      for(let i=0;i<3;i++)evidence.push(await execute(s,c))
      const failures=evidence.filter(e=>e.status==="failed").length
      return {scenarioId:s.id,attempts:3,failures,verdict:failures===3?"reproduced":failures?"intermittent":"unconfirmed",evidence}
    },
    async writeSpec(s,c){
      const scenario=TestScenarioSchema.parse(s)
      if(scenario.requiresApproval||scenario.steps.some(a=>a.type!=="navigate"))throw new Blocked()
      await policy.authorize(safeUrl(scenario.startUrl))
      const name=randomUUID()+".spec.ts"
      const data=Buffer.from(JSON.stringify({scenario,origins:c.allowedOrigins})).toString("base64")
      // The generated file is data for manual review. GhostQA never loads it.
      const source='import { test } from "node:test"\nimport { replay } from "./apps/worker/src/browser/index"\ntest("GhostQA replay", async () => replay("'+data+'"))\n'
      await mkdir(c.artifactsDir,{recursive:true,mode:0o700})
      await writeFile(join(c.artifactsDir,name),source,{flag:"wx",mode:0o600,signal:policy.signal})
      return name
    }
  }
}
export function createBrowserEngine():ScopedEngine {
  const blocked=async():Promise<never>=>{throw new Blocked()}
  return {withPolicy:guarded,execute:blocked,explore:blocked,verify:blocked,writeSpec:blocked}
}
export async function replay(data:string){
  const {scenario,origins}=JSON.parse(Buffer.from(data,"base64").toString())
  const s=TestScenarioSchema.parse(scenario)
  const config=RunConfigSchema.parse({baseUrl:s.startUrl,allowedOrigins:origins,maxPages:1,maxDepth:0,allowSensitive:false,runId:"replay",artifactsDir:"artifacts/replay-"+randomUUID()})
  const engine=guarded({signal:AbortSignal.timeout(35000),authorize:url=>authorizeUrl(url,config.allowedOrigins)})
  const result=await engine.execute(s,config,()=>{})
  if(result.status!=="passed")throw Error("GhostQA: "+result.status)
}
