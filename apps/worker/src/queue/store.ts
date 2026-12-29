import mongoose,{Schema} from "mongoose"
import { resolve,join } from "node:path"
import { mkdir,realpath } from "node:fs/promises"
import { z } from "zod"

export const id=z.string().regex(/^[a-f0-9]{24}$/)
export const statuses=["queued","running","completed","cancelled","failed"] as const
export const Runs=mongoose.model("Run",new Schema({
  owner:{type:String,required:true,index:true},projectId:{type:String,required:true,index:true},
  status:{type:String,enum:statuses,required:true,default:"queued"},
  events:{type:[Schema.Types.Mixed],default:[]},summary:Schema.Types.Mixed
},{timestamps:true}))
export const artifactRoot=resolve(process.env.GHOSTQA_ARTIFACTS??"artifacts")
export async function runDir(key:string,create=false){
  const path=join(artifactRoot,id.parse(key))
  if(create)await mkdir(artifactRoot,{recursive:true,mode:0o700})
  if(await realpath(artifactRoot)!==artifactRoot)throw Error("Unsafe artifact root")
  if(create)await mkdir(path,{mode:0o700})
  if(await realpath(path)!==path)throw Error("Unsafe artifact path")
  return path
}
