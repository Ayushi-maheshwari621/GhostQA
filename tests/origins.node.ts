import { test } from "node:test"
import assert from "node:assert/strict"
import { authorizeUrl, validateScope, UnsafeOrigin } from "../packages/contracts/src/origins.ts"

// These tests use only IP literals or inputs rejected before resolution.
test("allows a public IP on its precise HTTP origin", async () => {
  assert.deepEqual(await authorizeUrl("https://1.1.1.1/page", ["https://1.1.1.1"]), ["1.1.1.1"])
})
test("rejects changed redirect origins and ambiguous URLs", async () => {
  for (const value of ["http://1.1.1.1", "https://1.1.1.1:8443", "https://1.0.0.1",
    "https:1.1.1.1", "https:///1.1.1.1", "https://1.1.1.1\\x", "https://1.1.1.1\n",
    "https://a:b@1.1.1.1", "file:///tmp"]) {
    await assert.rejects(authorizeUrl(value, ["https://1.1.1.1"]), UnsafeOrigin)
  }
})
test("rejects private and metadata addresses even on the allowlist", async () => {
  for (const host of ["10.0.0.1", "172.16.1.2", "192.168.0.2", "169.254.169.254",
    "0xa9fea9fe", "100.100.100.200", "168.63.129.16", "[::ffff:10.0.0.1]", "[fd00::1]"]) {
    const url = new URL("http://" + host)
    await assert.rejects(authorizeUrl(url.href, [url.origin]), UnsafeOrigin)
  }
})
test("requires both localhost switches and an exact allowed port", async () => {
  const local = "http://127.0.0.1:5000"
  const saved = { ...process.env }
  try {
    process.env.NODE_ENV = "production"
    process.env.ALLOW_LOCALHOST = "true"
    await assert.rejects(validateScope(local, [local]), UnsafeOrigin)
    process.env.NODE_ENV = "development"
    process.env.ALLOW_LOCALHOST = "false"
    await assert.rejects(validateScope(local, [local]), UnsafeOrigin)
    process.env.ALLOW_LOCALHOST = "true"
    await validateScope(local, [local])
    await assert.rejects(authorizeUrl("http://127.0.0.1:5001", [local]), UnsafeOrigin)
  } finally {
    for (const key of ["NODE_ENV", "ALLOW_LOCALHOST"]) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  }
})
