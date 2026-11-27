import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { cpSync } from "node:fs"
import { join } from "node:path"
import { Agente } from "../src/agente/ciclo.ts"
import type { ProveedorLLM } from "../src/llm/adapter.ts"
import { prepararArranque } from "../src/sap/estado.ts"
import { SapMock } from "../src/sap/mock.ts"
import { crearApp, type App } from "../src/server.ts"
import * as oc from "../src/tools/oc.ts"
import { proyectoTemporal, RAIZ } from "./helpers.ts"

const CLAVE_FALSA = "sk-ant-prueba-que-no-debe-filtrarse"

const modeloEco: ProveedorLLM = {
  nombre: "anthropic",
  modelo: "claude-haiku-5-5",
  enviar: async () => ({ bloques: [{ tipo: "texto", texto: "Hola, ¿qué solicitud procesamos?" }], fin: "fin", uso: { entrada: 1, salida: 1, cacheEscritura: 0, cacheLectura: 0 } }),
}

let dir = ""
let limpiar = () => {}
let app: App
beforeEach(async () => {
  const p = proyectoTemporal()
  dir = p.dir
  limpiar = p.limpiar
  for (const carpeta of ["agent", "web", join("src", "knowledge")]) cpSync(join(RAIZ, carpeta), join(dir, carpeta), { recursive: true })
  process.env.ANTHROPIC_API_KEY = CLAVE_FALSA
  const agente = new Agente({ directory: dir, proveedor: modeloEco, maxIteraciones: 5, maxTokensSesion: 100000, maxTokensGlobal: 1e9 })
  await prepararArranque(dir)
  app = crearApp({ directory: dir, agente, provider: "anthropic", model: "claude-haiku-5-5" })
})
afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY
  limpiar()
})

const pedir = (ruta: string, cuerpo?: unknown, metodo = cuerpo === undefined ? "GET" : "POST") =>
  app.fetch(new Request(`http://local${ruta}`, { method: metodo, body: cuerpo === undefined ? null : typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo) }))

describe("API", () => {
  test("health sin secretos", async () => {
    const res = await pedir("/api/health")
    const texto = await res.text()
    expect(JSON.parse(texto)).toMatchObject({ ok: true, provider: "anthropic", model: "claude-haiku-5-5" })
    expect(texto).not.toContain(CLAVE_FALSA)
  })

  test("chat: primer mensaje crea sesión y responde; el historial queda disponible", async () => {
    const res = await pedir("/api/chat", { message: "hola" })
    const r = (await res.json()) as { sessionId: string; reply: string; toolCalls: unknown[]; needsConfirmation: boolean }
    expect(r.sessionId).toBeString()
    expect(r.reply).toContain("qué solicitud")
    expect(r.needsConfirmation).toBe(false)
    const h = (await (await pedir(`/api/sessions/${r.sessionId}`)).json()) as { historial: { rol: string }[] }
    expect(h.historial.map((e) => e.rol)).toEqual(["usuario", "agente"])
  })

  test("chat: cuerpo inválido → 400 legible", async () => {
    expect((await pedir("/api/chat", {})).status).toBe(400)
    expect((await pedir("/api/chat", "{no json")).status).toBe(400)
    const r = (await (await pedir("/api/chat", { message: "x".repeat(5000) })).json()) as { ok: boolean; error: string }
    expect(r.ok).toBe(false)
    expect(r.error).toContain("4000")
  })

  test("sesión inexistente → 404", async () => {
    expect((await pedir("/api/sessions/no-existe")).status).toBe(404)
  })

  test("arranque: el SAP queda con sol-001 = 4500000001", async () => {
    const r = (await (await pedir("/api/sap")).json()) as { total: number; ordenes: { numero_oc: string; solicitud_id: string }[] }
    expect(r.total).toBe(1)
    expect(r.ordenes[0]).toMatchObject({ numero_oc: "4500000001", solicitud_id: "SOL-2026-001" })
  })

  test("reset demo deja solo 4500000001", async () => {
    await oc.crear.execute({ caso: "sol-004", confirmado: true }, { directory: dir, sessionId: "t" })
    expect(new SapMock(dir).listarOrdenes()).toHaveLength(2)
    const r = (await (await pedir("/api/reset", { modo: "demo" })).json()) as { ordenes: number }
    expect(r.ordenes).toBe(1)
    expect(new SapMock(dir).listarOrdenes()[0]?.numero_oc).toBe("4500000001")
  })

  test("reset vacío deja el SAP sin OC y luego sol-001 recibe 4500000001", async () => {
    const r = (await (await pedir("/api/reset", { modo: "vacio" })).json()) as { ordenes: number }
    expect(r.ordenes).toBe(0)
    const c = JSON.parse(await oc.crear.execute({ caso: "sol-001" }, { directory: dir, sessionId: "t" })) as { data: { numero_oc: string } }
    expect(c.data.numero_oc).toBe("4500000001")
  })

  test("reset sin cuerpo usa el modo demo; modo inválido → 400", async () => {
    expect(((await (await pedir("/api/reset", "")).json()) as { modo: string }).modo).toBe("demo")
    expect((await pedir("/api/reset", { modo: "todo" })).status).toBe(400)
  })

  test("sirve el front y no expone otros archivos", async () => {
    const res = await pedir("/")
    expect(res.headers.get("content-type")).toContain("text/html")
    expect(await res.text()).toContain("Agente de órdenes de compra")
    expect((await pedir("/app.js")).status).toBe(200)
    expect((await pedir("/../.env")).status).toBe(404)
    expect((await pedir("/src/server.ts")).status).toBe(404)
  })
})

describe("evidencia descargable", () => {
  test("sirve el PDF de un caso con OC y rechaza otros archivos", async () => {
    const pdf = await pedir("/api/evidencia/sol-001/aprobacion.pdf")
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get("content-type")).toBe("application/pdf")
    expect((await pedir("/api/evidencia/sol-004/aprobacion.pdf")).status).toBe(404) // aún no generada
    expect((await pedir("/api/evidencia/sol-001/..%2F..%2F.env")).status).toBe(404)
    expect((await pedir("/api/evidencia/sap/ordenes.jsonl")).status).toBe(404)
  })

  test("un caso inexistente lista los casos disponibles", async () => {
    const r = JSON.parse(await oc.leer_paquete.execute({ caso: "sol-009" }, { directory: dir, sessionId: "t" })) as { error: string }
    expect(r.error).toContain("Casos disponibles: sol-001, sol-002, sol-003, sol-004, sol-005, sol-006.")
  })
})

describe("concurrencia", () => {
  test("dos creaciones simultáneas de la misma solicitud dejan una sola OC", async () => {
    await pedir("/api/reset", { modo: "vacio" })
    const ctx = { directory: dir, sessionId: "t" }
    const [a, b] = await Promise.all([oc.crear.execute({ caso: "sol-001" }, ctx), oc.crear.execute({ caso: "sol-001" }, ctx)])
    const numeros = [a, b].map((x) => (JSON.parse(x) as { data: { numero_oc: string } }).data.numero_oc)
    expect(numeros).toEqual(["4500000001", "4500000001"])
    expect(new SapMock(dir).listarOrdenes()).toHaveLength(1)
  })
})
