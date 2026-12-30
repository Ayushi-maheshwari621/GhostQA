import {createHash} from "node:crypto"
import type {TestScenario} from "@ghostqa/contracts"
import mongoose,{Schema} from "mongoose"
import { resolve,join } from "node:path"
import { mkdir,realpath } from "node:fs/promises"
import { z } from "zod"

export const id=z.string().regex(/^[a-f0-9]{24}$/)
export const statuses=["queued","running","completed","cancelled","failed"] as const
export const namespace=process.env.GHOSTQA_NAMESPACE??"local"
export const queueLifetime=30*60_000
const schema=new Schema({
  slot:Number, evidenceUntil:Date,
  namespace:{type:String,default:namespace}, claimedAt:Date,
  expiresAt:{type:Date,default:()=>new Date(Date.now()+queueLifetime)},
  reconcileAt:{type:Date,default:()=>new Date(Date.now()+60_000)},
  owner:{type:String,required:true,index:true},projectId:{type:String,required:true,index:true},
  status:{type:String,enum:statuses,required:true,default:"queued"},
  scope:String,approvedActions:{type:[String],default:[]},
  events:{type:[Schema.Types.Mixed],default:[]},summary:Schema.Types.Mixed
},{timestamps:true})
schema.index({namespace:1,status:1,reconcileAt:1})
schema.index({namespace:1,status:1,claimedAt:1})
schema.index({owner:1,projectId:1,_id:-1})
// Mongo arbitrates admission across API replicas. Terminal rows release the slot.
schema.index({owner:1,slot:1},{unique:true,partialFilterExpression:{slot:{$exists:true},status:{$in:["queued","running"]}}})
export const Runs=mongoose.model("Run",schema)
export function accessible(owner:string){
  return {owner,$or:[{evidenceUntil:{$exists:false}},{evidenceUntil:{$gt:new Date()}}]}
}
export async function reserveRun(data:{projectId:string,owner:string,scope:string,approvedActions:string[]}){
  await Runs.init()
  const days=process.env.NODE_ENV==="production"?Number(process.env.GHOSTQA_EVIDENCE_DAYS):0
  const evidenceUntil=days?new Date(Date.now()+days*86400000):undefined
  for(let slot=0;slot<5;slot++){
    try{return await Runs.create({...data,slot,evidenceUntil})}
    catch(err){
      if(!(err instanceof mongoose.mongo.MongoServerError && err.code===11000 && err.keyPattern?.slot))throw err
    }
  }
  return null
}
export function scopeKey(project:{baseUrl:string,allowedOrigins:string[],instructions:string}){
  return createHash("sha256").update(JSON.stringify([project.baseUrl,project.allowedOrigins,project.instructions])).digest("hex")
}
export function actionKey(c:TestScenario){
  // Rank and generated case numbers may change on re-planning.
  return createHash("sha256").update(JSON.stringify([c.startUrl,c.name,c.category,c.steps,c.assertions,c.requiresApproval])).digest("hex")
}
export const artifactRoot=resolve(process.env.GHOSTQA_ARTIFACTS??"artifacts")
export async function runDir(key:string,create=false){
  const path=join(artifactRoot,id.parse(key))
  if(create)await mkdir(artifactRoot,{recursive:true,mode:0o700})
  if(await realpath(artifactRoot)!==artifactRoot)throw Error("Unsafe artifact root")
  if(create)await mkdir(path,{mode:0o700})
  if(await realpath(path)!==path)throw Error("Unsafe artifact path")
  return path
}
