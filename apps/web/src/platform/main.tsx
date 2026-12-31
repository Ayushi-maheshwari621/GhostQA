import { Alert, AlertTitle, AlertDescription } from "./ui/alert"
import { Run } from "./Run"
import { useState, useEffect, type FormEvent } from "react"
import { createRoot } from "react-dom/client"
import { api, type Project } from "./api"
import "./style.css"

function Workspace() {
  const [token, session] = useState(sessionStorage.getItem("token"))
  const [register, mode] = useState(false)
  const [projects, list] = useState<Project[]>([])
  const [editing, edit] = useState<Partial<Project> | null>(null)
  const [busy, loading] = useState(false)
  const [error, warn] = useState("")
  async function task(fn: () => Promise<void>) {
    loading(true); warn("")
    try { await fn() } catch (e) { warn(e instanceof Error ? e.message : "Request failed") } finally { loading(false) }
  }
  async function refresh() { list(await api<Project[]>("projects")) }
  useEffect(() => { if (token) void task(refresh) }, [token])
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    void task(async () => {
      if (!token) {
        const auth = await api<{ token: string }>("auth/" + (register ? "register" : "login"), "POST", fields)
        sessionStorage.setItem("token", auth.token); session(auth.token); return
      }
      const allowedOrigins = Array.from(new Set([new URL(String(fields.baseUrl)).origin, ...String(fields.origins).split(",").map(o => o.trim()).filter(Boolean)]))
      await api(editing?.id ? "projects/" + editing.id : "projects", editing?.id ? "PUT" : "POST", { name: fields.name, baseUrl: fields.baseUrl, instructions: fields.instructions, allowedOrigins })
      edit(null); await refresh()
    })
  }
  return <main>
    <header className="bar"><strong className="brand">GhostQA</strong>{token && <button className="quiet" disabled={busy} onClick={() => { sessionStorage.removeItem("token"); location.reload() }}>Sign out</button>}</header>
    {error && <Alert><AlertTitle>Request failed</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}{busy && <p role="status">Working…</p>}
    {!token ? <form onSubmit={submit} className="auth">
      <h1>{register ? "Create account" : "Sign in"}</h1>
      <label>Email<input type="email" name="email" required /></label>
      <label>Password · 10 to 72 bytes<input type="password" name="password" minLength={10} required /></label>
      <button disabled={busy}>{register ? "Register" : "Sign in"}</button>
      <button type="button" className="quiet" onClick={() => mode(!register)}>{register ? "Back to sign in" : "Create account"}</button></form> :
      <>
        <section className="heading"><h1>Projects</h1><button disabled={busy} onClick={() => edit({})}>+ Add project</button></section>
        {editing && <form className="editor" key={editing.id ?? "new"} onSubmit={submit}><h2>{editing.id ? "Edit" : "New"} project</h2>
          <label>Project name<input name="name" defaultValue={editing.name} required maxLength={100} /></label>
          <label>Website you own<input name="baseUrl" type="url" defaultValue={editing.baseUrl} required /></label>
          <label>Additional allowed origins · comma separated<input name="origins" defaultValue={editing.allowedOrigins?.filter(o => o !== new URL(editing.baseUrl!).origin).join(", ")} /></label>
          <label>Requirements<small className="block">Use public text only. Example: Expect text https://example.org/ :: Welcome</small><textarea rows={3} name="instructions" defaultValue={editing.instructions} maxLength={4000} /></label>
          <label><input type="checkbox" required /> I have permission to test these sites.</label>
          <button disabled={busy}>Save</button><button type="button" className="quiet" onClick={() => edit(null)}>Cancel</button></form>}
        {!busy && !error && !projects.length && !editing && <article className="empty">Add a website you own to start testing.</article>}
        {projects.map(p => <article className="project" key={p.id}><div className="project-head"><div><h2>{p.name}</h2><p>{p.baseUrl}</p></div><div className="tools">
          <button className="quiet" onClick={() => edit(p)}>Edit</button>
          <button className="quiet danger" disabled={busy} onClick={() => { if (confirm("Delete " + p.name + "?")) void task(async () => { await api("projects/" + p.id, "DELETE"); edit(null); await refresh() }) }}>Delete</button></div></div>
          <Run project={p.id} /></article>)}</>}
  </main>
}
createRoot(document.getElementById("root")!).render(<Workspace />)
