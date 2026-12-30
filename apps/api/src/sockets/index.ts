import type {Server as HttpServer} from "node:http"
import {Server} from "socket.io"
import {RunEventSchema} from "@ghostqa/contracts"
import {authenticate} from "../index"
import {accessible,Runs,id} from "../../../worker/src/queue/store"
import {subscribe} from "../../../worker/src/queue/transport"

export function attachSockets(server:HttpServer){
 const io=new Server(server,{maxHttpBufferSize:16384})
 io.use((socket,next)=>{
  try{
   socket.data.auth=authenticate(socket.handshake.auth.token)
   next()
  }catch{next(Error("Unauthorized"))}
 })
 io.on("connection",socket=>{
   const {expires,userId}=socket.data.auth
   const timer=setTimeout(()=>socket.disconnect(true),Math.max(0,expires-Date.now()))
   socket.on("disconnect",()=>clearTimeout(timer))
   socket.on("run:join",async(raw:unknown,ack?:unknown)=>{
     const key=id.safeParse(raw).data
     let allowed=false
     try{
       if(key && await Runs.exists({_id:key,...accessible(userId)}) && socket.connected && expires>Date.now()){
         await socket.join("run:"+key)
         allowed=true
       }
     }catch{allowed=false}
     if(typeof ack==="function")ack({allowed})
   })
 })
 const stop=subscribe("event",key=>{
   void Runs.findById(key,{events:{$slice:-1}}).lean().then(row=>{
     const event=RunEventSchema.safeParse(row?.events.at(-1)).data
     if(event?.runId===key)io.to("run:"+key).emit("run:event",event)
   }).catch(()=>console.warn(JSON.stringify({event:"event_delivery_failed"})))
 })
 server.once("close",stop)
 return io
}
