import { Server } from "socket.io"
import { requireAuth } from "../apps/api/src/index"
import { it, expect, vi } from "vitest"
import { randomBytes } from "node:crypto"
import { once } from "node:events"
import type { AddressInfo } from "node:net"
import { chromium } from "playwright"
import express from "express"
import mongoose from "mongoose"
import { createApp, getOwnedProject } from "../apps/api/src/index"
import { authorizeUrl } from "@ghostqa/contracts/origins"

it.skipIf(!process.env.TEST_MONGO_URI)("registers in Chromium, exercises owner-only CRUD and signs in again", async () => {
  vi.stubEnv("JWT_SECRET", randomBytes(40).toString("hex"))
  vi.stubEnv("NODE_ENV", "development")
  vi.stubEnv("ALLOW_LOCALHOST", "true")
  const dbName = "ghostqa_test_" + randomBytes(12).toString("hex")
  await mongoose.connect(process.env.TEST_MONGO_URI!, { dbName, serverSelectionTimeoutMS: 5000 })
  let joined = false
  let ownerToken = ""
  const server = createApp(app => {
    app.use(express.static("apps/web/dist"))
    app.post("/api/runs", requireAuth, async (req, res) => {
      if (!await getOwnedProject(req.body.projectId, req.userId!)) { res.sendStatus(403); return }
      ownerToken = req.get("authorization")!.slice(7)
      res.json({ runId: "fixture" })
    })
    app.get("/api/runs/fixture", requireAuth, (_req, res) => res.json({ status: "completed", summary: { siteMap: { pages: [], edges: [] }, scenarios: [], results: [], bugs: [] } }))
    app.get("/api/runs/fixture/bugs", requireAuth, (_req, res) => res.json([]))
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  const io = new Server(server)
  io.on("connection", socket => {
    socket.on("run:join", id => {
      if (!ownerToken || socket.handshake.auth.token !== ownerToken || id !== "fixture") return
      joined = true
      socket.emit("run:event", { runId: id, at: new Date().toISOString(), agent: "supervisor", type: "finished", message: "Fixture finished" })
    })
  })
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port
  const browser = await chromium.launch({ timeout: 10000 })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.route("**/*", async route => {
      const url = route.request().url()
      if (new URL(url).origin !== base) return route.abort()
      await authorizeUrl(url, [base])
      await route.continue()
    })
    await page.goto(base)
    await page.getByText("Create account").click()
    const password = randomBytes(15).toString("hex")
    async function fill() {
      await page.getByLabel("Email", { exact: true }).fill("one@example.org")
      await page.getByLabel(/Password/).fill(password)
    }
    await fill()
    await page.getByText("Register").click()
    await page.getByRole("button", { name: /Add project/ }).click()
    await page.getByLabel("Project name").fill("Sample")
    await page.getByLabel("Website you own").fill(base)
    await page.getByRole("checkbox").check()
    await page.getByText("Save").click()
    await page.getByText("Sample").waitFor()
    const token = await page.evaluate(() => sessionStorage.getItem("token"))
    const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" }
    const projects = base + "/api/projects"
    const [project] = await (await fetch(projects, { headers })).json()
    const endpoint = projects + "/" + project.id
    const owner = await mongoose.connection.collection("users").findOne({ email: "one@example.org" })
    expect((await getOwnedProject(project.id, String(owner?._id)))?.baseUrl).toBe(base)
    expect(await getOwnedProject(project.id, "000000000000000000000000")).toBeNull()
    expect((await fetch(endpoint)).status).toBe(401)
    const other = await (await fetch(base + "/api/auth/register", { method: "POST", headers, body: JSON.stringify({ email: "two@example.org", password }) })).json()
    const body = JSON.stringify({ name: "Change", baseUrl: base, allowedOrigins: [base] })
    for (const method of ["GET", "PUT", "DELETE"]) {
      const res = await fetch(endpoint, { method, headers: { ...headers, Authorization: "Bearer " + other.token }, body: method === "PUT" ? body : undefined })
      expect(res.status).toBe(404)
    }
    expect((await fetch(endpoint, { method: "PUT", headers, body: body.replaceAll(base, "http://169.254.169.254") })).status).toBe(400)
    await page.getByText("Edit", { exact: true }).click()
    await page.getByLabel("Project name").fill("Updated")
    await page.getByRole("checkbox").check()
    await page.getByText("Save").click()
    await page.getByText("Updated").waitFor()
    await page.getByText("Sign out").click()
    await fill()
    await page.getByRole("button", { name: "Sign in" }).click()
    await page.getByText("Updated").waitFor()
    await page.getByText("Start run").click()
    await page.getByText(/Fixture finished/).waitFor()
    expect(joined).toBe(true)
    await page.getByText(/Site map/).waitFor()
    page.once("dialog", d => d.accept())
    await page.getByText("Delete", { exact: true }).click()
    await page.getByText(/Add a website/).waitFor()
    expect((await fetch(endpoint, { headers })).status).toBe(404)
  } finally {
    await browser.close()
    await io.close()
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
    vi.unstubAllEnvs()
  }
}, 45000)
