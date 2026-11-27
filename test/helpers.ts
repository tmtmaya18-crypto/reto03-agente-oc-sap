// Proyecto temporal con una copia de fixtures/: las pruebas pueden romper archivos
// (borrar una aprobación, dañar un JSON) sin tocar nunca los fixtures originales.
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

export const RAIZ = resolve(import.meta.dir, "..")

export function proyectoTemporal(): { dir: string; limpiar: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "oc-sap-"))
  cpSync(join(RAIZ, "fixtures"), join(dir, "fixtures"), { recursive: true })
  return { dir, limpiar: () => rmSync(dir, { recursive: true, force: true }) }
}

export function casoDir(dir: string, caso: string): string {
  return join(dir, "fixtures", "reto-03", "solicitudes", caso)
}
