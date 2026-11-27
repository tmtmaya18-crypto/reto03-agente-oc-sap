// SAP simulado sobre out/sap/ordenes.jsonl: una línea JSON por OC.
// No guarda nada en memoria: cada operación relee el archivo, así la numeración sobrevive reinicios.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { cargarMaestros, normalizarNit } from "../dominio/maestros.ts"
import type { OrdenCompra } from "../dominio/tipos.ts"
import type { SapAdapter } from "./adapter.ts"

export const PRIMER_NUMERO_OC = 4500000001

export type RegistroOrden = { numero_oc: string; fecha: string; orden: OrdenCompra }

export const rutaOrdenes = (directory: string) => join(directory, "out", "sap", "ordenes.jsonl")

export class SapMock implements SapAdapter {
  constructor(private readonly directory: string) {}

  listarOrdenes(): RegistroOrden[] {
    const ruta = rutaOrdenes(this.directory)
    if (!existsSync(ruta)) return []
    return readFileSync(ruta, "utf8")
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as RegistroOrden)
  }

  async consultarProveedor(nit: string) {
    const m = cargarMaestros(this.directory)
    if (!m.ok) return null
    const p = m.data.proveedores.find((x) => normalizarNit(x.nit) === normalizarNit(nit))
    return p ? { codigo_sap: p.codigo_sap, activo: p.activo } : null
  }

  async crearOrden(orden: OrdenCompra) {
    const ordenes = this.listarOrdenes()
    const ultimo = ordenes.reduce((max, o) => Math.max(max, Number(o.numero_oc)), PRIMER_NUMERO_OC - 1)
    const registro: RegistroOrden = { numero_oc: String(ultimo + 1), fecha: new Date().toISOString(), orden }
    const ruta = rutaOrdenes(this.directory)
    mkdirSync(dirname(ruta), { recursive: true })
    appendFileSync(ruta, `${JSON.stringify(registro)}\n`)
    return { numero_oc: registro.numero_oc, fecha: registro.fecha }
  }

  async buscarOrdenPorReferencia(solicitud_id: string) {
    const o = this.listarOrdenes().find((x) => x.orden.referencia.solicitud_id === solicitud_id)
    return o ? { numero_oc: o.numero_oc, fecha: o.fecha } : null
  }
}
