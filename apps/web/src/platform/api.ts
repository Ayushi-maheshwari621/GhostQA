export type Project = { id: string, name: string, baseUrl: string, allowedOrigins: string[], instructions: string }
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch("/api/" + path, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + sessionStorage.getItem("token") }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Error(data?.error ?? "Service unavailable")
  return data
}
