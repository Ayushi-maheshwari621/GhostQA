import { chromium, type Page } from "playwright"
import { randomUUID } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { NetworkError, RunConfig } from "@ghostqa/contracts"
import { bounded, type BrowserPolicy } from "../graph/control"
import { Blocked,policyFor,readResource } from "./transport"

export async function session<T>(config:RunConfig,parent:BrowserPolicy,fn:(s:{
  page:Page; go:(url:string)=>Promise<void>; shot:()=>Promise<string>
  consoleErrors:string[]; networkErrors:NetworkError[]; check:()=>void
})=>Promise<T>){
  return bounded(parent.signal,30000,async signal=>{
    const policy=policyFor(config,{signal,authorize:parent.authorize})
    const browser=await chromium.launch({chromiumSandbox:true,timeout:8000,args:["--disable-background-networking","--disable-dns-prefetch","--proxy-server=http://127.0.0.1:0","--proxy-bypass-list=<-loopback>"]})
    const close=()=>{void browser.close().catch(()=>undefined)}
    signal.addEventListener("abort",close,{once:true})
    try {
      signal.throwIfAborted()
      const context=await browser.newContext({javaScriptEnabled:false,offline:true,serviceWorkers:"block",acceptDownloads:false})
      context.setDefaultTimeout(2500)
      context.setDefaultNavigationTimeout(12000)
      const page=await context.newPage()
      let pending:Awaited<ReturnType<typeof readResource>>|undefined
      let unsafe=false,requests=0
      const consoleErrors:string[]=[],networkErrors:NetworkError[]=[]
      const check=()=>{signal.throwIfAborted();if(unsafe)throw new Blocked()}
      context.on("page",popup=>{unsafe=true;void popup.close().catch(()=>undefined)})
      page.on("console",msg=>{
        if(msg.type()==="error" && !/Content Security Policy|Failed to load resource/i.test(msg.text()) && consoleErrors.length<20) consoleErrors.push("Browser console error")
      })
      await context.route("**/*",async route=>{
        const r=route.request()
        try{
          check()
          if(++requests>80||r.method()!=="GET"||r.frame()!==page.mainFrame()) throw new Blocked()
          if(r.isNavigationRequest()){
            if(!pending||r.url()!==pending.url) throw new Blocked()
            const resource=pending
            pending=undefined
            await route.fulfill({status:200,contentType:"text/html; charset=utf-8",body:resource.body,
              headers:{"Content-Security-Policy":"default-src 'none'; img-src http: https:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; sandbox","X-DNS-Prefetch-Control":"off"}})
            return
          }
          if(r.resourceType()!=="image")return await route.abort()
          const asset=await readResource(r.url(),policy)
          if(asset.status>=400)networkErrors.push({url:asset.url,status:asset.status,method:"GET"})
          // Preserve response status without rendering untrusted pixels or SVG.
          await route.fulfill({status:asset.status,contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64")})
        }catch{unsafe=true;await route.abort().catch(()=>undefined)}
      })
      async function go(url:string){
        pending=await readResource(url,policy)
        if(pending.type!=="text/html"||pending.status!==200)throw new Blocked()
        const final=pending.url
        await page.goto(final,{waitUntil:"load"})
        if(page.url()!==final||pending)throw new Blocked()
        check()
      }
      async function shot(){
        check()
        await mkdir(config.artifactsDir,{recursive:true,mode:0o700})
        const file=randomUUID()+".png"
        const pixels=await page.screenshot({timeout:4000,animations:"disabled",mask:[page.locator("input,textarea,select,svg,canvas,video,object,embed,iframe,pre,code,[contenteditable]"),page.getByText(/password|token|secret|bearer|cookie|@|[a-z0-9_-]{20,}/i)],
          style:"*,*::after,*::before { -webkit-text-fill-color: transparent !important; color: transparent !important; text-shadow:none!important; background-image:none!important; } h1,h2,button,nav a { -webkit-text-fill-color:#243548!important; }"})
        await writeFile(join(config.artifactsDir,file),pixels,{flag:"wx",mode:0o600,signal})
        return file
      }
      const result=await fn({page,go,shot,networkErrors,consoleErrors,check})
      check()
      return result
    }finally{signal.removeEventListener("abort",close);await browser.close()}
  })
}
