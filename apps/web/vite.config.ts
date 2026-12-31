import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import tailwindcss from "@tailwindcss/vite"
export default defineConfig({ build: { assetsInlineLimit: 0 }, resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } }, plugins: [tailwindcss()], server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:4000", "/socket.io": { target: "http://127.0.0.1:4000", ws: true } } } })
