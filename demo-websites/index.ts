import { createServer } from "node:http"
import { pathToFileURL } from "node:url"

export function demo(clean = false) {
  return createServer((req,res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname
    res.setHeader("Cache-Control","no-store")
    res.setHeader("Content-Security-Policy","default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'")
    if(path === "/receipt.svg"){
      res.writeHead(clean ? 200 : 500, {"Content-Type":"image/svg+xml"})
      res.end(clean ? '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="30" cy="30" r="24" fill="teal"/></svg>' : "")
      return
    }
    const login = path === "/"
    if (!login && path !== "/checkout") { res.writeHead(404); res.end(); return }
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"})
    res.end(`<!doctype html><html lang="en"><title>Juniper Goods · ${login?"Login":"Checkout"}</title>
      <style>body{font:18px system-ui;max-width:600px;margin:8vh auto;background:#f4f2ed;color:#17423c}form{padding:34px;background:white;border:1px solid #ccc;border-radius:16px}input,button{display:block;margin:8px 0 20px;padding:12px;border:1px solid teal;border-radius:6px}button{background:#17423c;color:white}a{color:teal}</style>
      <nav>Juniper Goods · <a href="/">Login</a> · <a href="/checkout">Checkout</a></nav>
      ${login?`<h1>Welcome back</h1><form action="/checkout"><label>Email<input type="email" data-testid="email" required></label><label>Password<input type="password" required></label><button>Sign in</button></form>${clean?"<p>Reset password</p>":""}`:
      `<h1>Checkout</h1><form action="/checkout"><img alt="Receipt preview" src="/receipt.svg"><p>Stoneware mug · $24</p><label>Delivery address<input required data-testid="address"></label><button>Place order</button></form>`}
      <footer>Local demo only · No credentials or orders are stored.</footer></html>`)
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for(const [port,clean] of [[4310,false],[4311,true]] as const)
    demo(clean).listen(port,"127.0.0.1",()=>console.log(JSON.stringify({port,clean})))
}
