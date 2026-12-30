import {expect,it,vi} from "vitest"
import {randomBytes} from "node:crypto"
import {once} from "node:events"
import {validateRuntime} from "../apps/runtime"
import {createApp} from "../apps/api/src/index"

const env={NODE_ENV:"production",ALLOW_LOCALHOST:"false",JWT_SECRET:randomBytes(40).toString("hex"),
 REDIS_PASSWORD:randomBytes(32).toString("hex"),MONGO_URI:"mongodb://127.0.0.1:27017/ghostqa_prod",REDIS_URL:"redis://127.0.0.1:6379",
 GHOSTQA_NAMESPACE:"prod-01",GHOSTQA_TEST_ORIGINS:"https://owned.example",GHOSTQA_ARTIFACTS:"/srv/ghostqa-private",
 OLLAMA_MODEL:"qwen2.5:3b"}
it("requires explicit private production settings without resolving targets",()=>{
 expect(validateRuntime("api",env)).toBe(4000)
 expect(validateRuntime("worker",{...env,JWT_SECRET:undefined})).toBe(4000)
 for(const override of [{GHOSTQA_EVIDENCE_DAYS:"-1"},{NODE_ENV:"prod"},{ALLOW_LOCALHOST:"true"},{JWT_SECRET:"a".repeat(64)},
   {REDIS_PASSWORD:""},{MONGO_URI:""},{REDIS_URL:"redis://other:6379"},{GHOSTQA_NAMESPACE:"local"},{GHOSTQA_ARTIFACTS:"artifacts"},
   {OLLAMA_MODEL:"cloud"},{LANGSMITH_TRACING:"true"},{PORT:"0"}]){
   expect(()=>validateRuntime("api",{...env,...override})).toThrow()
 }
 for(const origin of ["","*","https://127.0.0.1","https://169.254.169.254","http://owned.example","https://owned.example/path"]){
   expect(()=>validateRuntime("worker",{...env,GHOSTQA_TEST_ORIGINS:origin})).toThrow()
 }
})
it("disables production self-registration and prevents caching API responses",async()=>{
 vi.stubEnv("NODE_ENV","production");vi.stubEnv("JWT_SECRET",env.JWT_SECRET)
 const server=createApp().listen(0,"127.0.0.1")
 try{
   await once(server,"listening")
   const addr=server.address()
   if(!addr||typeof addr==="string")throw Error()
   const response=await fetch("http://127.0.0.1:"+addr.port+"/api/auth/register",{method:"POST"})
   expect(response.status).toBe(403)
   expect(response.headers.get("cache-control")).toBe("no-store")
   expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
 }finally{server.close();vi.unstubAllEnvs()}
})

it("requires independent exact DNS proofs for all enabled origins without external lookups",async()=>{
 const {challenge,checkProofs}=await import("../apps/ownership")
 const a=challenge("https://owned.example"),b=challenge("https://owned.example:8443")
 vi.stubEnv("GHOSTQA_TEST_ORIGINS",[a.origin,b.origin].join(","))
 try{
   const lookup=vi.fn(async()=>[[a.value.slice(0,20),a.value.slice(20)],[b.value]])
   expect(await checkProofs([a.origin,b.origin],[a],lookup)).toBe(false)
   expect(await checkProofs(["https://disabled.example"],[a],lookup)).toBe(false)
   expect(lookup).not.toHaveBeenCalled()
   expect(await checkProofs([a.origin,b.origin],[a,b],lookup)).toBe(true)
   expect(lookup).toHaveBeenCalledWith("_ghostqa.owned.example.")
   expect(await checkProofs([a.origin],[challenge(a.origin)],lookup)).toBe(false)
   expect(await checkProofs([a.origin],[a],async()=>{throw Error()})).toBe(false)
 }finally{vi.unstubAllEnvs()}
})

it("isolates both Chromium launch paths from application credentials",async()=>{
 const {isolatedLaunch}=await import("../apps/worker/src/browser/launch")
 vi.stubEnv("JWT_SECRET","test-only")
 vi.stubEnv("REDIS_PASSWORD","test-only")
 vi.stubEnv("MONGO_URI","test-only")
 try{
   const launch=isolatedLaunch(8000)
   expect(launch.chromiumSandbox).toBe(true)
   expect(JSON.stringify(launch.env)).not.toContain("test-only")
 }finally{vi.unstubAllEnvs()}
})
