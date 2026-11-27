// Rutas y lectura segura de archivos. Todo se resuelve desde `directory` (raíz del proyecto),
// nunca con rutas absolutas, y un nombre de caso no puede salir de la carpeta de solicitudes.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { z } from "zod"
import { describirErrorZod, fallo, ok, type Resultado } from "./tipos.ts"

export const rutas = {
  solicitudes: (dir: string) => join(dir, "fixtures", "reto-03", "solicitudes"),
  maestros: (dir: string) => join(dir, "fixtures", "reto-03", "maestros"),
  caso: (dir: string, caso: string) => join(dir, "fixtures", "reto-03", "solicitudes", caso),
  out: (dir: string) => join(dir, "out"),
  outCaso: (dir: string, caso: string) => join(dir, "out", caso),
}

/** Solo letras, números, guion y guion bajo: así "../maestros" o "a/b" nunca llegan al disco. */
export function validarNombreCaso(caso: string): Resultado<string> {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(caso)) {
    return fallo(`El nombre de caso "${caso}" no es válido: usa el nombre de la carpeta, por ejemplo "sol-001".`)
  }
  return ok(caso)
}

/** Lee y valida un JSON. Distingue "no existe", "JSON malformado" y "no cumple el esquema". */
export function leerJson<T>(ruta: string, esquema: z.ZodType<T>, nombre: string): Resultado<T> {
  if (!existsSync(ruta)) return fallo(`Falta el archivo ${nombre}.`)
  let crudo: unknown
  try {
    crudo = JSON.parse(readFileSync(ruta, "utf8"))
  } catch {
    return fallo(`El archivo ${nombre} no es un JSON válido.`)
  }
  const r = esquema.safeParse(crudo)
  return r.success ? ok(r.data) : fallo(`El archivo ${nombre} tiene datos inválidos: ${describirErrorZod(r.error)}.`)
}

export function leerTexto(ruta: string): string | null {
  return existsSync(ruta) ? readFileSync(ruta, "utf8") : null
}
