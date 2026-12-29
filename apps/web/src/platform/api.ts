export type Project = { id: string, name: string, baseUrl: string, allowedOrigins: string[], instructions: string }
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch("/api/" + path, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + sessionStorage.getItem("token") }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Error(data?.error ?? "Service unavailable")
  return data
}

export async function artifact(id:string,name:string,signal?:AbortSignal){
 if(!/^[a-f0-9]{24}$/.test(id)||!/^([a-f0-9-]{36}|report)\.(png|spec\.ts|json|html|pdf)$/.test(name))throw Error("Invalid file")
 const response=await fetch("/api/runs/"+id+"/artifacts/"+name,{
  headers:{Authorization:"Bearer "+sessionStorage.getItem("token")},
  signal:AbortSignal.any([AbortSignal.timeout(15000),...(signal?[signal]:[])]),redirect:"error"
 })
 if(!response.ok)throw Error("Evidence unavailable")
 return response.blob()
}
