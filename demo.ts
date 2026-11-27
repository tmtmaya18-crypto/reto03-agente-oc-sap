// Verificación sin modelo (PRD 6.6): procesa los 6 casos llamando directamente a las herramientas.
// No necesita ninguna clave. En los casos con confirmaciones, la demo actúa como la analista:
// primero intenta crear sin confirmar (queda pendiente) y luego confirma explícitamente.
//
//   bun install && bun run demo.ts
//
// Ojo: limpia out/. No la corras mientras pruebas el chat local, porque comparten la carpeta.
import { existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { rutaControl } from "./src/control.ts"
import * as oc from "./src/tools/oc.ts"
import type { ContextoHerramienta } from "./src/tools/tipos.ts"

const ctx: ContextoHerramienta = { directory: import.meta.dir, sessionId: "demo" }
const CASOS = ["sol-001", "sol-002", "sol-003", "sol-004", "sol-005", "sol-006"]

type Codigo = { codigo: string; detalle: string; accion_sugerida?: string }
type Validacion = { apta: boolean; bloqueos: Codigo[]; confirmaciones: Codigo[]; retroactiva: boolean; solicitud_id: string }
type RespuestaCrear = { ok: boolean; error?: string; data?: { numero_oc: string; idempotente: boolean; ruta_evidencia?: string } }

const linea = (t = "") => console.log(t)
const lista = (items: Codigo[]) => (items.length ? items.map((x) => x.codigo).join(", ") : "ninguno")

async function validar(caso: string): Promise<Validacion> {
  const r = JSON.parse(await oc.validar.execute({ caso }, ctx)) as { ok: boolean; error?: string; data?: Validacion }
  if (!r.ok || !r.data) throw new Error(r.error ?? "validación sin datos")
  return r.data
}

async function crear(caso: string, confirmado?: boolean): Promise<RespuestaCrear> {
  const args = confirmado === undefined ? { caso } : { caso, confirmado }
  return JSON.parse(await oc.crear.execute(args, ctx)) as RespuestaCrear
}

function mostrarCreacion(etiqueta: string, r: RespuestaCrear) {
  if (r.ok && r.data) {
    const idem = r.data.idempotente ? "  (idempotente: ya existía, no se creó otra)" : ""
    linea(`  ${etiqueta}: OC ${r.data.numero_oc}${idem}`)
    if (r.data.ruta_evidencia) linea(`    evidencia: ${r.data.ruta_evidencia} y .pdf`)
  } else {
    // Solo la primera frase: el detalle de cada regla ya se imprimió arriba
    const motivo = r.error?.match(/^[^.]*\./)?.[0] ?? r.error
    linea(`  ${etiqueta}: no se creó → ${motivo}`)
  }
}

async function procesar(caso: string, repeticion = false) {
  linea(`\n━━ ${caso}${repeticion ? " (segunda vez: idempotencia)" : ""} ${"━".repeat(40)}`)
  const v = await validar(caso)
  linea(`  ${v.solicitud_id} · apta: ${v.apta} · retroactiva: ${v.retroactiva}`)
  linea(`  bloqueos: ${lista(v.bloqueos)}`)
  for (const b of v.bloqueos) linea(`    · ${b.codigo}: ${b.detalle}\n      acción: ${b.accion_sugerida}`)
  linea(`  confirmaciones: ${lista(v.confirmaciones)}`)
  for (const c of v.confirmaciones) linea(`    · ${c.codigo}: ${c.detalle}`)

  if (!v.apta) {
    mostrarCreacion("crear", await crear(caso))
    return
  }
  if (v.confirmaciones.length > 0 && !repeticion) {
    mostrarCreacion("crear sin confirmar", await crear(caso))
    linea(`  la analista confirma: "Confirmo ${lista(v.confirmaciones)}"`)
    mostrarCreacion("crear con confirmado=true", await crear(caso, true))
    return
  }
  mostrarCreacion("crear", await crear(caso))
}

async function main() {
  rmSync(join(ctx.directory, "out"), { recursive: true, force: true })
  linea("Demo sin modelo · agente de órdenes de compra SAP (reto 03)")
  linea("out/ limpio; el SAP simulado arranca vacío.")

  const orden = [...CASOS.slice(0, 1), "sol-001*", ...CASOS.slice(1)]
  for (const entrada of orden) {
    const caso = entrada.replace("*", "")
    try {
      await procesar(caso, entrada.endsWith("*"))
    } catch (e) {
      // Un caso malo no impide el siguiente
      linea(`  ERROR en ${caso}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  linea(`\n━━ out/control.csv (sin la columna ts) ${"━".repeat(26)}`)
  const ruta = rutaControl(ctx.directory)
  if (existsSync(ruta)) {
    for (const fila of readFileSync(ruta, "utf8").trim().split("\n")) {
      linea(`  ${fila.split(",").slice(0, 6).join(",")}`)
    }
  }
  linea("\nArchivos generados: out/sap/ordenes.jsonl, out/control.csv, out/<caso>/{aprobacion.txt,aprobacion.pdf,trazabilidad.json}")
}

await main()
