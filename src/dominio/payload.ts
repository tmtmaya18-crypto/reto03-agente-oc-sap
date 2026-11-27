// HU-3: construcción de la OrdenCompra (PRD 7.4) con trazabilidad por campo.
// Todo se recalcula desde disco: lo que el modelo envíe nunca altera la orden.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { rutas } from "./archivos.ts"
import { evaluar, type Validacion } from "./controles.ts"
import { sha256, textoEvidencia } from "./evidencia.ts"
import { cargarMaestros } from "./maestros.ts"
import { leerAprobacionArchivo, leerPaquete } from "./paquete.ts"
import { describirErrorZod, fallo, ok, OrdenCompraSchema, type OrdenCompra, type Paquete, type Resultado } from "./tipos.ts"

export type Fuente = "solicitud" | "cotizacion" | "aprobacion" | "correo" | "maestro.proveedores" | "derivado" | "constante" | "evidencia"
export type Trazabilidad = Record<string, { valor: string | number | null; fuente: Fuente; detalle?: string }>

export type CasoEvaluado = { paquete: Paquete; validacion: Validacion; proveedor: { codigo_sap: string; nit: string; nombre: string } | null }

/** Lee, valida y resuelve el contexto de un caso. Base común de validar, construir y crear. */
export function evaluarCaso(directory: string, caso: string): Resultado<CasoEvaluado> {
  const p = leerPaquete(directory, caso)
  if (!p.ok) return p
  const m = cargarMaestros(directory)
  if (!m.ok) return m
  const { contexto, ...validacion } = evaluar(p.data, m.data)
  const prov = contexto.proveedor
  return ok({
    paquete: p.data,
    validacion,
    proveedor: prov ? { codigo_sap: prov.codigo_sap, nit: prov.nit, nombre: prov.nombre } : null,
  })
}

export type OrdenConstruida = { orden: OrdenCompra; trazabilidad: Trazabilidad; ruta_trazabilidad: string; validacion: Validacion }

export function construirOrden(
  directory: string,
  caso: string,
  opciones: { confirmadoPor?: string | null } = {},
): Resultado<OrdenConstruida> {
  const e = evaluarCaso(directory, caso)
  if (!e.ok) return e
  const { paquete, validacion, proveedor } = e.data
  if (!validacion.apta || !proveedor || !paquete.aprobacion) {
    const lista = validacion.bloqueos.map((b) => `${b.codigo}: ${b.detalle}`).join(" | ")
    return fallo(`No se puede construir la OC de ${caso}: tiene bloqueos. ${lista}`)
  }
  const aprobArchivo = leerAprobacionArchivo(directory, caso)
  if (!aprobArchivo.ok || !aprobArchivo.data) return fallo(`No se pudo leer la aprobación de ${caso}.`)

  const s = paquete.solicitud
  const d = validacion.derivados
  const cot = paquete.cotizacion
  const hash = sha256(textoEvidencia(aprobArchivo.data))
  const descripcion = d.descripcion?.valor ?? s.descripcion.trim()
  const iva = s.indicador_iva ?? d.indicador_iva?.valor ?? ""
  const pago = s.condiciones_pago ?? d.condiciones_pago?.valor ?? ""
  const unidad = d.unidad?.valor ?? "UN"
  const confirmadoPor = opciones.confirmadoPor ?? null

  const candidato = {
    referencia: { solicitud_id: s.solicitud_id, correo_id: paquete.correo.id, cotizacion_ref: cot?.referencia ?? null },
    sociedad: "1000",
    organizacion_compras: "1000",
    proveedor,
    moneda: s.moneda,
    condiciones_pago: pago,
    aprobador: { email: paquete.aprobacion.de, fecha_aprobacion: paquete.aprobacion.fecha, evidencia_sha256: hash },
    posiciones: [
      {
        numero: 10,
        descripcion,
        cantidad: s.cantidad,
        unidad,
        precio_unitario: s.valor_unitario,
        centro_costo: s.centro_costo,
        subarea: s.subarea,
        indicador_iva: iva,
      },
    ],
    excepciones: validacion.confirmaciones.map((c) => ({ codigo: c.codigo, detalle: c.detalle, confirmado_por: confirmadoPor })),
  }
  const r = OrdenCompraSchema.safeParse(candidato)
  if (!r.success) return fallo(`La OC de ${caso} no cumple el esquema SAP: ${describirErrorZod(r.error)}`)

  const trazabilidad: Trazabilidad = {
    "referencia.solicitud_id": { valor: s.solicitud_id, fuente: "solicitud" },
    "referencia.correo_id": { valor: paquete.correo.id, fuente: "correo" },
    "referencia.cotizacion_ref": { valor: cot?.referencia ?? null, fuente: "cotizacion" },
    sociedad: { valor: "1000", fuente: "constante" },
    organizacion_compras: { valor: "1000", fuente: "constante" },
    "proveedor.codigo_sap": { valor: proveedor.codigo_sap, fuente: "maestro.proveedores" },
    "proveedor.nit": { valor: proveedor.nit, fuente: "maestro.proveedores", detalle: d.proveedor_nit?.detalle },
    "proveedor.nombre": { valor: proveedor.nombre, fuente: "maestro.proveedores" },
    moneda: { valor: s.moneda, fuente: "solicitud" },
    condiciones_pago: s.condiciones_pago
      ? { valor: pago, fuente: "solicitud" }
      : { valor: pago, fuente: "derivado", detalle: d.condiciones_pago?.detalle },
    "aprobador.email": { valor: paquete.aprobacion.de, fuente: "aprobacion" },
    "aprobador.fecha_aprobacion": { valor: paquete.aprobacion.fecha, fuente: "aprobacion" },
    "aprobador.evidencia_sha256": { valor: hash, fuente: "evidencia", detalle: "sha256 de out/<caso>/aprobacion.txt" },
    "posiciones[0].numero": { valor: 10, fuente: "constante" },
    "posiciones[0].descripcion": d.descripcion
      ? { valor: descripcion, fuente: "derivado", detalle: d.descripcion.detalle }
      : { valor: descripcion, fuente: "solicitud" },
    "posiciones[0].cantidad": { valor: s.cantidad, fuente: "solicitud" },
    "posiciones[0].unidad": { valor: unidad, fuente: "derivado", detalle: d.unidad?.detalle },
    "posiciones[0].precio_unitario": { valor: s.valor_unitario, fuente: "solicitud" },
    "posiciones[0].centro_costo": { valor: s.centro_costo, fuente: "solicitud" },
    "posiciones[0].subarea": { valor: s.subarea, fuente: "solicitud" },
    "posiciones[0].indicador_iva": s.indicador_iva
      ? { valor: iva, fuente: "solicitud" }
      : { valor: iva, fuente: "derivado", detalle: d.indicador_iva?.detalle },
  }

  const dir = rutas.outCaso(directory, caso)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "trazabilidad.json"), `${JSON.stringify(trazabilidad, null, 2)}\n`)
  return ok({ orden: r.data, trazabilidad, ruta_trazabilidad: `out/${caso}/trazabilidad.json`, validacion })
}
