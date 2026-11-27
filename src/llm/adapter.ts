// Interfaz propia del proveedor de lenguaje (PRD 6.1): enviar(mensajes, herramientas) → respuesta.
// Tipos neutrales: el ciclo del agente no conoce el formato de ningún proveedor.

export type Bloque =
  | { tipo: "texto"; texto: string }
  | { tipo: "herramienta"; id: string; nombre: string; args: unknown }
  | { tipo: "resultado"; id: string; contenido: string; error: boolean }
  /** Bloque propio de un proveedor (p. ej. el razonamiento del modelo): se reenvía intacto, nunca se interpreta. */
  | { tipo: "opaco"; proveedor: string; dato: unknown }

export type Mensaje = { rol: "usuario" | "asistente"; bloques: Bloque[] }

export type DefHerramienta = { nombre: string; descripcion: string; esquema: Record<string, unknown> }

/** Todas las categorías de tokens que cobra el proveedor, incluidas las de caché. */
export type Uso = { entrada: number; salida: number; cacheEscritura: number; cacheLectura: number }

export type FinRespuesta = "fin" | "herramientas" | "limite" | "rechazo" | "otro"

export type RespuestaLLM = { bloques: Bloque[]; fin: FinRespuesta; uso: Uso }

export type OpcionesEnvio = {
  sistema: string
  /** true al cerrar por tope de iteraciones: el modelo ve las herramientas pero no puede llamarlas. */
  sinHerramientas?: boolean
}

export interface ProveedorLLM {
  readonly nombre: string
  readonly modelo: string
  enviar(mensajes: Mensaje[], herramientas: DefHerramienta[], opciones: OpcionesEnvio): Promise<RespuestaLLM>
}

/** Error del proveedor con un mensaje ya apto para mostrar en el chat (nunca incluye la clave). */
export class ErrorLLM extends Error {
  constructor(
    mensaje: string,
    readonly reintentable: boolean,
  ) {
    super(mensaje)
    this.name = "ErrorLLM"
  }
}

export const usoVacio = (): Uso => ({ entrada: 0, salida: 0, cacheEscritura: 0, cacheLectura: 0 })
export const totalTokens = (u: Uso) => u.entrada + u.salida + u.cacheEscritura + u.cacheLectura
export function sumarUso(a: Uso, b: Uso): Uso {
  return {
    entrada: a.entrada + b.entrada,
    salida: a.salida + b.salida,
    cacheEscritura: a.cacheEscritura + b.cacheEscritura,
    cacheLectura: a.cacheLectura + b.cacheLectura,
  }
}
