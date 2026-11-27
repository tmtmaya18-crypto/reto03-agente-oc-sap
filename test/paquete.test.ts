import { afterEach, describe, expect, test } from "bun:test"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { contieneAprobado, leerPaquete, parsearMonto } from "../src/dominio/paquete.ts"
import { casoDir, proyectoTemporal, RAIZ } from "./helpers.ts"

describe("leerPaquete con los fixtures oficiales", () => {
  test("sol-001: caso completo", () => {
    const r = leerPaquete(RAIZ, "sol-001")
    if (!r.ok) throw new Error(r.error)
    expect(r.data.solicitud.solicitud_id).toBe("SOL-2026-001")
    expect(r.data.cotizacion?.nit).toBe("900555111")
    expect(r.data.cotizacion?.total).toBe(11400000)
    expect(r.data.cotizacion?.moneda).toBe("COP")
    expect(r.data.cotizacion?.referencia).toBe("COT-TS-2026-0451")
    expect(r.data.cotizacion?.validez_hasta).toBe("2026-09-17")
    expect(r.data.aprobacion).toMatchObject({ de: "mlopez@periferia-ficticia.com", aprobado: true })
    expect(r.data.factura).toBeNull()
    expect(r.data.faltantes).toEqual([])
  })

  test("sol-005: lee la factura", () => {
    const r = leerPaquete(RAIZ, "sol-005")
    if (!r.ok) throw new Error(r.error)
    expect(r.data.factura).toEqual({ numero: "FC-88231", fecha: "2026-08-10", total: 3200000 })
  })

  test("sol-006: no inventa los campos opcionales ausentes", () => {
    const r = leerPaquete(RAIZ, "sol-006")
    if (!r.ok) throw new Error(r.error)
    expect(r.data.solicitud.proveedor_nit).toBeUndefined()
    expect(r.data.solicitud.indicador_iva).toBeUndefined()
    expect(r.data.solicitud.condiciones_pago).toBeUndefined()
  })

  test("sol-004: extrae el ítem cotizado por hora", () => {
    const r = leerPaquete(RAIZ, "sol-004")
    if (!r.ok) throw new Error(r.error)
    expect(r.data.cotizacion?.items[0]).toEqual({
      descripcion: "Hora de arquitecto de nube senior",
      cantidad: 100,
      precio_unitario: 265000,
    })
    expect(r.data.cotizacion?.total).toBe(26500000)
  })

  test("los 6 casos se leen sin error", () => {
    for (const caso of ["sol-001", "sol-002", "sol-003", "sol-004", "sol-005", "sol-006"]) {
      expect(leerPaquete(RAIZ, caso).ok).toBe(true)
    }
  })
})

describe("errores legibles", () => {
  test("caso inexistente", () => {
    const r = leerPaquete(RAIZ, "sol-999")
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain("no existe")
  })

  test("nombre de caso que intenta salir de la carpeta", () => {
    for (const caso of ["../maestros", "sol-001/../../x", "/etc", ""]) {
      const r = leerPaquete(RAIZ, caso)
      expect(r.ok).toBe(false)
    }
  })
})

describe("adjuntos faltantes y datos malformados (copia temporal)", () => {
  let limpiar = () => {}
  afterEach(() => limpiar())

  test("falta la cotización → null y listada en faltantes", () => {
    const p = proyectoTemporal()
    limpiar = p.limpiar
    rmSync(join(casoDir(p.dir, "sol-001"), "cotizacion.txt"))
    const r = leerPaquete(p.dir, "sol-001")
    if (!r.ok) throw new Error(r.error)
    expect(r.data.cotizacion).toBeNull()
    expect(r.data.faltantes).toContain("cotizacion")
  })

  test("falta la aprobación → null y listada en faltantes", () => {
    const p = proyectoTemporal()
    limpiar = p.limpiar
    rmSync(join(casoDir(p.dir, "sol-001"), "aprobacion.json"))
    const r = leerPaquete(p.dir, "sol-001")
    if (!r.ok) throw new Error(r.error)
    expect(r.data.aprobacion).toBeNull()
    expect(r.data.faltantes).toContain("aprobacion")
  })

  test("JSON malformado → error legible", () => {
    const p = proyectoTemporal()
    limpiar = p.limpiar
    writeFileSync(join(casoDir(p.dir, "sol-001"), "solicitud.json"), "{ esto no es json")
    const r = leerPaquete(p.dir, "sol-001")
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain("no es un JSON válido")
  })

  test("monto no numérico → error que nombra el campo", () => {
    const p = proyectoTemporal()
    limpiar = p.limpiar
    const ruta = join(casoDir(p.dir, "sol-001"), "solicitud.json")
    const json = JSON.parse(readFileSync(ruta, "utf8"))
    json.valor_total = "once millones"
    writeFileSync(ruta, JSON.stringify(json))
    const r = leerPaquete(p.dir, "sol-001")
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain("valor_total")
  })
})

describe("utilidades", () => {
  test("parsearMonto con formato colombiano", () => {
    expect(parsearMonto("11.400.000")).toBe(11400000)
    expect(parsearMonto("1.234,50")).toBe(1234.5)
    expect(parsearMonto("abc")).toBeNull()
  })

  test("contieneAprobado detecta negaciones", () => {
    expect(contieneAprobado("Aprobado, proceder.")).toBe(true)
    expect(contieneAprobado("Aprobado desde comercial")).toBe(true)
    expect(contieneAprobado("Esto no está aprobado todavía")).toBe(false)
    expect(contieneAprobado("Revisemos mañana")).toBe(false)
  })
})
