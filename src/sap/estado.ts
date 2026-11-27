// Estado inicial del SAP simulado y reinicio.
// modo "demo": sol-001 ya creada (4500000001), así los números de la defensa son predecibles.
// modo "vacio": sin órdenes, para mostrar sol-001 creándose en vivo (objetivo O1).
import { existsSync, rmSync } from "node:fs"
import { join } from "node:path"
import * as oc from "../tools/oc.ts"
import { rutaOrdenes, SapMock } from "./mock.ts"

export type ModoReinicio = "demo" | "vacio"

/** Crea sol-001 con las mismas herramientas que usa el agente (no hay atajos que escriban la OC a mano). */
export async function sembrarEstadoDemo(directory: string): Promise<void> {
  const ctx = { directory, sessionId: "siembra" }
  const r = JSON.parse(await oc.crear.execute({ caso: "sol-001" }, ctx)) as { ok: boolean; error?: string }
  if (!r.ok) throw new Error(`No se pudo sembrar sol-001: ${r.error}`)
}

/** Al arrancar: siembra solo si el SAP nunca se ha usado (Render borra el disco al reiniciar). */
export async function prepararArranque(directory: string): Promise<void> {
  if (!existsSync(rutaOrdenes(directory))) await sembrarEstadoDemo(directory)
}

export async function reiniciar(directory: string, modo: ModoReinicio): Promise<number> {
  rmSync(join(directory, "out"), { recursive: true, force: true })
  if (modo === "demo") await sembrarEstadoDemo(directory)
  return new SapMock(directory).listarOrdenes().length
}
