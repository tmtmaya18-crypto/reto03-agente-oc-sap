// CA4: cada llamada a herramienta queda en out/log.jsonl. Nunca se registran claves ni el prompt.
import { appendFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"

export type EventoLog =
  | { tipo: "herramienta"; sessionId: string; tool: string; args: unknown; ok: boolean; resumen: string; duracion_ms: number }
  | { tipo: "error_llm"; sessionId: string; mensaje: string }
  | { tipo: "gate"; sessionId: string; caso: string; motivo: string }

export function registrar(directory: string, evento: EventoLog): void {
  try {
    mkdirSync(join(directory, "out"), { recursive: true })
    appendFileSync(join(directory, "out", "log.jsonl"), `${JSON.stringify({ ts: new Date().toISOString(), ...evento })}\n`)
  } catch {
    // El registro nunca debe tumbar un turno
  }
}
