import {randomBytes} from "node:crypto"
import {Resolver} from "node:dns/promises"
import mongoose,{Schema} from "mongoose"
import {operatorAllows} from "./runtime"

const Grants=mongoose.model("OriginGrant",new Schema({
  _id:String,records:[{_id:false,origin:{type:String,required:true},value:{type:String,required:true}}]
}))
const grantId=(owner:string)=>process.env.GHOSTQA_NAMESPACE+"/"+owner
export function challenge(origin:string){
  return {origin,name:"_ghostqa."+new URL(origin).hostname,value:"ghostqa-verification="+randomBytes(32).toString("hex")}
}
// Operator CLI only. Replacing a grant rotates all challenges for this account.
export async function replaceGrants(owner:string,origins:string[]){
  if(origins.length&&!operatorAllows(origins))throw Error("Origin disabled")
  const records=[...new Set(origins)].map(challenge)
  await Grants.updateOne({_id:grantId(owner)},{$set:{records}},{upsert:true})
  return records
}
type Proof={origin:string,value:string}
export async function checkProofs(origins:string[],records:Proof[],lookup:(name:string)=>Promise<string[][]>){
  if(!operatorAllows(origins)||!origins.every(o=>records.some(r=>r.origin===o)))return false
  try{
    const verified=await Promise.all(origins.map(async origin=>{
      const record=records.find(r=>r.origin===origin)!
      if(!/^ghostqa-verification=[a-f0-9]{64}$/.test(record.value))return false
      const result=await lookup("_ghostqa."+new URL(origin).hostname+".")
      return result.some(parts=>parts.join("")===record.value)
    }))
    return verified.every(Boolean)
  }catch{return false}
}
export async function permitted(owner:string,origins:string[]){
  if(!operatorAllows(origins))return false
  if(process.env.NODE_ENV==="development"||process.env.NODE_ENV==="test")return true
  const grants=await Grants.findById(grantId(owner)).lean()
  if(!grants)return false
  const resolver=new Resolver({timeout:2000,tries:2})
  const timer=setTimeout(()=>resolver.cancel(),5000)
  try{return await checkProofs(origins,grants.records,name=>resolver.resolveTxt(name))}
  finally{clearTimeout(timer)}
}
