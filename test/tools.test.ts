import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { rutaControl } from "../src/control.ts"
import { SapMock } from "../src/sap/mock.ts"
import * as oc from "../src/tools/oc.ts"
import type { ContextoHerramienta } from "../src/tools/tipos.ts"
import { proyectoTemporal } from "./helpers.ts"

let ctx: ContextoHerramienta
let limpiar = () => {}
beforeEach(() => {
  const p = proyectoTemporal()
  ctx = { directory: p.dir, sessionId: "test" }
  limpiar = p.limpiar
})
afterEach(() => limpiar())

const ejecutar = async (h: { execute(a: never, c: ContextoHerramienta): Promise<string> }, args: object): Promise<unknown> =>
  JSON.parse(await h.execute(args as never, ctx))

/** Navega un JSON por ruta "data.orden.posiciones.0.unidad" sin usar `any`. */
function en(valor: unknown, ruta: string): unknown {
  return ruta.split(".").reduce<unknown>((actual, clave) => {
    if (actual === null || typeof actual !== "object") return undefined
    return (actual as Record<string, unknown>)[clave]
  }, valor)
}

const control = () => readFileSync(rutaControl(ctx.directory), "utf8").trim().split("\n").slice(1)
const ordenes = () => new SapMock(ctx.directory).listarOrdenes()

describe("contrato", () => {
  test("cada herramienta tiene description, args con .describe() y execute", () => {
    for (const h of Object.values(oc)) {
      expect(typeof h.description).toBe("string")
      expect(typeof h.execute).toBe("function")
      for (const esquema of Object.values(h.args)) {
        expect((esquema as { description?: string }).description?.length ?? 0).toBeGreaterThan(5)
      }
    }
    expect(Object.keys(oc).sort()).toEqual(["construir_payload", "crear", "generar_evidencia", "leer_paquete", "validar"])
  })

  test("nunca lanza: devuelve string JSON aun con un caso inválido", async () => {
    for (const h of Object.values(oc)) {
      const r = await ejecutar(h, { caso: "../../etc" })
      expect(en(r, "ok")).toBe(false)
      expect(typeof en(r, "error")).toBe("string")
    }
  })
})

describe("valores releídos desde disco", () => {
  test("oc_validar ignora un paquete alterado (sol-002 con NIT existente)", async () => {
    const r = await ejecutar(oc.validar, { caso: "sol-002", paquete: { solicitud: { proveedor_nit: "900555111" } } })
    expect(en(r, "data.apta")).toBe(false)
    expect(en(r, "data.bloqueos.0.codigo")).toBe("RC1")
    expect(String(en(r, "data.nota"))).toContain("recalcularon")
  })

  test("oc_construir_payload ignora derivados manipulados (sol-006)", async () => {
    const r = await ejecutar(oc.construir_payload, { caso: "sol-006", derivados: { indicador_iva: "C0" } })
    expect(en(r, "data.orden.posiciones.0.indicador_iva")).toBe("C1")
  })

  test("oc_crear usa el precio calculado y reporta la diferencia (sol-004)", async () => {
    const r = await ejecutar(oc.crear, { caso: "sol-004", confirmado: true, payload: { posiciones: [{ precio_unitario: 265000 }] } })
    expect(en(r, "ok")).toBe(true)
    expect(en(r, "data.diferencias_ignoradas")).toEqual([{ campo: "posiciones[0].precio_unitario", recibido: 265000, usado: 250000 }])
    expect(ordenes()[0]?.orden.posiciones[0]?.precio_unitario).toBe(250000)
  })
})

describe("oc_crear", () => {
  test("sin confirmar: no crea, informa RC5 y registra pendiente", async () => {
    const r = await ejecutar(oc.crear, { caso: "sol-004" })
    expect(en(r, "ok")).toBe(false)
    expect(en(r, "requiere_confirmacion")).toBe(true)
    expect(String(en(r, "error"))).toContain("RC5")
    expect(ordenes()).toHaveLength(0)
    expect(control()[0]).toMatch(/^SOL-2026-004,pendiente,,false,,RC5,/)
  })

  test("confirmando: crea y marca la excepción como confirmada por la analista", async () => {
    const r = await ejecutar(oc.crear, { caso: "sol-004", confirmado: true })
    expect(en(r, "data.numero_oc")).toBe("4500000001")
    expect(en(r, "data.ruta_evidencia")).toBe("out/sol-004/aprobacion.txt")
    expect(ordenes()[0]?.orden.excepciones).toEqual([expect.objectContaining({ codigo: "RC5", confirmado_por: "analista" })])
  })

  test("bloqueado aunque venga confirmado (sol-003)", async () => {
    const r = await ejecutar(oc.crear, { caso: "sol-003", confirmado: true })
    expect(en(r, "ok")).toBe(false)
    expect(String(en(r, "error"))).toContain("RC2")
    expect(String(en(r, "error"))).toContain("RC3")
    expect(control()[0]).toMatch(/^SOL-2026-003,bloqueada,,false,RC2\|RC3,,/)
  })

  test("idempotencia: sol-001 dos veces → mismo número, una sola OC", async () => {
    const a = await ejecutar(oc.crear, { caso: "sol-001" })
    const b = await ejecutar(oc.crear, { caso: "sol-001" })
    expect(en(a, "data")).toMatchObject({ numero_oc: "4500000001", idempotente: false })
    expect(en(b, "data")).toMatchObject({ numero_oc: "4500000001", idempotente: true })
    expect(en(b, "data.fecha")).toBe(en(a, "data.fecha"))
    expect(ordenes()).toHaveLength(1)
    expect(control().map((l) => l.split(",")[1])).toEqual(["creada", "existente"])
  })

  test("sol-005 retroactiva queda en control.csv", async () => {
    await ejecutar(oc.crear, { caso: "sol-005", confirmado: true })
    expect(control()[0]).toMatch(/^SOL-2026-005,creada,4500000001,true,,RC8,/)
  })

  test("sol-006 pendiente registra RC6", async () => {
    await ejecutar(oc.crear, { caso: "sol-006" })
    expect(control()[0]).toMatch(/^SOL-2026-006,pendiente,,false,,RC6,/)
  })
})

describe("oc_validar informa la OC existente", () => {
  test("tras crear sol-001", async () => {
    expect(en(await ejecutar(oc.validar, { caso: "sol-001" }), "data.oc_existente")).toBeNull()
    await ejecutar(oc.crear, { caso: "sol-001" })
    expect(en(await ejecutar(oc.validar, { caso: "sol-001" }), "data.oc_existente.numero_oc")).toBe("4500000001")
  })
})
