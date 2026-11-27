// API HTTP (PRD 6.4) y estáticos del chat. Un solo proceso sirve el front y el backend.
//
//   POST /api/chat          { sessionId?, message, confirmar? } → turno del agente
//   GET  /api/sessions/:id  historial completo
//   GET  /api/health        { ok, provider, model } sin claves
//   POST /api/reset         { modo?: "demo" | "vacio" }
//   GET  /api/sap           órdenes del SAP simulado (contador del front)
import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { z } from "zod"
import { Agente } from "./agente/ciclo.ts"
import { ProveedorAnthropic } from "./llm/anthropic.ts"
import { prepararArranque, reiniciar } from "./sap/estado.ts"
import { SapMock } from "./sap/mock.ts"

const ChatSchema = z
  .object({
    sessionId: z.string().max(100).optional(),
    message: z.string().max(4000, "el mensaje no puede superar 4000 caracteres").default(""),
    confirmar: z.enum(["si", "no"]).optional(),
    /** Caso del botón pulsado (un bloque de confirmación por caso). */
    caso: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/).optional(),
  })
  .refine((b) => b.message.trim() !== "" || b.confirmar !== undefined, { message: "message no puede estar vacío" })

const ResetSchema = z.object({ modo: z.enum(["demo", "vacio"]).default("demo") })

const ESTATICOS: Record<string, string> = {
  "/": "index.html",
  "/index.html": "index.html",
  "/app.js": "app.js",
  "/styles.css": "styles.css",
}
const TIPOS: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8" }

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } })
const error = (mensaje: string, status: number) => json({ ok: false, error: mensaje }, status)

async function leerCuerpo<T>(req: Request, esquema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: Response }> {
  let crudo: unknown = {}
  const texto = await req.text()
  if (texto.trim()) {
    try {
      crudo = JSON.parse(texto)
    } catch {
      return { ok: false, res: error("El cuerpo no es JSON válido.", 400) }
    }
  }
  const r = esquema.safeParse(crudo)
  if (!r.success) return { ok: false, res: error(r.error.issues.map((i) => i.message).join("; "), 400) }
  return { ok: true, data: r.data }
}

export type App = { fetch: (req: Request) => Promise<Response> }

export function crearApp(opciones: { directory: string; agente: Agente; provider: string; model: string }): App {
  const { directory, agente } = opciones
  const web = join(directory, "web")

  async function manejar(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const ruta = url.pathname

    if (ruta === "/api/health" && req.method === "GET") {
      return json({ ok: true, provider: opciones.provider, model: opciones.model, modelo_configurado: agente.configurado })
    }
    if (ruta === "/api/chat" && req.method === "POST") {
      const b = await leerCuerpo(req, ChatSchema)
      if (!b.ok) return b.res
      return json(await agente.turno(b.data.sessionId, b.data.message, b.data.confirmar, b.data.caso))
    }
    const sesion = ruta.match(/^\/api\/sessions\/([\w-]{1,100})$/)
    if (sesion?.[1] && req.method === "GET") {
      const s = agente.sesiones.obtener(sesion[1])
      if (!s) return error("La sesión no existe (el servidor pudo reiniciarse).", 404)
      const pendientes = [...s.pendientes.values()]
      return json({ id: s.id, creada: s.creada, historial: s.historial, pendientes, needsConfirmation: pendientes.length > 0 })
    }
    if (ruta === "/api/reset" && req.method === "POST") {
      const b = await leerCuerpo(req, ResetSchema)
      if (!b.ok) return b.res
      const ordenes = await reiniciar(directory, b.data.modo)
      return json({ ok: true, modo: b.data.modo, ordenes })
    }
    if (ruta === "/api/sap" && req.method === "GET") {
      const ordenes = new SapMock(directory).listarOrdenes().map((o) => ({
        numero_oc: o.numero_oc,
        solicitud_id: o.orden.referencia.solicitud_id,
        proveedor: o.orden.proveedor.nombre,
        fecha: o.fecha,
      }))
      return json({ ok: true, total: ordenes.length, ordenes })
    }
    // Evidencia y trazabilidad de un caso: solo estos tres nombres, con el caso validado (sin traversal)
    const ev = ruta.match(/^\/api\/evidencia\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/(aprobacion\.pdf|aprobacion\.txt|trazabilidad\.json)$/)
    if (ev?.[1] && ev[2] && req.method === "GET") {
      const destino = join(directory, "out", ev[1], ev[2])
      if (!existsSync(destino)) return error("Ese archivo todavía no existe: genera la evidencia o crea la OC primero.", 404)
      const tipo = ev[2].endsWith(".pdf") ? "application/pdf" : ev[2].endsWith(".json") ? "application/json; charset=utf-8" : "text/plain; charset=utf-8"
      return new Response(readFileSync(destino), { headers: { "content-type": tipo, "cache-control": "no-store" } })
    }
    const archivo = ESTATICOS[ruta]
    if (archivo && req.method === "GET") {
      const destino = join(web, archivo)
      if (!existsSync(destino)) return error("Archivo no encontrado.", 404)
      return new Response(readFileSync(destino), { headers: { "content-type": TIPOS[archivo.split(".").pop() ?? ""] ?? "text/plain" } })
    }
    if (ruta.startsWith("/api/")) return error("Ruta no encontrada.", 404)
    return error("No encontrado.", 404)
  }

  return {
    async fetch(req) {
      try {
        return await manejar(req)
      } catch {
        // Nunca se devuelve el detalle interno (podría incluir rutas o datos de configuración)
        return error("Error interno del servidor.", 500)
      }
    },
  }
}

const entero = (valor: string | undefined, porDefecto: number) => {
  const n = Number(valor)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : porDefecto
}

async function main() {
  const directory = resolve(import.meta.dir, "..")
  const model = process.env.LLM_MODEL?.trim() || "claude-haiku-5-5"
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  const esfuerzo = process.env.LLM_EFFORT === "low" || process.env.LLM_EFFORT === "high" ? process.env.LLM_EFFORT : "medium"
  const proveedor = apiKey
    ? new ProveedorAnthropic({ apiKey, modelo: model, timeoutMs: entero(process.env.LLM_TIMEOUT_MS, 60000), esfuerzo })
    : null

  const agente = new Agente({
    directory,
    proveedor,
    maxIteraciones: entero(process.env.MAX_ITERACIONES, 25),
    maxTokensSesion: entero(process.env.MAX_TOKENS_SESION, 200000),
    maxTokensGlobal: entero(process.env.MAX_TOKENS_GLOBAL, 3000000),
  })
  await prepararArranque(directory)

  const app = crearApp({ directory, agente, provider: "anthropic", model })
  const server = Bun.serve({ port: entero(process.env.PORT, 3000), fetch: app.fetch })
  console.log(`Agente OC SAP escuchando en http://localhost:${server.port} · modelo ${model} · ${proveedor ? "clave configurada" : "SIN clave (solo herramientas)"}`)
}

if (import.meta.main) await main()
