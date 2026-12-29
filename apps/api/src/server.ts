import { routes } from "./runs"
import { attachSockets } from "./sockets"
import mongoose from "mongoose"
import { createApp } from "./index"
const app = createApp(api => api.use("/api/runs", routes))
await mongoose.connect(process.env.MONGO_URI ?? "mongodb://127.0.0.1:27017/ghostqa", { serverSelectionTimeoutMS: 5000 })
await Promise.all(Object.values(mongoose.models).map(m => m.init()))
const port = Number(process.env.PORT ?? 4000)
const server = app.listen(port, "127.0.0.1", () => console.info(JSON.stringify({ event: "listening", port })))
attachSockets(server)
