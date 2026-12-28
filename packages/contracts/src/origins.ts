import { lookup } from "node:dns/promises"
import { isIP, BlockList } from "node:net"
const nonPublic = new BlockList()
for (const cidr of ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3", "168.63.129.16/32", "2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"]) {
  const [ip, bits] = cidr.split("/")
  nonPublic.addSubnet(ip, +bits, isIP(ip) === 6 ? "ipv6" : "ipv4")
}
export class UnsafeOrigin extends Error { }
function reject(): never { throw new UnsafeOrigin("Origin is not permitted") }
export function checkAddress(ip: string, local = false) {
  if (local && process.env.NODE_ENV === "development" && process.env.ALLOW_LOCALHOST === "true" && ["127.0.0.1", "::1"].includes(ip)) return
  if (isIP(ip) === 4 && !nonPublic.check(ip)) return
  if (isIP(ip) === 6 && /^[23][0-9a-f]{3}:/i.test(ip) && !nonPublic.check(ip, "ipv6")) return
  reject()
}
export function parseTarget(input: string) {
  let url: URL
  try { url = new URL(input) } catch { return reject() }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) reject()
  return url
}
export async function authorizeUrl(input: string, allowed: string[]) {
  const u = parseTarget(input)
  if (!allowed.includes(u.origin)) reject()
  const host = u.hostname.replace(/^\[|\]$/g, "")
  const local = ["localhost", "127.0.0.1", "::1"].includes(host)
  if (local && (process.env.NODE_ENV !== "development" || process.env.ALLOW_LOCALHOST !== "true")) reject()
  if (!local && !isIP(host) && (!host.includes(".") || /(?:^|\.)(internal|local|localhost|metadata|home|lan)\.?$/i.test(host))) reject()
  const records = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(reject)
  if (!records.length) reject()
  for (const record of records) {
    if (local && !["127.0.0.1", "::1"].includes(record.address)) reject()
    checkAddress(record.address, local)
  }
  return records.map(r => r.address)
}
export async function validateScope(base: string, origins: string[]) {
  for (const o of origins) if (parseTarget(o).origin !== o) reject()
  await Promise.all([base, ...origins].map(u => authorizeUrl(u, origins)))
}
