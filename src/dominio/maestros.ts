// Carga de los cuatro maestros y búsquedas sobre ellos.
import { join } from "node:path"
import { z } from "zod"
import { leerJson, rutas } from "./archivos.ts"
import {
  CentroCostoSchema,
  CondicionPagoSchema,
  IndicadorIvaSchema,
  ProveedorSchema,
  ok,
  type CentroCosto,
  type Maestros,
  type Proveedor,
  type Resultado,
} from "./tipos.ts"

export function cargarMaestros(directory: string): Resultado<Maestros> {
  const base = rutas.maestros(directory)
  const proveedores = leerJson(join(base, "proveedores.json"), z.array(ProveedorSchema), "maestros/proveedores.json")
  if (!proveedores.ok) return proveedores
  const centros = leerJson(join(base, "centros-costo.json"), z.array(CentroCostoSchema), "maestros/centros-costo.json")
  if (!centros.ok) return centros
  const iva = leerJson(join(base, "indicadores-iva.json"), z.array(IndicadorIvaSchema), "maestros/indicadores-iva.json")
  if (!iva.ok) return iva
  const pago = leerJson(join(base, "condiciones-pago.json"), z.array(CondicionPagoSchema), "maestros/condiciones-pago.json")
  if (!pago.ok) return pago
  return ok({ proveedores: proveedores.data, centros: centros.data, indicadoresIva: iva.data, condicionesPago: pago.data })
}

/** "TecnoSuministros S.A.S." → "tecnosuministros s a s": sin tildes, sin puntuación, minúsculas. */
export function normalizarNombre(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** "900.555.111-2" → "900555111": quita puntos, espacios y el dígito de verificación. */
export function normalizarNit(nit: string): string {
  return nit.replace(/-\d\s*$/, "").replace(/\D/g, "")
}

export type ProveedorEncontrado = { proveedor: Proveedor; por: "nit" | "nombre" }

/** RC1: por NIT si lo hay; si no, por nombre normalizado. */
export function buscarProveedor(
  maestros: Maestros,
  datos: { nit?: string | undefined; nombre: string },
): ProveedorEncontrado | null {
  if (datos.nit) {
    const nit = normalizarNit(datos.nit)
    const p = maestros.proveedores.find((x) => normalizarNit(x.nit) === nit)
    return p ? { proveedor: p, por: "nit" } : null
  }
  const nombre = normalizarNombre(datos.nombre)
  const p = maestros.proveedores.find((x) => normalizarNombre(x.nombre) === nombre)
  return p ? { proveedor: p, por: "nombre" } : null
}

export function buscarCentro(maestros: Maestros, centro: string): CentroCosto | null {
  return maestros.centros.find((c) => c.centro_costo === centro) ?? null
}
