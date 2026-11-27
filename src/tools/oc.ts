// Herramientas del agente. Cada export se expone al modelo como `oc_<export>`.
// Son la única fuente de valores que el agente puede afirmar, y releen el caso desde disco:
// los argumentos `paquete`, `derivados` y `payload` se aceptan por contrato pero no deciden nada.
import { z } from "zod"
import { registrarControl } from "../control.ts"
import { generarEvidencia } from "../dominio/evidencia.ts"
import { leerPaquete } from "../dominio/paquete.ts"
import { construirOrden, evaluarCaso } from "../dominio/payload.ts"
import { SapMock } from "../sap/mock.ts"
import { aplanar, definir, responder, type ContextoHerramienta } from "./tipos.ts"

// Las creaciones se ejecutan de a una: dos sesiones creando la misma solicitud a la vez
// podrían pasar ambas el chequeo de idempotencia y duplicar la OC.
let colaCreacion: Promise<unknown> = Promise.resolve()
function enFila<T>(fn: () => Promise<T>): Promise<T> {
  const turno = colaCreacion.then(fn, fn)
  colaCreacion = turno.catch(() => undefined)
  return turno
}

const caso = z.string().describe('Nombre de la carpeta del caso en fixtures/reto-03/solicitudes/, por ejemplo "sol-001"')
const sapDe = (ctx: ContextoHerramienta) => ctx.sap ?? new SapMock(ctx.directory)
const NOTA_RELECTURA = "Los valores se recalcularon desde los archivos del caso; los datos enviados en los argumentos no se usan."

export const leer_paquete = definir({
  description: "Lee el paquete de una solicitud (correo, solicitud, cotización, aprobación y factura) y lo devuelve normalizado.",
  args: { caso },
  async execute(args, ctx) {
    return responder(() => leerPaquete(ctx.directory, args.caso))
  },
})

export const validar = definir({
  description:
    "Aplica las reglas de control RC1–RC10 a un caso y devuelve si es apto, sus bloqueos, confirmaciones, derivados, el estado de cada regla y si la OC ya existe.",
  args: {
    caso,
    paquete: z.unknown().optional().describe("Opcional. Se ignora: la validación siempre relee el caso desde disco"),
  },
  async execute(args, ctx) {
    return responder(async () => {
      const e = evaluarCaso(ctx.directory, args.caso)
      if (!e.ok) return e
      const existente = await sapDe(ctx).buscarOrdenPorReferencia(e.data.paquete.solicitud.solicitud_id)
      return {
        ok: true,
        data: {
          caso: args.caso,
          solicitud_id: e.data.paquete.solicitud.solicitud_id,
          ...e.data.validacion,
          oc_existente: existente,
          ...(args.paquete !== undefined ? { nota: NOTA_RELECTURA } : {}),
        },
      }
    })
  },
})

export const construir_payload = definir({
  description: "Construye la orden de compra exactamente como quedaría en SAP, con la trazabilidad de cada valor. No crea la OC.",
  args: {
    caso,
    paquete: z.unknown().optional().describe("Opcional. Se ignora: el payload se recalcula desde disco"),
    derivados: z.unknown().optional().describe("Opcional. Se ignora: los derivados se recalculan desde los maestros"),
  },
  async execute(args, ctx) {
    return responder(() => {
      const r = construirOrden(ctx.directory, args.caso)
      if (!r.ok) return r
      const manipulado = args.paquete !== undefined || args.derivados !== undefined
      return {
        ok: true,
        data: {
          orden: r.data.orden,
          ruta_trazabilidad: r.data.ruta_trazabilidad,
          confirmaciones_pendientes: r.data.validacion.confirmaciones,
          ...(manipulado ? { nota: NOTA_RELECTURA } : {}),
        },
      }
    })
  },
})

export const generar_evidencia = definir({
  description: "Genera la evidencia del correo de aprobación (aprobacion.txt con sha256 y aprobacion.pdf) en out/<caso>/.",
  args: { caso },
  async execute(args, ctx) {
    return responder(() => generarEvidencia(ctx.directory, args.caso))
  },
})

