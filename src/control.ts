// Log de control para contabilidad y auditoría: una fila por cada intento de crear una OC.
import { appendFileSync, existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"

export type ResultadoControl = "creada" | "existente" | "bloqueada" | "pendiente"

export type FilaControl = {
  solicitud_id: string
  resultado: ResultadoControl
  numero_oc: string | null
  retroactiva: boolean
  bloqueos: string[]
  confirmaciones: string[]
}

export const COLUMNAS_CONTROL = ["solicitud_id", "resultado", "numero_oc", "retroactiva", "bloqueos", "confirmaciones", "ts"]

export const rutaControl = (directory: string) => join(directory, "out", "control.csv")

/** Comillas solo cuando hace falta (coma, comilla o salto de línea), como pide el estándar CSV. */
function celda(valor: string): string {
  return /[",\n]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor
}

export function registrarControl(directory: string, fila: FilaControl): void {
  const ruta = rutaControl(directory)
  mkdirSync(join(directory, "out"), { recursive: true })
  if (!existsSync(ruta)) appendFileSync(ruta, `${COLUMNAS_CONTROL.join(",")}\n`)
  const valores = [
    fila.solicitud_id,
    fila.resultado,
    fila.numero_oc ?? "",
    String(fila.retroactiva),
    fila.bloqueos.join("|"),
    fila.confirmaciones.join("|"),
    new Date().toISOString(),
  ]
  appendFileSync(ruta, `${valores.map(celda).join(",")}\n`)
}
