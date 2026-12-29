import {worker} from "./worker"
const shutdown=new AbortController()
process.once("SIGTERM",()=>shutdown.abort())
process.once("SIGINT",()=>shutdown.abort())
await worker(shutdown.signal)
