// Ciclo del agente escrito a mano (PRD 6.3): mensaje → modelo → herramientas → modelo … → respuesta.
// Aquí viven los controles que no pueden depender del modelo: topes (CA1, costo), gate de
// confirmación (CA3), registro de cada llamada (CA4) y errores que no matan la sesión (CA5).
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Confirmacion } from "../dominio/controles.ts"
import { ErrorLLM, sumarUso, totalTokens, usoVacio, type Bloque, type ProveedorLLM, type Uso } from "../llm/adapter.ts"
import type { SapAdapter } from "../sap/adapter.ts"
import { actualizarPendiente, interpretarMensaje, revisarCrear } from "./gate.ts"
import { buscarHerramienta, DEFINICIONES } from "./herramientas.ts"
import { registrar } from "./registro.ts"
import { AlmacenSesiones, type Sesion, type ToolCallVisible } from "./sesiones.ts"

export type ConfigAgente = {
  directory: string
  /** null si no hay clave: el servidor arranca igual y lo informa en el chat. */
  proveedor: ProveedorLLM | null
  maxIteraciones: number
  maxTokensSesion: number
  maxTokensGlobal: number
  sap?: SapAdapter
}

export type RespuestaTurno = {
  sessionId: string
  reply: string
  toolCalls: ToolCallVisible[]
  needsConfirmation: boolean
  confirmacion: { caso: string; solicitud_id: string; confirmaciones: Confirmacion[] } | null
  uso: { tokens_sesion: number; tope_sesion: number; detalle: Uso }
  error: boolean
}

/** Comportamiento (agent/prompt.md) + conocimiento (src/knowledge/) = system prompt. */
export function cargarSistema(directory: string): string {
  const prompt = readFileSync(join(directory, "agent", "prompt.md"), "utf8")
  const conocimiento = readFileSync(join(directory, "src", "knowledge", "ordenes-compra.md"), "utf8")
  return `${prompt.trim()}\n\n---\n\n${conocimiento.trim()}\n`
}

const DETALLE_MAX = 6000

/** Una línea legible del resultado de una herramienta, para el chat y el log. */
export function resumir(nombre: string, resultado: string): { ok: boolean; resumen: string } {
  let r: { ok?: boolean; error?: string; data?: Record<string, unknown> }
  try {
    r = JSON.parse(resultado) as typeof r
  } catch {
    return { ok: false, resumen: "respuesta no legible" }
  }
  if (!r.ok) return { ok: false, resumen: r.error ?? "error" }
  const d = r.data ?? {}
  const codigos = (x: unknown) => (Array.isArray(x) && x.length ? x.map((y) => (y as { codigo: string }).codigo).join(", ") : "ninguna")
  switch (nombre) {
    case "oc_leer_paquete": {
      const s = d.solicitud as { solicitud_id?: string } | undefined
      const faltantes = Array.isArray(d.faltantes) && d.faltantes.length ? ` · faltan: ${d.faltantes.join(", ")}` : ""
      return { ok: true, resumen: `${s?.solicitud_id ?? "paquete"} leído${d.factura ? " · con factura" : ""}${faltantes}` }
    }
    case "oc_validar": {
      const existente = d.oc_existente as { numero_oc?: string } | null
      return {
        ok: true,
        resumen: `apta: ${d.apta} · bloqueos: ${codigos(d.bloqueos)} · confirmaciones: ${codigos(d.confirmaciones)}${d.retroactiva ? " · retroactiva" : ""}${existente ? ` · ya existe OC ${existente.numero_oc}` : ""}`,
      }
    }
    case "oc_construir_payload":
      return { ok: true, resumen: `payload válido · trazabilidad en ${String(d.ruta_trazabilidad)}` }
    case "oc_generar_evidencia":
      return { ok: true, resumen: `${String(d.ruta)} · sha256 ${String(d.sha256).slice(0, 12)}…` }
    case "oc_crear":
      return { ok: true, resumen: `OC ${String(d.numero_oc)}${d.idempotente ? " (ya existía)" : " creada"}` }
    default:
      return { ok: true, resumen: "ok" }
  }
}

