// CA3 en el servidor: la confirmación humana es un estado de la sesión, no una promesa del modelo.
//
// Reglas:
// - Hay una confirmación pendiente POR CASO. Se abre cuando una herramienta reporta confirmaciones de
//   un caso apto y se cierra al crear la OC, al cancelar o si una nueva validación ya no las tiene.
// - Un mensaje confirma solo casos que ya estaban pendientes ANTES de ese mensaje, y solo si es explícito:
//   botón (de un caso), "confirmo sol-004", "confirmo todas", o "confirmo" a secas cuando hay una sola.
// - La autorización dura un turno. oc_crear con confirmado=true sin autorización para ese caso no se
//   ejecuta y queda registrada como bloqueada CA3.
import { registrarControl } from "../control.ts"
import type { Confirmacion } from "../dominio/controles.ts"
import { evaluarCaso } from "../dominio/payload.ts"
import { registrar } from "./registro.ts"
import type { Sesion } from "./sesiones.ts"

// "confirmo" tolera los errores de tipeo frecuentes: confimo, comfirmo, confrmo, confirmó
const AFIRMACION =
  /^\s*(?:(?:s[ií]|ok|okay|listo|de acuerdo|perfecto)[\s,.!]*)?(?:co[nm]?fi?r?m(?:[oó]|ad[oa]s?)|procede|proceda|adelante|cr[eé]al[ao]s?|hazlo)(?![a-záéíóúñ])/i
// "sí" solo, o "sí" + a qué se refiere: "sí, las dos", "si ambos", "sí, sol-004". No el "si" condicional ("si quieres…").
const SI_SOLO =
  /^\s*s[ií](?:\s*[.!]*\s*$|[\s,]+(?:(?:el|la|los|las|a|para|con)\s+)?(?:sol[-\s_]?\d|todas|todos|ambas|ambos|las dos|los dos|las tres|los tres))/i
// "no" a secas cancela; "no entiendo la regla RC5" no (es una pregunta intermedia)
const CANCELACION = /^\s*(?:no(?:\s+la\s+crees|\s+las\s+crees|\s+confirmo)?\s*[.!]*\s*$|cancela|cancelo|cancelar|det[eé]n|mejor no)/i
const TODAS = /\b(todas|todos|todo|ambas|ambos|las tres|los tres|las dos|los dos|las pendientes|los pendientes)\b/i

// Respuesta corta a "¿cuál confirmas?": solo nombres de caso ("sol 005", "sol-004 y sol-005") o "ambas"/"todas"
// (justo después de "¿cuál?", también números sueltos: "5", "4 y 5", "la 6")
const SOLO_CASOS = /^\s*(?:(?:la|el|las|los|de|del)\s+)?(?:(?:sol[-\s_]?)?\d{1,3}\s*(?:,|y|e)?\s*)+[.!]?\s*$/i
const SOLO_TODAS = /^\s*(?:todas|todos|ambas|ambos|las dos|los dos|las tres|los tres)\s*[.!]?\s*$/i

/** Distancia de edición con transposición (Damerau, versión OSA): "congimro" → "confirmo" = 2. */
export function distancia(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + costo)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1)
      d[i]![j] = v
    }
  }
  return d[a.length]![b.length]!
}

// Palabras cercanas a "confirmo" que NO son una confirmación
const NO_CONFIRMAN = new Set(["confirmar", "confirmas", "confirmación", "confirmacion", "conforme", "conformes", "confirmamos"])

/** La primera palabra (tras un "sí"/"ok" opcional) es "confirmo" con hasta 2 errores de tipeo. */
function pareceConfirmo(texto: string): boolean {
  if (texto.includes("?")) return false
  const palabra = texto
    .trim()
    .toLowerCase()
    .replace(/^(?:s[ií]|ok|okay|listo|de acuerdo|perfecto)[\s,.!]+/, "")
    .split(/[\s,.!]+/)[0] ?? ""
  if (palabra.length < 6 || !palabra.startsWith("c") || NO_CONFIRMAN.has(palabra)) return false
  return ["confirmo", "confirmado", "confirmada", "confirmadas"].some((p) => distancia(palabra, p) <= 2)
}

export const esConfirmacionTexto = (texto: string) => AFIRMACION.test(texto) || SI_SOLO.test(texto) || pareceConfirmo(texto)
export const esCancelacionTexto = (texto: string) => CANCELACION.test(texto)

/** "sol-4", "sol 004", "SOL-004" → "sol-004". Con `numerosSueltos`, también "5" → "sol-005". */
export function casosMencionados(texto: string, numerosSueltos = false): string[] {
  const patron = numerosSueltos ? /\b(?:sol[-\s_]?)?0*(\d{1,3})\b/gi : /\bsol[-\s_]?0*(\d{1,3})\b/gi
  const casos = [...texto.matchAll(patron)].map((m) => `sol-${(m[1] ?? "").padStart(3, "0")}`)
  return [...new Set(casos)]
}

export type Interpretacion =
  | { tipo: "confirma"; casos: string[] }
  | { tipo: "cancela"; casos: string[] }
  | { tipo: "ambigua"; pendientes: string[] }
  | { tipo: "otro" }

