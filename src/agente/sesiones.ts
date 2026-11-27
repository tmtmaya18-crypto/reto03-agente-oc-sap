// Sesiones en memoria (el PRD no exige persistencia). Cada sesión guarda dos historiales:
// el que ve el modelo (mensajes) y el que ve la analista en el chat (historial).
import { randomUUID } from "node:crypto"
import type { Confirmacion } from "../dominio/controles.ts"
import { usoVacio, type Mensaje, type Uso } from "../llm/adapter.ts"

export type ToolCallVisible = { nombre: string; args: unknown; resumen: string; ok: boolean; detalle: string }

export type EntradaHistorial = {
  rol: "usuario" | "agente"
  texto: string
  ts: string
  toolCalls?: ToolCallVisible[]
  needsConfirmation?: boolean
  error?: boolean
}

export type Pendiente = { caso: string; solicitud_id: string; confirmaciones: Confirmacion[] }

export type Sesion = {
  id: string
  creada: string
  mensajes: Mensaje[]
  historial: EntradaHistorial[]
  /** Confirmaciones que el agente pidió y siguen abiertas, una por caso (CA3). */
  pendientes: Map<string, Pendiente>
  /** Casos que la analista confirmó en ESTE turno: habilitan oc_crear con confirmado=true. */
  autorizados: Set<string>
  /** El mensaje anterior confirmó sin decir cuál caso: la respuesta "sol-005" o "ambas" completa esa confirmación. */
  esperandoEleccion: boolean
  uso: Uso
}

/** Tope de sesiones vivas: el link es público y la memoria del servidor es limitada. */
const MAX_SESIONES = 500

export class AlmacenSesiones {
  private readonly sesiones = new Map<string, Sesion>()

  obtener(id: string): Sesion | undefined {
    return this.sesiones.get(id)
  }

  obtenerOCrear(id?: string): Sesion {
    const existente = id ? this.sesiones.get(id) : undefined
    if (existente) return existente
    if (this.sesiones.size >= MAX_SESIONES) {
      const masVieja = this.sesiones.keys().next().value
      if (masVieja !== undefined) this.sesiones.delete(masVieja)
    }
    const s: Sesion = {
      id: randomUUID(),
      creada: new Date().toISOString(),
      mensajes: [],
      historial: [],
      pendientes: new Map(),
      autorizados: new Set(),
      esperandoEleccion: false,
      uso: usoVacio(),
    }
    this.sesiones.set(s.id, s)
    return s
  }

  vaciar(): void {
    this.sesiones.clear()
  }
}
