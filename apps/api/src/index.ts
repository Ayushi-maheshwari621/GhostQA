import {permitted,replaceGrants} from "../../ownership"
import express, { type RequestHandler, type ErrorRequestHandler } from "express"
import mongoose, { Schema } from "mongoose"
import bcrypt from "bcryptjs"
import jwt from "jsonwebtoken"
import { z } from "zod"
import { validateScope, UnsafeOrigin } from "@ghostqa/contracts/origins"

declare module "express-serve-static-core" { interface Request { userId?: string } }
const id = z.string().regex(/^[a-f0-9]{24}$/)
const credentials = z.strictObject({ email: z.email().max(254).toLowerCase(), password: z.string().min(10).refine(p => Buffer.byteLength(p) <= 72) })
const project = z.strictObject({ name: z.string().trim().min(1).max(100), baseUrl: z.url({ protocol: /^https?$/ }).max(2048), allowedOrigins: z.array(z.url({ protocol: /^https?$/ }).max(2048)).min(1).max(10), instructions: z.string().max(4000).default("") })
const Users = mongoose.model("User", new Schema({ email: { type: String, required: true, unique: true }, hash: { type: String, required: true } }))
export async function setOrigins(input:unknown){
  const {email,origins}=z.strictObject({email:credentials.shape.email,origins:z.array(z.string()).max(10)}).parse(input)
  const user=await Users.findOne({email},"_id")
  if(!user)throw Error("Unknown account")
  return replaceGrants(user.id,origins)
}
export async function provision(input:unknown){
  const {email,password}=credentials.parse(input)
  await Users.init()
  await Users.create({email,hash:await bcrypt.hash(password,12)})
}
const Projects = mongoose.model("Project", new Schema({ owner: { type: String, index: true, required: true }, name: String, baseUrl: String, allowedOrigins: [String], instructions: String }, { timestamps: true }))
function secret() { return z.string().min(32).parse(process.env.JWT_SECRET) }
export function authenticate(token: string) {
  const payload = jwt.verify(token, secret(), { algorithms: ["HS256"], issuer: "ghostqa", maxAge: "2h" })
  if(typeof payload === "string" || !payload.exp)throw Error("Invalid session")
  return {userId:id.parse(payload.sub), expires:payload.exp*1000}
}
export const requireAuth: RequestHandler = (req, res, next) => {
  try {
    const token = req.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? ""
    req.userId = authenticate(token).userId
  } catch { res.status(401).json({ error: "Sign in again" }); return }
  next()
}
export async function getOwnedProject(projectId: string, userId: string) {
  if (!id.safeParse(projectId).success || !id.safeParse(userId).success) return null
  const doc = await Projects.findOne({ _id: projectId, owner: userId }).lean()
  if (!doc) return null
  const { baseUrl, allowedOrigins, instructions } = project.parse({ name: doc.name, baseUrl: doc.baseUrl, allowedOrigins: doc.allowedOrigins, instructions: doc.instructions })
  return { id: projectId, baseUrl, allowedOrigins, instructions }
}
const Buckets=mongoose.model("AuthBucket",new Schema({
  _id:String,hits:Number,expires:{type:Date,expires:0}
}))
export async function allowLogin(ip:string,now=Date.now()){
  const minute=Math.floor(now/60000)
  const result=await Buckets.findOneAndUpdate({_id:minute+"-"+ip},
    {$inc:{hits:1},$setOnInsert:{expires:new Date((minute+2)*60000)}},
    {upsert:true,returnDocument:"after"})
  return result.hits!<=30
}
export function createApp(integrate?: (app: express.Express) => void) {
  secret()
  const app = express()
  app.disable("x-powered-by")
  app.use((req,res,next)=>{
    res.set({"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY",
      "Content-Security-Policy":"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' blob:; connect-src 'self'"})
    if(req.path.startsWith("/api/"))res.set("Cache-Control","no-store")
    next()
  })
  app.use(express.json({ limit: "32kb" }))
  for (const mode of ["register", "login"]) {
    app.post("/api/auth/" + mode, async (req, res) => {
      if(mode==="register" && process.env.NODE_ENV==="production"){
        res.status(403).json({error:"Registration disabled. Contact the operator."});return
      }
      const ip = req.ip ?? "unknown"
      if (!await allowLogin(ip)) { res.status(429).json({ error: "Try again in a minute" }); return }
      const { email, password } = credentials.parse(req.body)
      const user = mode === "register" ? await Users.create({ email, hash: await bcrypt.hash(password, 12) }) : await Users.findOne({ email })
      if (!user || (mode === "login" && !await bcrypt.compare(password, user.hash))) { res.status(401).json({ error: "Invalid credentials" }); return }
      res.json({ token: jwt.sign({}, secret(), { subject: String(user._id), issuer: "ghostqa", expiresIn: "2h" }) })
    })
  }
  const router = express.Router()
  router.use(requireAuth)
  const view = (doc: { _id: unknown, name?: string | null, baseUrl?: string | null, allowedOrigins?: string[], instructions?: string | null }) => ({ id: String(doc._id), name: doc.name, baseUrl: doc.baseUrl, allowedOrigins: doc.allowedOrigins, instructions: doc.instructions })
  router.get("/", async (req, res) => { res.json((await Projects.find({ owner: req.userId }).sort({ updatedAt: -1 }).lean()).map(view)) })
  const save: RequestHandler = async (req, res) => {
    const data = project.parse(req.body)
    if(process.env.NODE_ENV==="production" && !await permitted(req.userId!,data.allowedOrigins)){
      res.status(403).json({error:"Origin grant or DNS verification missing"});return
    }
    await validateScope(data.baseUrl, data.allowedOrigins)
    const doc = req.method === "POST" ? await Projects.create({ ...data, owner: req.userId }) : await Projects.findOneAndUpdate({ _id: id.parse(req.params.id), owner: req.userId }, { $set: data }, { returnDocument: "after" })
    if (!doc) { res.sendStatus(404); return }
    res.status(req.method === "POST" ? 201 : 200).json(view(doc))
  }
  router.post("/", save)
  router.put("/:id", save)
  router.get("/:id", async (req, res) => {
    const doc = await Projects.findOne({ _id: id.parse(req.params.id), owner: req.userId })
    if (!doc) { res.sendStatus(404); return }
    res.json(view(doc))
  })
  router.delete("/:id", async (req, res) => {
    const removed = await Projects.deleteOne({ _id: id.parse(req.params.id), owner: req.userId })
    res.sendStatus(removed.deletedCount ? 204 : 404)
  })
  app.use("/api/projects", router)
  integrate?.(app)
  app.use((_req, res) => { res.status(404).json({ error: "Endpoint unavailable" }) })
  const errors: ErrorRequestHandler = (err, _req, res, _next) => {
    void _next
    const status = err instanceof UnsafeOrigin || err instanceof z.ZodError || err.status === 400 ? 400 : err.code === 11000 ? 409 : err.status === 413 ? 413 : 500
    console.error(JSON.stringify({ event: "request_error", status }))
    res.status(status).json({ error: status === 400 ? "Invalid input or blocked origin" : status === 409 ? "Email already registered" : "Request failed" })
  }
  app.use(errors)
  return app
}