const texto = (bloques: Bloque[]) =>
  bloques
    .filter((b): b is Extract<Bloque, { tipo: "texto" }> => b.tipo === "texto")
    .map((b) => b.texto)
    .join("\n")
    .trim()

export class Agente {
  readonly sesiones = new AlmacenSesiones()
  private usoGlobal = usoVacio()
  private readonly sistema: string

  constructor(private readonly config: ConfigAgente) {
    this.sistema = cargarSistema(config.directory)
  }

  get configurado(): boolean {
    return this.config.proveedor !== null
  }

  get tokensGlobales(): number {
    return totalTokens(this.usoGlobal)
  }

  async turno(sessionId: string | undefined, mensajeUsuario: string, boton?: "si" | "no"): Promise<RespuestaTurno> {
    const sesion = this.sesiones.obtenerOCrear(sessionId)
    const textoUsuario = mensajeUsuario.trim() || (boton === "si" ? "Confirmo." : boton === "no" ? "Cancelo, no la crees." : "")
    sesion.historial.push({ rol: "usuario", texto: textoUsuario, ts: new Date().toISOString() })

    const bloqueo = this.verificarTopes(sesion)
    if (bloqueo) return this.cerrar(sesion, bloqueo, [], true)

    // CA3: se decide ANTES de llamar al modelo si este mensaje confirma o cancela
    const intencion = interpretarMensaje(sesion, textoUsuario, boton)
    const nota =
      intencion === "confirma"
        ? `\n\n[Servidor: la analista confirmó las excepciones del caso ${sesion.confirmacionHumana?.caso}.]`
        : intencion === "cancela"
          ? "\n\n[Servidor: la analista canceló; no crees la OC.]"
          : ""
    sesion.mensajes.push({ rol: "usuario", bloques: [{ tipo: "texto", texto: textoUsuario + nota }] })

    const llamadas: ToolCallVisible[] = []
    try {
      const respuesta = await this.bucle(sesion, llamadas)
      return this.cerrar(sesion, respuesta, llamadas, false)
    } catch (e) {
      // CA5: el error se muestra en claro y la sesión sigue viva
      const mensaje = e instanceof ErrorLLM ? e.message : "Ocurrió un error inesperado procesando el turno."
      registrar(this.config.directory, { tipo: "error_llm", sessionId: sesion.id, mensaje })
      return this.cerrar(sesion, `⚠️ ${mensaje}`, llamadas, true)
    }
  }

  private verificarTopes(sesion: Sesion): string | null {
    if (!this.config.proveedor) {
      return "El modelo no está configurado en este servidor (falta ANTHROPIC_API_KEY). Las herramientas funcionan con `bun run demo.ts`."
    }
    if (totalTokens(sesion.uso) >= this.config.maxTokensSesion) {
      return `Esta sesión alcanzó su tope de ${this.config.maxTokensSesion.toLocaleString("es-CO")} tokens. Empieza una sesión nueva para continuar.`
    }
    if (totalTokens(this.usoGlobal) >= this.config.maxTokensGlobal) {
      return "El servidor alcanzó su tope global de uso del modelo. Intenta más tarde."
    }
    return null
  }

  private async llamarModelo(sesion: Sesion, sinHerramientas = false) {
    const proveedor = this.config.proveedor
    if (!proveedor) throw new ErrorLLM("El modelo no está configurado.", false)
    const r = await proveedor.enviar(sesion.mensajes, DEFINICIONES, { sistema: this.sistema, sinHerramientas })
    sesion.uso = sumarUso(sesion.uso, r.uso)
    this.usoGlobal = sumarUso(this.usoGlobal, r.uso)
    sesion.mensajes.push({ rol: "asistente", bloques: r.bloques })
    return r
  }

