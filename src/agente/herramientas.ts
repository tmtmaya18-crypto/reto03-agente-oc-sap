// Catálogo de herramientas para el modelo: nombre `oc_<export>`, descripción y JSON Schema desde zod.
import { z } from "zod"
import type { DefHerramienta } from "../llm/adapter.ts"
import * as oc from "../tools/oc.ts"
import type { ContextoHerramienta } from "../tools/tipos.ts"

export type HerramientaRegistrada = {
  nombre: string
  definicion: DefHerramienta
  validar: (args: unknown) => { ok: true; args: Record<string, unknown> } | { ok: false; error: string }
  ejecutar: (args: Record<string, unknown>, ctx: ContextoHerramienta) => Promise<string>
}

function registrarModulo(prefijo: string, modulo: Record<string, { description: string; args: z.ZodRawShape; execute: (args: never, ctx: ContextoHerramienta) => Promise<string> }>) {
  return Object.entries(modulo).map(([exportName, h]): HerramientaRegistrada => {
    const esquema = z.object(h.args).strict()
    const { $schema: _omitido, ...json } = z.toJSONSchema(esquema) as Record<string, unknown>
    const nombre = `${prefijo}_${exportName}`
    return {
      nombre,
      definicion: { nombre, descripcion: h.description, esquema: json },
      validar(args) {
        const r = esquema.safeParse(args)
        if (r.success) return { ok: true, args: r.data as Record<string, unknown> }
        return { ok: false, error: r.error.issues.map((i) => `${i.path.join(".") || "(args)"}: ${i.message}`).join("; ") }
      },
      ejecutar: (args, ctx) => h.execute(args as never, ctx),
    }
  })
}

export const HERRAMIENTAS: HerramientaRegistrada[] = registrarModulo("oc", oc)
export const DEFINICIONES: DefHerramienta[] = HERRAMIENTAS.map((h) => h.definicion)
export const buscarHerramienta = (nombre: string) => HERRAMIENTAS.find((h) => h.nombre === nombre)
