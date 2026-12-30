import {startup} from "../../runtime"
import express from "express"
import mongoose from "mongoose"
import {createApp} from "./index"
import {resolve} from "node:path"
import {access} from "node:fs/promises"

const port=await startup("api")
const {routes}=await import("./runs")
const {attachSockets}=await import("./sockets")
const {health}=await import("./health")
const production=process.env.NODE_ENV==="production"
const dist=resolve("apps/web/dist")
if(production)await access(resolve(dist,"index.html"))
const app=createApp(api=>{
  health(api)
  api.use("/api/runs",routes)
  if(production)api.use(express.static(dist,{index:"index.html",redirect:false}))
})
await mongoose.connect(process.env.MONGO_URI??"mongodb://127.0.0.1:27017/ghostqa",{serverSelectionTimeoutMS:5000})
await Promise.all(Object.values(mongoose.models).map(m=>m.init()))
const server=app.listen(port,"127.0.0.1",()=>console.info(JSON.stringify({event:"listening",port})))
server.requestTimeout=30_000
server.headersTimeout=10_000
const io=attachSockets(server)
let closing=false
async function shutdown(){
  if(closing)return
  closing=true
  const deadline=setTimeout(()=>process.exit(1),15_000).unref()
  try{await io.close();await mongoose.disconnect()}
  finally{clearTimeout(deadline)}
}
process.once("SIGTERM",shutdown)
process.once("SIGINT",shutdown)