  private async bucle(sesion: Sesion, llamadas: ToolCallVisible[]): Promise<string> {
    const textos: string[] = []
    for (let i = 0; i < this.config.maxIteraciones; i++) {
      const r = await this.llamarModelo(sesion)
      const t = texto(r.bloques)
      if (t) textos.push(t)
      if (r.fin === "rechazo") return textos.join("\n\n") || "El modelo no pudo responder esta solicitud. Reformúlala, por favor."
      if (r.fin === "limite") textos.push("(La respuesta se cortó por longitud.)")
      if (r.fin !== "herramientas") return textos.join("\n\n") || "(sin respuesta)"

      const resultados: Bloque[] = []
      for (const b of r.bloques) {
        if (b.tipo !== "herramienta") continue
        const contenido = await this.ejecutarHerramienta(sesion, b, llamadas)
        resultados.push({ tipo: "resultado", id: b.id, contenido, error: !resumir(b.nombre, contenido).ok })
      }
      sesion.mensajes.push({ rol: "usuario", bloques: resultados })

      if (totalTokens(sesion.uso) >= this.config.maxTokensSesion) {
        textos.push("Se alcanzó el tope de tokens de la sesión antes de terminar. Lo hecho hasta aquí está en las llamadas a herramientas.")
        return textos.join("\n\n")
      }
    }

    // CA1: tope de iteraciones. Una última llamada sin herramientas para resumir lo obtenido y lo faltante.
    sesion.mensajes.push({
      rol: "usuario",
      bloques: [
        {
          tipo: "texto",
          texto: `[Servidor: se alcanzó el tope de ${this.config.maxIteraciones} iteraciones. Sin llamar herramientas, resume qué obtuviste y qué falta.]`,
        },
      ],
    })
    try {
      const cierre = await this.llamarModelo(sesion, true)
      return [...textos, texto(cierre.bloques)].filter(Boolean).join("\n\n")
    } catch {
      return [...textos, `Se alcanzó el tope de ${this.config.maxIteraciones} iteraciones de herramientas en este turno; revisa las llamadas mostradas.`].join("\n\n")
    }
  }

  private async ejecutarHerramienta(
    sesion: Sesion,
    llamada: Extract<Bloque, { tipo: "herramienta" }>,
    llamadas: ToolCallVisible[],
  ): Promise<string> {
    const inicio = performance.now()
    const h = buscarHerramienta(llamada.nombre)
    let resultado: string
    let caso: string | undefined
    if (!h) {
      resultado = JSON.stringify({ ok: false, error: `La herramienta ${llamada.nombre} no existe.` })
    } else {
      const v = h.validar(llamada.args)
      if (!v.ok) {
        resultado = JSON.stringify({ ok: false, error: `Argumentos inválidos: ${v.error}` })
      } else {
        caso = typeof v.args.caso === "string" ? v.args.caso : undefined
        const bloqueoGate =
          h.nombre === "oc_crear" && caso
            ? revisarCrear(sesion, this.config.directory, { caso, confirmado: v.args.confirmado === true })
            : null
        resultado =
          bloqueoGate ??
          (await h.ejecutar(v.args, {
            directory: this.config.directory,
            sessionId: sesion.id,
            ...(this.config.sap ? { sap: this.config.sap } : {}),
          }))
      }
    }
    actualizarPendiente(sesion, llamada.nombre, caso, resultado)

    const { ok, resumen } = resumir(llamada.nombre, resultado)
    const duracion_ms = Math.round(performance.now() - inicio)
    registrar(this.config.directory, { tipo: "herramienta", sessionId: sesion.id, tool: llamada.nombre, args: llamada.args, ok, resumen, duracion_ms })
    llamadas.push({
      nombre: llamada.nombre,
      args: llamada.args,
      ok,
      resumen,
      detalle: resultado.length > DETALLE_MAX ? `${resultado.slice(0, DETALLE_MAX)}…` : resultado,
    })
    return resultado
  }

  private cerrar(sesion: Sesion, reply: string, toolCalls: ToolCallVisible[], error: boolean): RespuestaTurno {
    const needsConfirmation = sesion.pendiente !== null
    sesion.historial.push({ rol: "agente", texto: reply, ts: new Date().toISOString(), toolCalls, needsConfirmation, error })
    return {
      sessionId: sesion.id,
      reply,
      toolCalls,
      needsConfirmation,
      confirmacion: sesion.pendiente,
      uso: { tokens_sesion: totalTokens(sesion.uso), tope_sesion: this.config.maxTokensSesion, detalle: sesion.uso },
      error,
    }
  }
}
