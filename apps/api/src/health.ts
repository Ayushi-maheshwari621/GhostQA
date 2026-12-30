import type {Express} from "express"
import mongoose from "mongoose"
import {Ollama} from "@ghostqa/llm"
import {statfs} from "node:fs/promises"
import {jobQueue} from "../../worker/src/queue/transport"

async function ready(){
  const db=mongoose.connection.db
  if(!db||mongoose.connection.readyState!==1)return false
  await db.command({ping:1},{timeoutMS:1500})
  if(process.env.NODE_ENV==="production"){
    const disk=await statfs(process.env.GHOSTQA_ARTIFACTS!)
    if(disk.bavail*disk.bsize<512*1024*1024)return false
    await new Ollama().checkLocal(AbortSignal.timeout(2500))
  }
  const queue=jobQueue()
  try{return await queue.getWorkersCount()>0 && !await queue.isPaused()}
  finally{await queue.close()}
}

export function health(app:Express){
  app.get("/livez",(_req,res)=>res.sendStatus(200))
  let probe:Promise<boolean>|undefined
  app.get("/readyz",async(_req,res)=>{
    probe??=ready().catch(()=>false).finally(()=>{probe=undefined})
    let timer:NodeJS.Timeout|undefined
    try{
      const ok=await Promise.race([probe,new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),3500)})])
      res.set("Cache-Control","no-store").sendStatus(ok?200:503)
    }finally{clearTimeout(timer)}
  })
}
