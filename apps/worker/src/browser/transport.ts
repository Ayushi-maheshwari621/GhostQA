import { get as http } from "node:http"
import { get as https } from "node:https"
import { isIP } from "node:net"
import { authorizeUrl, parseTarget } from "@ghostqa/contracts/origins"
import type { BrowserPolicy } from "../graph/control"
import type { RunConfig } from "@ghostqa/contracts"

export class Blocked extends Error {
  constructor() { super("Request blocked by browser policy") }
}
export function scrub(text: string) {
  return text.replace(/(?:password|passwd|secret|token|authorization|api[-_ ]?key|bearer|cookie)\b[^\n]*/gi,"[redacted]")
    .replace(/[\w.+-]+@[\w.-]+|[\w-]{24,}/g,"[redacted]").slice(0,2000)
}
export function safeUrl(input:string) {
  const u=parseTarget(input)
  if(u.search || u.hash || scrub(decodeURIComponent(u.pathname))!==decodeURIComponent(u.pathname)) throw new Blocked()
  if (/(?:^|[\/_.-])(delete|remove|logout|signout|unsubscribe|purchase|confirm|charge|pay|reset|destroy)(?:$|[\/_.-])/i.test(decodeURIComponent(u.pathname))) throw new Blocked()
  return u.href
}
export function policyFor(config: RunConfig, policy: BrowserPolicy): BrowserPolicy {
  return {signal:policy.signal,async authorize(raw) {
    policy.signal.throwIfAborted()
    const url=safeUrl(raw)
    const trusted=await authorizeUrl(url,config.allowedOrigins)
    const addresses=(await policy.authorize(url)).filter(ip=>trusted.includes(ip))
    policy.signal.throwIfAborted()
    if(!addresses.length) throw new Blocked()
    return addresses
  }}
}
export async function readResource(input:string,policy:BrowserPolicy,remaining=5):Promise<{
  url:string; status:number; type:string; body:Buffer
}> {
  const url=new URL(safeUrl(input))
  const [ip]=await policy.authorize(url.href)
  if(!ip||!isIP(ip))throw new Blocked()
  const host=url.hostname.replace(/^\[|\]$/g,"")
  const tls=url.protocol==="https:"
  const send=tls?https:http
  const signal=AbortSignal.any([policy.signal,AbortSignal.timeout(8000)])
  const response=await new Promise<import("node:http").IncomingMessage>((resolve,reject)=>{
    // No second hostname lookup, browser cookies, ambient credentials or redirects.
    const req=send({hostname:ip,port:url.port || (tls?443:80),path:url.pathname,
      servername: isIP(host)?undefined:host,headers:{host:url.host},agent:false,signal},resolve)
    req.on("error",reject)
  })
  const status=response.statusCode ?? 0
  if([301,302,303,307,308].includes(status)){
    response.destroy()
    if(!remaining||!response.headers.location) throw new Blocked()
    return readResource(new URL(response.headers.location,url).href,policy,remaining-1)
  }
  const chunks: Buffer[]=[]
  let size=0
  for await(const chunk of response){
    size+=chunk.length
    if(size>2_000_000) throw new Blocked()
    chunks.push(chunk)
  }
  return {url:url.href,status,type:response.headers["content-type"]?.split(";")[0] ?? "",body:Buffer.concat(chunks)}
}