/** Elige a qué casos pendientes se refiere el mensaje: los nombrados, todos, o el único que hay. */
function elegir(texto: string, pendientes: string[], casoBoton?: string, numerosSueltos = false): string[] | null {
  if (casoBoton) return pendientes.includes(casoBoton) ? [casoBoton] : []
  const nombrados = casosMencionados(texto, numerosSueltos).filter((c) => pendientes.includes(c))
  if (nombrados.length > 0) return nombrados
  if (TODAS.test(texto)) return pendientes
  if (pendientes.length === 1) return pendientes
  return null // varias pendientes y el mensaje no dice cuál
}

/** Se llama al recibir el mensaje, ANTES de llamar al modelo. */
export function interpretarMensaje(sesion: Sesion, texto: string, boton?: "si" | "no", casoBoton?: string): Interpretacion {
  sesion.autorizados = new Set() // la autorización dura un solo turno
  const eligiendo = sesion.esperandoEleccion
  sesion.esperandoEleccion = false
  const pendientes = [...sesion.pendientes.keys()]
  if (pendientes.length === 0) return { tipo: "otro" } // sin pregunta previa no hay nada que confirmar

  const respondeCual = eligiendo && boton === undefined && (SOLO_CASOS.test(texto) || SOLO_TODAS.test(texto))
  const confirma = boton === "si" || (boton === undefined && (esConfirmacionTexto(texto) || respondeCual))
  const cancela = boton === "no" || (boton === undefined && esCancelacionTexto(texto))

  if (confirma) {
    const casos = elegir(texto, pendientes, casoBoton, respondeCual)
    if (casos === null) {
      sesion.esperandoEleccion = true
      return { tipo: "ambigua", pendientes }
    }
    for (const c of casos) sesion.autorizados.add(c)
    return casos.length ? { tipo: "confirma", casos } : { tipo: "otro" }
  }
  if (cancela) {
    // Cancelar a secas con varias pendientes las cancela todas: lo seguro es no crear
    const casos = elegir(texto, pendientes, casoBoton) ?? pendientes
    for (const c of casos) sesion.pendientes.delete(c)
    return { tipo: "cancela", casos }
  }
  return { tipo: "otro" }
}

/** Nota para el modelo con lo que decidió el servidor sobre este mensaje. */
export function notaServidor(i: Interpretacion): string {
  switch (i.tipo) {
    case "confirma":
      return `\n\n[Servidor: la analista confirmó las excepciones de: ${i.casos.join(", ")}. Solo esos casos pueden crearse con confirmado=true en este turno. Los casos sin excepciones no necesitan confirmación.]`
    case "cancela":
      return `\n\n[Servidor: la analista canceló: ${i.casos.join(", ")}. No crees esas OC.]`
    case "ambigua":
      return `\n\n[Servidor: hay varias confirmaciones de excepciones pendientes (${i.pendientes.join(", ")}) y el mensaje no dice cuál. No uses confirmado=true en ninguna: pregunta cuál confirma, o si confirma todas. Si la analista pidió crear un caso sin excepciones, ese sí puedes crearlo.]`
    case "otro":
      return ""
  }
}

/** Devuelve null si oc_crear puede ejecutarse, o el resultado de error (JSON) si el gate lo bloquea. */
export function revisarCrear(sesion: Sesion, directory: string, args: { caso: string; confirmado?: boolean }): string | null {
  if (args.confirmado !== true) return null // sin confirmado, la herramienta decide (pendiente/bloqueada/creada)
  if (sesion.autorizados.has(args.caso)) return null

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
      `Bloqueado por el servidor (CA3): la analista no ha confirmado ${args.caso} en su último mensaje. Una autorización anticipada no cuenta. ` +
      "Muestra las confirmaciones de ese caso y termina el turno con una pregunta explícita.",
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

/** Se llama después de cada herramienta: abre, actualiza o cierra la confirmación pendiente de ESE caso. */
export function actualizarPendiente(sesion: Sesion, herramienta: string, caso: string | undefined, resultado: string): void {
  if (!caso) return
  const r = parsear(resultado)
  const d = r.data ?? {}

  if (herramienta === "oc_validar" && r.ok) {
    const confirmaciones = (d.confirmaciones as Confirmacion[] | undefined) ?? []
    if (d.apta === true && d.oc_existente == null && confirmaciones.length > 0) {
      sesion.pendientes.set(caso, { caso, solicitud_id: String(d.solicitud_id ?? caso), confirmaciones })
    } else {
      sesion.pendientes.delete(caso) // bloqueada, ya creada o sin excepciones: no hay nada que confirmar
    }
  }
  if (herramienta === "oc_construir_payload" && r.ok) {
    const confirmaciones = (d.confirmaciones_pendientes as Confirmacion[] | undefined) ?? []
    const orden = d.orden as { referencia?: { solicitud_id?: string } } | undefined
    if (confirmaciones.length > 0 && !sesion.pendientes.has(caso)) {
      sesion.pendientes.set(caso, { caso, solicitud_id: orden?.referencia?.solicitud_id ?? caso, confirmaciones })
    }
  }
  if (herramienta === "oc_crear") {
    if (r.ok) {
      // Creada o ya existente: la decisión de ese caso quedó cerrada
      sesion.pendientes.delete(caso)
      sesion.autorizados.delete(caso)
    } else if (r.requiere_confirmacion && r.confirmaciones) {
      const previa = sesion.pendientes.get(caso)
      sesion.pendientes.set(caso, { caso, solicitud_id: previa?.solicitud_id ?? caso, confirmaciones: r.confirmaciones })
    }
  }
}
