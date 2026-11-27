import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { registrarControl, rutaControl } from "../src/control.ts"
import { generarEvidencia, sha256 } from "../src/dominio/evidencia.ts"
import { construirOrden } from "../src/dominio/payload.ts"
import { SapMock } from "../src/sap/mock.ts"
import { casoDir, proyectoTemporal } from "./helpers.ts"

let dir = ""
let limpiar = () => {}
beforeEach(() => {
  const p = proyectoTemporal()
  dir = p.dir
  limpiar = p.limpiar
})
afterEach(() => limpiar())

function orden(caso: string) {
  const r = construirOrden(dir, caso)
  if (!r.ok) throw new Error(r.error)
  return r.data.orden
}

describe("SAP simulado", () => {
  test("numeración secuencial desde 4500000001", async () => {
    const sap = new SapMock(dir)
    expect((await sap.crearOrden(orden("sol-001"))).numero_oc).toBe("4500000001")
    expect((await sap.crearOrden(orden("sol-004"))).numero_oc).toBe("4500000002")
  })

  test("la numeración continúa con una instancia nueva (sobrevive reinicios)", async () => {
    await new SapMock(dir).crearOrden(orden("sol-001"))
    expect((await new SapMock(dir).crearOrden(orden("sol-005"))).numero_oc).toBe("4500000002")
  })

  test("búsqueda por referencia", async () => {
    const sap = new SapMock(dir)
    expect(await sap.buscarOrdenPorReferencia("SOL-2026-001")).toBeNull()
    await sap.crearOrden(orden("sol-001"))
    expect((await sap.buscarOrdenPorReferencia("SOL-2026-001"))?.numero_oc).toBe("4500000001")
  })

  test("consultar proveedor inactivo", async () => {
    expect(await new SapMock(dir).consultarProveedor("901777888")).toEqual({ codigo_sap: "100402", activo: false })
    expect(await new SapMock(dir).consultarProveedor("000")).toBeNull()
  })
})

describe("control.csv", () => {
  test("crea el encabezado y separa códigos con |", () => {
    registrarControl(dir, {
      solicitud_id: "SOL-2026-005",
      resultado: "creada",
      numero_oc: "4500000003",
      retroactiva: true,
      bloqueos: [],
      confirmaciones: ["RC8"],
    })
    registrarControl(dir, {
      solicitud_id: "SOL-2026-003",
      resultado: "bloqueada",
      numero_oc: null,
      retroactiva: false,
      bloqueos: ["RC2", "RC3"],
      confirmaciones: [],
    })
    const lineas = readFileSync(rutaControl(dir), "utf8").trim().split("\n")
    expect(lineas[0]).toBe("solicitud_id,resultado,numero_oc,retroactiva,bloqueos,confirmaciones,ts")
    expect(lineas[1]).toMatch(/^SOL-2026-005,creada,4500000003,true,,RC8,\d{4}-/)
    expect(lineas[2]).toMatch(/^SOL-2026-003,bloqueada,,false,RC2\|RC3,,/)
  })
})

describe("evidencia", () => {
  test("txt con encabezados y sha256 de su contenido", async () => {
    const r = await generarEvidencia(dir, "sol-001")
    if (!r.ok) throw new Error(r.error)
    const texto = readFileSync(join(dir, r.data.ruta), "utf8")
    expect(texto).toContain("De: mlopez@periferia-ficticia.com")
    expect(texto).toContain("Asunto: RE: Solicitud de orden de compra SOL-001")
    expect(r.data.sha256).toBe(sha256(texto))
    expect(r.data.ruta).toBe("out/sol-001/aprobacion.txt")
  })

  test("hash determinista entre corridas", async () => {
    const a = await generarEvidencia(dir, "sol-004")
    const b = await generarEvidencia(dir, "sol-004")
    expect(a.ok && b.ok && a.data.sha256 === b.data.sha256).toBe(true)
  })

  test("PDF válido", async () => {
    const r = await generarEvidencia(dir, "sol-004")
    if (!r.ok) throw new Error(r.error)
    const pdf = readFileSync(join(dir, r.data.ruta_pdf))
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
    expect(pdf.length).toBeGreaterThan(1000)
  })

  test("sin aprobación → error y no escribe archivos", async () => {
    rmSync(join(casoDir(dir, "sol-001"), "aprobacion.json"))
    const r = await generarEvidencia(dir, "sol-001")
    expect(r.ok).toBe(false)
    expect(existsSync(join(dir, "out", "sol-001", "aprobacion.txt"))).toBe(false)
  })
})

describe("payload", () => {
  test("sol-004 según el spec", () => {
    const o = orden("sol-004")
    expect(o.proveedor.codigo_sap).toBe("100310")
    expect(o.moneda).toBe("COP")
    expect(o.condiciones_pago).toBe("Z000")
    expect(o.posiciones[0]).toMatchObject({
      numero: 10,
      cantidad: 100,
      precio_unitario: 250000,
      unidad: "H",
      centro_costo: "CC-1010",
      subarea: "Desarrollo",
      indicador_iva: "C1",
    })
    expect(o.excepciones).toEqual([expect.objectContaining({ codigo: "RC5", confirmado_por: null })])
    expect(o.referencia.cotizacion_ref).toBe("CA-2026-0310")
  })

  test("sol-002 bloqueada → error con RC1", () => {
    const r = construirOrden(dir, "sol-002")
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain("RC1")
  })

  test("sol-001: unidad UN y descripción de 40 caracteres o menos", () => {
    const o = orden("sol-001")
    expect(o.posiciones[0]?.unidad).toBe("UN")
    expect(o.posiciones[0]!.descripcion.length).toBeLessThanOrEqual(40)
  })

  test("el hash del payload es el mismo de la evidencia", async () => {
    const o = orden("sol-001")
    const ev = await generarEvidencia(dir, "sol-001")
    expect(ev.ok && ev.data.sha256).toBe(o.aprobador.evidencia_sha256)
  })

  test("trazabilidad de sol-006", () => {
    const r = construirOrden(dir, "sol-006")
    if (!r.ok) throw new Error(r.error)
    const t = JSON.parse(readFileSync(join(dir, r.data.ruta_trazabilidad), "utf8"))
    expect(t["proveedor.nit"].fuente).toBe("maestro.proveedores")
    expect(t["posiciones[0].indicador_iva"]).toMatchObject({ valor: "C1", fuente: "derivado" })
    expect(t["condiciones_pago"]).toMatchObject({ valor: "Z030", fuente: "derivado" })
  })

  test("confirmado_por se marca cuando se pasa", () => {
    const r = construirOrden(dir, "sol-005", { confirmadoPor: "analista" })
    if (!r.ok) throw new Error(r.error)
    expect(r.data.orden.excepciones).toEqual([expect.objectContaining({ codigo: "RC8", confirmado_por: "analista" })])
  })
})