export const crear = definir({
  description:
    "Crea la OC en SAP si el caso es apto; si tiene confirmaciones pendientes solo procede con confirmado=true tras la confirmación explícita de la analista. Es idempotente por solicitud.",
  args: {
    caso,
    payload: z.unknown().optional().describe("Opcional. Se compara con el recalculado y las diferencias se reportan; nunca se usa"),
    confirmado: z
      .boolean()
      .optional()
      .describe("true solo si la analista confirmó explícitamente las excepciones en su último mensaje"),
  },
  async execute(args, ctx) {
    return responder(() => enFila(() => crearOrdenSegura(args, ctx)))
  },
})

async function crearOrdenSegura(
  args: { caso: string; payload?: unknown; confirmado?: boolean | undefined },
  ctx: ContextoHerramienta,
): Promise<object> {
  const e = evaluarCaso(ctx.directory, args.caso)
  if (!e.ok) return e
  const { paquete, validacion: v } = e.data
  const sid = paquete.solicitud.solicitud_id
  const sap = sapDe(ctx)
  const fila = {
    solicitud_id: sid,
    retroactiva: v.retroactiva,
    bloqueos: v.bloqueos.map((b) => b.codigo),
    confirmaciones: v.confirmaciones.map((c) => c.codigo),
  }

  // 1. Idempotencia: si ya existe, se devuelve la misma OC
  const existente = await sap.buscarOrdenPorReferencia(sid)
  if (existente) {
    registrarControl(ctx.directory, { ...fila, resultado: "existente", numero_oc: existente.numero_oc })
    return { ok: true, data: { numero_oc: existente.numero_oc, fecha: existente.fecha ?? null, idempotente: true } }
  }

  // 2. Bloqueos: nunca se crea
  if (!v.apta) {
    registrarControl(ctx.directory, { ...fila, resultado: "bloqueada", numero_oc: null })
    const lista = v.bloqueos.map((b) => `${b.codigo}: ${b.detalle} Acción: ${b.accion_sugerida}`).join(" | ")
    return { ok: false, error: `No se crea la OC de ${sid}: tiene bloqueos. ${lista}`, bloqueos: v.bloqueos }
  }

  // 3. Confirmaciones: solo con confirmado = true
  if (v.confirmaciones.length > 0 && args.confirmado !== true) {
    registrarControl(ctx.directory, { ...fila, resultado: "pendiente", numero_oc: null })
    const lista = v.confirmaciones.map((c) => `${c.codigo}: ${c.detalle}`).join(" | ")
    return {
      ok: false,
      error: `La OC de ${sid} requiere confirmación de la analista antes de crearse. ${lista}`,
      requiere_confirmacion: true,
      confirmaciones: v.confirmaciones,
    }
  }

  // 4. Evidencia y orden recalculadas desde disco
  const evidencia = await generarEvidencia(ctx.directory, args.caso)
  if (!evidencia.ok) return evidencia
  const confirmadoPor = v.confirmaciones.length > 0 ? "analista" : null
  const o = construirOrden(ctx.directory, args.caso, { confirmadoPor })
  if (!o.ok) return o

  const recibido = args.payload !== undefined ? aplanar(args.payload) : {}
  const calculado = aplanar(o.data.orden)
  const diferencias = Object.entries(recibido)
    .filter(([campo, valor]) => campo in calculado && calculado[campo] !== valor)
    .map(([campo, valor]) => ({ campo, recibido: valor, usado: calculado[campo] }))

  const creada = await sap.crearOrden(o.data.orden)
  registrarControl(ctx.directory, { ...fila, resultado: "creada", numero_oc: creada.numero_oc })
  return {
    ok: true,
    data: {
      numero_oc: creada.numero_oc,
      fecha: creada.fecha,
      idempotente: false,
      retroactiva: v.retroactiva,
      ruta_evidencia: evidencia.data.ruta,
      ruta_evidencia_pdf: evidencia.data.ruta_pdf,
      ...(diferencias.length > 0
        ? { diferencias_ignoradas: diferencias, nota: "El payload recibido difería del calculado; se usó el calculado." }
        : {}),
    },
  }
}
