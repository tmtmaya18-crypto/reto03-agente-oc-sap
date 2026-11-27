import { describe, expect, test } from "bun:test"
import { derivarUnidad, evaluar, recortarDescripcion, type Validacion } from "../src/dominio/controles.ts"
import { cargarMaestros } from "../src/dominio/maestros.ts"
import { leerPaquete } from "../src/dominio/paquete.ts"
import type { Maestros } from "../src/dominio/tipos.ts"
import { RAIZ } from "./helpers.ts"

function maestros(): Maestros {
  const m = cargarMaestros(RAIZ)
  if (!m.ok) throw new Error(m.error)
  return m.data
}

function validar(caso: string): Validacion {
  const p = leerPaquete(RAIZ, caso)
  if (!p.ok) throw new Error(p.error)
  return evaluar(p.data, maestros())
}

const estado = (v: Validacion, codigo: string) => v.reglas.find((r) => r.codigo === codigo)?.estado
const codigos = (lista: { codigo: string }[]) => lista.map((x) => x.codigo)

describe("resultado esperado de los 6 casos", () => {
  test("sol-001: limpio", () => {
    const v = validar("sol-001")
    expect(v.apta).toBe(true)
    expect(v.bloqueos).toEqual([])
    expect(v.confirmaciones).toEqual([])
    expect(v.retroactiva).toBe(false)
    expect(v.reglas).toHaveLength(10)
    for (const r of v.reglas) expect(["pasa", "no_aplica"]).toContain(r.estado)
  })

  test("sol-002: bloqueada por RC1 (proveedor inexistente)", () => {
    const v = validar("sol-002")
    expect(v.apta).toBe(false)
    expect(codigos(v.bloqueos)).toEqual(["RC1"])
    expect(v.bloqueos[0]?.accion_sugerida.length).toBeGreaterThan(10)
  })

  test("sol-003: RC2 y RC3 bloquean, nadie alcanza el tope → escalar", () => {
    const v = validar("sol-003")
    expect(v.apta).toBe(false)
    expect(codigos(v.bloqueos)).toEqual(["RC2", "RC3"])
    expect(v.aprobadores_suficientes).toEqual([])
    const rc3 = v.bloqueos.find((b) => b.codigo === "RC3")
    expect(rc3?.detalle).toContain("tope 0")
    expect(rc3?.accion_sugerida).toContain("Escalar")
    // No recomienda a rtorres: su tope (30M) no alcanza
    expect(rc3?.accion_sugerida).not.toContain("Pedir la aprobación a")
  })

  test("sol-004: apta con confirmación RC5 del 6 %", () => {
    const v = validar("sol-004")
    expect(v.apta).toBe(true)
    expect(codigos(v.confirmaciones)).toEqual(["RC5"])
    expect(v.confirmaciones[0]?.valores).toEqual({ solicitud: 25000000, cotizacion: 26500000, diferencia_pct: 6 })
    expect(estado(v, "RC4")).toBe("pasa")
    expect(estado(v, "RC9")).toBe("pasa") // aprobación el mismo día, a las 18:45
    expect(v.derivados.unidad?.valor).toBe("H")
  })

  test("sol-005: retroactiva, confirmación RC8", () => {
    const v = validar("sol-005")
    expect(v.apta).toBe(true)
    expect(v.retroactiva).toBe(true)
    expect(codigos(v.confirmaciones)).toEqual(["RC8"])
  })

  test("sol-006: proveedor por nombre, IVA derivado con confirmación, pago derivado sin confirmación", () => {
    const v = validar("sol-006")
    expect(v.apta).toBe(true)
    expect(estado(v, "RC1")).toBe("pasa")
    expect(v.derivados.proveedor_nit?.valor).toBe("900555111")
    expect(codigos(v.confirmaciones)).toEqual(["RC6"])
    expect(v.derivados.indicador_iva?.valor).toBe("C1")
    expect(v.derivados.condiciones_pago?.valor).toBe("Z030")
    expect(estado(v, "RC7")).toBe("pasa")
  })

  test("RC10 pasa en los 6 casos", () => {
    for (const caso of ["sol-001", "sol-002", "sol-003", "sol-004", "sol-005", "sol-006"]) {
      expect(estado(validar(caso), "RC10")).toBe("pasa")
    }
  })
})

