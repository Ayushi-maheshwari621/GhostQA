import mongoose from "mongoose"
import { createApp } from "./index"
const app = createApp()
await mongoose.connect(process.env.MONGO_URI ?? "mongodb://127.0.0.1:27017/ghostqa", { serverSelectionTimeoutMS: 5000 })
await Promise.all(Object.values(mongoose.models).map(m => m.init()))
app.listen(4000, "127.0.0.1", () => console.info(JSON.stringify({ event: "listening", port: 4000 })))
