import mongoose from "mongoose"
import {startup} from "../../runtime"
import {provision,setOrigins} from "./index"

try{
  if(process.env.NODE_ENV!=="production"||process.stdin.isTTY)throw Error()
  await startup("api")
  let json=""
  process.stdin.setEncoding("utf8")
  for await(const part of process.stdin){
    json+=part
    if(json.length>4096)throw Error()
  }
  await mongoose.connect(process.env.MONGO_URI!,{serverSelectionTimeoutMS:5000})
  if(process.argv[2]==="--set-origins"){
    console.info(JSON.stringify({records:await setOrigins(JSON.parse(json))}))
  }else if(!process.argv[2]){
    await provision(JSON.parse(json))
    console.info(JSON.stringify({event:"account_created"}))
  }else throw Error()
}catch{
  console.error(JSON.stringify({event:"provisioning_failed"}))
  process.exitCode=1
}finally{await mongoose.disconnect()}