describe("reglas con datos modificados en memoria", () => {
  function paquete(caso: string) {
    const p = leerPaquete(RAIZ, caso)
    if (!p.ok) throw new Error(p.error)
    return p.data
  }

  test("RC1 bloquea un proveedor inactivo", () => {
    const p = paquete("sol-001")
    p.solicitud.proveedor_nit = "901777888"
    const v = evaluar(p, maestros())
    expect(v.bloqueos.find((b) => b.codigo === "RC1")?.detalle).toContain("inactivo")
  })

  test("RC3 recomienda a quien sí alcanza el tope", () => {
    const p = paquete("sol-001")
    p.solicitud.cantidad = 1
    p.solicitud.valor_unitario = 60000000
    p.solicitud.valor_total = 60000000
    const v = evaluar(p, maestros())
    expect(codigos(v.bloqueos)).toContain("RC3")
    expect(v.aprobadores_suficientes.map((x) => x.email)).toEqual(["dgarcia@periferia-ficticia.com"])
    expect(v.bloqueos.find((b) => b.codigo === "RC3")?.accion_sugerida).toContain("dgarcia")
  })

  test("RC4 bloquea una subárea ajena al centro", () => {
    const p = paquete("sol-001")
    p.solicitud.subarea = "Marketing"
    expect(codigos(evaluar(p, maestros()).bloqueos)).toEqual(["RC4"])
  })

  test("RC5 pide confirmación si no hay cotización", () => {
    const p = paquete("sol-001")
    p.cotizacion = null
    expect(codigos(evaluar(p, maestros()).confirmaciones)).toEqual(["RC5"])
  })

  test("RC9 pide confirmación si la aprobación es de un día anterior", () => {
    const p = paquete("sol-001")
    if (p.aprobacion) p.aprobacion.fecha = "2026-08-19T23:59:00-05:00"
    expect(codigos(evaluar(p, maestros()).confirmaciones)).toEqual(["RC9"])
  })

  test("RC10 bloquea si cantidad × unitario no da el total", () => {
    const p = paquete("sol-001")
    p.solicitud.valor_total = 11400002
    const v = evaluar(p, maestros())
    expect(codigos(v.bloqueos)).toEqual(["RC10"])
  })

  test("RC10 tolera ±1 unidad monetaria", () => {
    const p = paquete("sol-001")
    p.solicitud.valor_total = 11400001
    p.cotizacion = { ...p.cotizacion!, total: 11400001 }
    expect(evaluar(p, maestros()).bloqueos).toEqual([])
  })
})

describe("derivados de la posición", () => {
  test("descripción recortada sin partir palabras", () => {
    const v = validar("sol-001")
    const d = v.derivados.descripcion
    expect(d?.valor).toBe("Renovación licencias antivirus")
    expect(d!.valor.length).toBeLessThanOrEqual(40)
    expect(d?.detalle).toContain("Renovación licencias antivirus corporativo 120 puestos")
  })

  test("recortarDescripcion", () => {
    expect(recortarDescripcion("corta")).toBe("corta")
    expect(recortarDescripcion("Mobiliario para nueva sede: 40 puestos de trabajo con silla ergonómica")).toBe(
      "Mobiliario para nueva sede: 40 puestos",
    )
    expect(recortarDescripcion("x".repeat(50))).toHaveLength(40)
    // No termina en conectores sueltos
    expect(recortarDescripcion("Bolsa de 100 horas de arquitectura de nube para migración")).toBe("Bolsa de 100 horas de arquitectura")
    expect(recortarDescripcion("Diademas con micrófono para la mesa de soporte")).toBe("Diademas con micrófono para la mesa")
  })

  test("unidad: licencias de 12 meses son UN, horas son H", () => {
    expect(derivarUnidad("Licencia antivirus corporativo 12 meses")).toBe("UN")
    expect(derivarUnidad("Hora de arquitecto de nube senior")).toBe("H")
    expect(derivarUnidad("Soporte mensual de servidores")).toBe("MES")
  })
})
