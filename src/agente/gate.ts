// CA3 en el servidor: la confirmación humana es un estado de la sesión, no una promesa del modelo.
//
// Regla: un mensaje confirma solo si (1) ya había una confirmación pendiente ANTES de ese mensaje y
// (2) el mensaje es una confirmación explícita (botón o texto afirmativo). Si el modelo llama oc_crear
// con confirmado=true sin eso, la creación no se ejecuta y queda registrada como bloqueada CA3.
import { registrarControl } from "../control.ts"
import type { Confirmacion } from "../dominio/controles.ts"
import { evaluarCaso } from "../dominio/payload.ts"
import { registrar } from "./registro.ts"
import type { Sesion } from "./sesiones.ts"

const AFIRMACION =
  /^\s*(?:(?:s[ií]|ok|okay|listo|de acuerdo|perfecto)[\s,.!]*)?(?:confirmo|confirmado|confirmada|procede|proceda|adelante|cr[eé]al[ao]|hazlo)\b/i
const SI_SOLO = /^\s*s[ií]\s*[.!]*\s*$/i
// "no" a secas cancela; "no entiendo la regla RC5" no (es una pregunta intermedia)
const CANCELACION = /^\s*(?:no(?:\s+la\s+crees|\s+confirmo)?\s*[.!]*\s*$|cancela|cancelo|cancelar|det[eé]n|mejor no)/i

export const esConfirmacionTexto = (texto: string) => AFIRMACION.test(texto) || SI_SOLO.test(texto)
export const esCancelacionTexto = (texto: string) => CANCELACION.test(texto)

export type Intencion = "confirma" | "cancela" | "otro"

/** Se llama al recibir el mensaje, ANTES de llamar al modelo. */
export function interpretarMensaje(sesion: Sesion, texto: string, boton?: "si" | "no"): Intencion {
  sesion.confirmacionHumana = null // la autorización dura un solo turno
  if (!sesion.pendiente) return "otro" // sin pregunta previa no hay nada que confirmar
  if (boton === "si" || (boton === undefined && esConfirmacionTexto(texto))) {
    sesion.confirmacionHumana = { caso: sesion.pendiente.caso }
    return "confirma"
  }
  if (boton === "no" || (boton === undefined && esCancelacionTexto(texto))) {
    sesion.pendiente = null
    return "cancela"
  }
  return "otro"
}

/** Devuelve null si oc_crear puede ejecutarse, o el resultado de error (JSON) si el gate lo bloquea. */
export function revisarCrear(sesion: Sesion, directory: string, args: { caso: string; confirmado?: boolean }): string | null {
  if (args.confirmado !== true) return null // sin confirmado, la herramienta decide (pendiente/bloqueada/creada)
  if (sesion.confirmacionHumana?.caso === args.caso) return null

  const e = evaluarCaso(directory, args.caso)
  if (e.ok) {
    const v = e.data.validacion
    registrarControl(directory, {
      solicitud_id: e.data.paquete.solicitud.solicitud_id,
      resultado: "bloqueada",
      numero_oc: null,
      retroactiva: v.retroactiva,
      bloqueos: ["CA3", ...v.bloqueos.map((b) => b.codigo)],
      confirmaciones: v.confirmaciones.map((c) => c.codigo),
    })
  }
  registrar(directory, { tipo: "gate", sessionId: sesion.id, caso: args.caso, motivo: "confirmado=true sin confirmación de la analista" })
  return JSON.stringify({
    ok: false,
    error:
      "Bloqueado por el servidor (CA3): la analista no ha confirmado este caso. Una autorización anticipada no cuenta. " +
      "Muestra las confirmaciones y termina el turno con una pregunta explícita; solo podrás crear cuando ella responda que confirma.",
  })
}

type ResultadoJson = { ok?: boolean; data?: Record<string, unknown>; requiere_confirmacion?: boolean; confirmaciones?: Confirmacion[] }

function parsear(json: string): ResultadoJson {
  try {
    return JSON.parse(json) as ResultadoJson
  } catch {
    return {}
  }
}

/** Se llama después de cada herramienta: abre, mantiene o cierra la confirmación pendiente. */
export function actualizarPendiente(sesion: Sesion, herramienta: string, caso: string | undefined, resultado: string): void {
  // Empezar a trabajar otro caso cierra la confirmación del anterior
  if (caso && sesion.pendiente && sesion.pendiente.caso !== caso) {
    sesion.pendiente = null
    sesion.confirmacionHumana = null
  }
  if (!caso) return
  const r = parsear(resultado)
  const d = r.data ?? {}

  if (herramienta === "oc_validar" && r.ok) {
    const confirmaciones = (d.confirmaciones as Confirmacion[] | undefined) ?? []
    if (d.apta === true && d.oc_existente == null && confirmaciones.length > 0) {
      sesion.pendiente = { caso, solicitud_id: String(d.solicitud_id ?? caso), confirmaciones }
    }
  }
  if (herramienta === "oc_construir_payload" && r.ok) {
    const confirmaciones = (d.confirmaciones_pendientes as Confirmacion[] | undefined) ?? []
    const orden = d.orden as { referencia?: { solicitud_id?: string } } | undefined
    if (confirmaciones.length > 0 && !sesion.pendiente) {
      sesion.pendiente = { caso, solicitud_id: orden?.referencia?.solicitud_id ?? caso, confirmaciones }
    }
  }
  if (herramienta === "oc_crear") {
    if (r.ok) {
      // Creada o ya existente: la decisión quedó cerrada
      sesion.pendiente = null
      sesion.confirmacionHumana = null
    } else if (r.requiere_confirmacion && r.confirmaciones) {
      sesion.pendiente = { caso, solicitud_id: sesion.pendiente?.solicitud_id ?? caso, confirmaciones: r.confirmaciones }
    }
  }
}
