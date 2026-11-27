// Contrato de herramienta (PRD 6.2): description + args zod + execute que devuelve string y nunca lanza.
import { z } from "zod"
import type { SapAdapter } from "../sap/adapter.ts"

export type ContextoHerramienta = {
  /** Raíz del proyecto; todas las rutas se resuelven desde aquí. */
  directory: string
  sessionId: string
  /** Opcional: por defecto se usa el SAP simulado sobre `directory/out/sap`. */
  sap?: SapAdapter
}

export type Herramienta<S extends z.ZodRawShape> = {
  description: string
  args: S
  execute(args: z.infer<z.ZodObject<S>>, ctx: ContextoHerramienta): Promise<string>
}

/** Ayuda a TypeScript a inferir el tipo de `args` dentro de `execute`. */
export const definir = <S extends z.ZodRawShape>(h: Herramienta<S>): Herramienta<S> => h

/** Envuelve la lógica: cualquier excepción inesperada se vuelve `{ ok: false, error }`. */
export async function responder(fn: () => Promise<object> | object): Promise<string> {
  try {
    return JSON.stringify(await fn())
  } catch (e) {
    const detalle = e instanceof Error ? e.message : String(e)
    return JSON.stringify({ ok: false, error: `Error interno de la herramienta: ${detalle}` })
  }
}

/** Aplana un objeto a rutas "a.b[0].c" → valor hoja, para comparar payloads campo por campo. */
export function aplanar(valor: unknown, prefijo = ""): Record<string, unknown> {
  if (Array.isArray(valor)) {
    return Object.assign({}, ...valor.map((v, i) => aplanar(v, `${prefijo}[${i}]`)))
  }
  if (valor !== null && typeof valor === "object") {
    return Object.assign(
      {},
      ...Object.entries(valor).map(([k, v]) => aplanar(v, prefijo ? `${prefijo}.${k}` : k)),
    )
  }
  return prefijo ? { [prefijo]: valor } : {}
}
