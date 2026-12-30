import {execFile} from "node:child_process"
import {promisify} from "node:util"
import {isAbsolute,resolve,sep} from "node:path"
import {realpath,stat,access,constants} from "node:fs/promises"
import {isIP} from "node:net"
import {checkAddress,parseTarget} from "@ghostqa/contracts/origins"

export function operatorAllows(origins:string[]){
  const enabled=(process.env.GHOSTQA_TEST_ORIGINS??"").split(",").map(o=>o.trim())
  return origins.length>0 && origins.every(o=>enabled.includes(o))
}

export function validateRuntime(role:"api"|"worker",env:NodeJS.ProcessEnv=process.env){
  function requireSetting(ok:unknown,name:string){
    if(!ok)throw Error("Invalid runtime setting: "+name)
  }
  requireSetting(["production","development","test"].includes(env.NODE_ENV??""),"NODE_ENV")
  requireSetting(!["LANGCHAIN_TRACING","LANGCHAIN_TRACING_V2","LANGSMITH_TRACING","LANGSMITH_TRACING_V2"].some(k=>env[k] && env[k]!=="false"),"remote tracing")
  const port=Number(env.PORT??4000)
  if(role==="api")requireSetting(Number.isInteger(port)&&port>0&&port<=65535,"PORT")
  if(env.NODE_ENV!=="production")return port
  if(env.GHOSTQA_EVIDENCE_DAYS!==undefined){
    requireSetting(/^[1-9][0-9]{0,3}$/.test(env.GHOSTQA_EVIDENCE_DAYS)&&Number(env.GHOSTQA_EVIDENCE_DAYS)<=3650,"GHOSTQA_EVIDENCE_DAYS")
  }
  requireSetting(env.NODE_TLS_REJECT_UNAUTHORIZED!=="0","TLS verification")
  requireSetting(!env.NODE_USE_ENV_PROXY || env.NODE_USE_ENV_PROXY==="0","ambient proxy")
  requireSetting(env.ALLOW_LOCALHOST==="false","ALLOW_LOCALHOST")
  if(role==="api"){
    const secret=env.JWT_SECRET??""
    requireSetting(secret.trim().length>=32 && new Set(secret).size>=12 && !/changeme|replace.me|example/i.test(secret),"JWT_SECRET")
  }
  requireSetting(/^mongodb:\/\/(?:[^@/?#\s]+@)?127\.0\.0\.1:\d{1,5}\/[a-zA-Z0-9_-]+$/.test(env.MONGO_URI??"") &&
    !/\/(admin|config|local)$/i.test(env.MONGO_URI??""),"MONGO_URI")
  requireSetting((env.REDIS_PASSWORD??"").length>=32 && new Set(env.REDIS_PASSWORD).size>=12,"REDIS_PASSWORD")
  requireSetting(/^redis:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(env.REDIS_URL??""),"REDIS_URL")
  for(const name of ["MONGO_URI","REDIS_URL"]){
    const port=Number(/:(\d+)\//.exec(env[name]!+"/")?.[1])
    requireSetting(port>0&&port<=65535,name)
  }
  requireSetting(/^[a-z0-9-]{3,48}$/.test(env.GHOSTQA_NAMESPACE??"") && env.GHOSTQA_NAMESPACE!=="local","GHOSTQA_NAMESPACE")
  requireSetting(["qwen2.5:3b","qwen2.5:7b"].includes(env.OLLAMA_MODEL??""),"OLLAMA_MODEL")
  const root=env.GHOSTQA_ARTIFACTS??""
  requireSetting(isAbsolute(root)&&root===resolve(root)&&root!==sep&&root!==process.cwd()&&!root.startsWith(process.cwd()+sep),"GHOSTQA_ARTIFACTS")
  for(const item of (env.GHOSTQA_TEST_ORIGINS??"").split(",")){
    const origin=item.trim()
    try{
      const u=parseTarget(origin)
      const host=u.hostname.replace(/^\[|\]$/g,"")
      if(isIP(host)){checkAddress(host);throw Error("DNS name required")}
      else if(!host.includes(".")||/(^|\.)(internal|local|localhost|metadata|home|lan)\.?$/i.test(host))throw Error()
      requireSetting(u.origin===origin && u.protocol==="https:","origin")
    }catch{throw Error("Invalid runtime setting: GHOSTQA_TEST_ORIGINS")}
  }
  return port
}

export async function startup(role:"api"|"worker"){
  const port=validateRuntime(role)
  if(process.env.NODE_ENV==="production"){
    const ping=async(auth:boolean)=>{
      const {stdout}=await promisify(execFile)("redis-cli",["-h","127.0.0.1","-p",new URL(process.env.REDIS_URL!).port,"--raw","PING"],{
        env:{PATH:process.env.PATH,...(auth?{REDISCLI_AUTH:process.env.REDIS_PASSWORD}:{})},timeout:3000
      })
      return stdout.trim()
    }
    if(!(await ping(false)).startsWith("NOAUTH")||await ping(true)!=="PONG")throw Error("Authenticated Redis required")
    const root=process.env.GHOSTQA_ARTIFACTS!
    const info=await stat(root)
    if(await realpath(root)!==root||!info.isDirectory()||(info.mode&0o077)!==0||info.uid!==process.getuid?.())
      throw Error("Expected private, owned artifact directory")
    await access(root,constants.R_OK|constants.X_OK|(role==="worker"?constants.W_OK:0))
  }
  return port
}
