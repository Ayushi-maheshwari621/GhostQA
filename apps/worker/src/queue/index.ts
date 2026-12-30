import {startup} from "../../../runtime"
await startup("worker")
const {worker}=await import("./worker")
const shutdown=new AbortController()
process.once("SIGTERM",()=>shutdown.abort())
process.once("SIGINT",()=>shutdown.abort())
await worker(shutdown.signal)
