// HU-1: lectura y normalización del paquete de un caso (PRD 7.2).
// Un adjunto ausente es `null` + nombre en `faltantes`; solo correo y solicitud son indispensables.
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { leerJson, leerTexto, rutas, validarNombreCaso } from "./archivos.ts"
import { normalizarNit } from "./maestros.ts"
import {
  AprobacionArchivoSchema,
  CorreoSchema,
  SolicitudSchema,
  fallo,
  ok,
  type AprobacionArchivo,
  type Cotizacion,
  type ItemCotizacion,
  type Paquete,
  type Resultado,
} from "./tipos.ts"

/** "11.400.000" → 11400000; "1.234,50" → 1234.5. Formato colombiano: punto de miles, coma decimal. */
export function parsearMonto(texto: string): number | null {
  const limpio = texto.trim().replace(/\./g, "").replace(",", ".")
  if (!/^\d+(\.\d+)?$/.test(limpio)) return null
  return Number(limpio)
}

function campo(texto: string, etiqueta: RegExp): string | null {
  const m = texto.match(etiqueta)
  return m?.[1]?.trim() ?? null
}

/** Suma días a una fecha AAAA-MM-DD sin depender de la zona horaria local. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha.slice(0, 10)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

function parsearItems(texto: string): ItemCotizacion[] {
  // "1. Hora de arquitecto ... | Cantidad: 100 | Precio unitario (IVA incl.): COP 265.000 | Subtotal: ..."
  const items: ItemCotizacion[] = []
  for (const linea of texto.split("\n")) {
    const m = linea.match(/^\s*\d+\.\s*([^|]+)\|(.*)$/)
    if (!m?.[1] || m[2] === undefined) continue
    const cantidad = campo(m[2], /Cantidad:\s*([\d.,]+)/i)
    const precio = campo(m[2], /Precio unitario[^:]*:\s*[A-Z]{3}\s*([\d.,]+)/i)
    items.push({
      descripcion: m[1].trim(),
      cantidad: cantidad ? parsearMonto(cantidad) : null,
      precio_unitario: precio ? parsearMonto(precio) : null,
    })
  }
  return items
}

/** Extrae los datos de la cotización. Devuelve null si no encuentra el total (sin total no sirve para RC5). */
export function parsearCotizacion(texto: string): Cotizacion | null {
  const total = texto.match(/^TOTAL[^:\n]*:\s*([A-Z]{3})\s*([\d.,]+)/m)
  const monto = total?.[2] ? parsearMonto(total[2]) : null
  if (!total?.[1] || monto === null) return null
  const nit = campo(texto, /^NIT:\s*(.+)$/m)
  const fecha = campo(texto, /^Fecha:\s*(\d{4}-\d{2}-\d{2})/m)
  const dias = campo(texto, /^Validez[^:]*:\s*(\d+)\s*d[ií]as/im)
  return {
    proveedor: campo(texto, /^Proveedor:\s*(.+)$/m) ?? "",
    nit: nit ? normalizarNit(nit) : null,
    total: monto,
    moneda: total[1],
    validez_hasta: fecha && dias ? sumarDias(fecha, Number(dias)) : null,
    texto,
    referencia: campo(texto, /^COTIZACI[ÓO]N\s+(\S+)/m),
    fecha,
    items: parsearItems(texto),
  }
}

export function parsearFactura(texto: string): Paquete["factura"] {
  const numero = campo(texto, /FACTURA[^\n]*?No\.\s*(\S+)/i)
  const fecha = campo(texto, /Fecha de emisi[óo]n:\s*(\d{4}-\d{2}-\d{2})/i)
  const total = texto.match(/^TOTAL[^:\n]*:\s*[A-Z]{3}\s*([\d.,]+)/m)
  const monto = total?.[1] ? parsearMonto(total[1]) : null
  if (!numero || !fecha || monto === null) return null
  return { numero, fecha, total: monto }
}

/** "Aprobado" en el cuerpo, salvo que esté negado ("no aprobado", "no está aprobado"). */
export function contieneAprobado(cuerpo: string): boolean {
  if (/\bno\s+(est[aá]\s+)?aprobad[oa]\b/i.test(cuerpo)) return false
  return /\baprobad[oa]\b/i.test(cuerpo)
}

/** Lee el aprobacion.json crudo (con para/asunto), que necesita la evidencia. */
export function leerAprobacionArchivo(directory: string, caso: string): Resultado<AprobacionArchivo | null> {
  const nombre = validarNombreCaso(caso)
  if (!nombre.ok) return nombre
  const ruta = join(rutas.caso(directory, caso), "aprobacion.json")
  if (!existsSync(ruta)) return ok(null)
  return leerJson(ruta, AprobacionArchivoSchema, `${caso}/aprobacion.json`)
}

const PEDIR = "Pide al solicitante que reenvíe el paquete completo."

/** Para que el agente sugiera un caso real en vez de adivinar uno. */
export function casosDisponibles(directory: string): string {
  try {
    const casos = readdirSync(rutas.solicitudes(directory), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
    return casos.length ? `Casos disponibles: ${casos.join(", ")}.` : ""
  } catch {
    return ""
  }
}

export function leerPaquete(directory: string, caso: string): Resultado<Paquete> {
  const nombre = validarNombreCaso(caso)
  if (!nombre.ok) return nombre
  const dir = rutas.caso(directory, caso)
  if (!existsSync(dir)) return fallo(`El caso "${caso}" no existe en fixtures/reto-03/solicitudes/. ${casosDisponibles(directory)}`)

  const correo = leerJson(join(dir, "correo.json"), CorreoSchema, `${caso}/correo.json`)
  if (!correo.ok) return fallo(`${correo.error} ${PEDIR}`)
  const solicitud = leerJson(join(dir, "solicitud.json"), SolicitudSchema, `${caso}/solicitud.json`)
  if (!solicitud.ok) return fallo(`${solicitud.error} Pide al solicitante que corrija el Excel de solicitud.`)

  const faltantes: string[] = []

  const textoCot = leerTexto(join(dir, "cotizacion.txt"))
  const cotizacion = textoCot === null ? null : parsearCotizacion(textoCot)
  if (textoCot === null) faltantes.push("cotizacion")
  else if (cotizacion === null) faltantes.push("cotizacion (no se pudo leer el total)")

  const aprob = leerAprobacionArchivo(directory, caso)
  if (!aprob.ok) return fallo(`${aprob.error} ${PEDIR}`)
  if (aprob.data === null) faltantes.push("aprobacion")

  const textoFac = leerTexto(join(dir, "factura.txt"))
  const factura = textoFac === null ? null : parsearFactura(textoFac)
  if (textoFac !== null && factura === null) faltantes.push("factura (no se pudo leer número, fecha o total)")

  const c = correo.data
  return ok({
    correo: { id: c.id, de: c.de, asunto: c.asunto, fecha: c.fecha },
    solicitud: solicitud.data,
    cotizacion,
    aprobacion: aprob.data && {
      de: aprob.data.de,
      fecha: aprob.data.fecha,
      aprobado: contieneAprobado(aprob.data.cuerpo),
      texto: aprob.data.cuerpo,
    },
    factura,
    faltantes,
  })
}
