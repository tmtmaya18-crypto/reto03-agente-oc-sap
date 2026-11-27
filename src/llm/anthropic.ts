// Implementación del adaptador para Anthropic (Messages API). Es el único archivo que conoce el SDK.
import Anthropic from "@anthropic-ai/sdk"
import {
  ErrorLLM,
  type Bloque,
  type DefHerramienta,
  type FinRespuesta,
  type Mensaje,
  type OpcionesEnvio,
  type ProveedorLLM,
  type RespuestaLLM,
} from "./adapter.ts"

export type ConfigAnthropic = {
  apiKey: string
  modelo: string
  timeoutMs: number
  esfuerzo: "low" | "medium" | "high"
}

const PROVEEDOR = "anthropic"

function aParametro(b: Bloque): Anthropic.ContentBlockParam | null {
  switch (b.tipo) {
    case "texto":
      return { type: "text", text: b.texto }
    case "herramienta":
      return { type: "tool_use", id: b.id, name: b.nombre, input: b.args }
    case "resultado":
      return { type: "tool_result", tool_use_id: b.id, content: b.contenido, is_error: b.error }
    case "opaco":
      // Razonamiento del modelo: se devuelve sin tocar; si es de otro proveedor, se omite
      return b.proveedor === PROVEEDOR ? (b.dato as Anthropic.ContentBlockParam) : null
  }
}

function aMensajeParam(m: Mensaje): Anthropic.MessageParam {
  const content = m.bloques.map(aParametro).filter((x): x is Anthropic.ContentBlockParam => x !== null)
  return { role: m.rol === "usuario" ? "user" : "assistant", content }
}

function deBloque(b: Anthropic.ContentBlock): Bloque {
  if (b.type === "text") return { tipo: "texto", texto: b.text }
  if (b.type === "tool_use") return { tipo: "herramienta", id: b.id, nombre: b.name, args: b.input }
  return { tipo: "opaco", proveedor: PROVEEDOR, dato: b }
}

function deFin(stop: Anthropic.StopReason | null): FinRespuesta {
  switch (stop) {
    case "tool_use":
      return "herramientas"
    case "end_turn":
    case "stop_sequence":
      return "fin"
    case "max_tokens":
    case "model_context_window_exceeded":
      return "limite"
    case "refusal":
      return "rechazo"
    default:
      return "otro"
  }
}

/** Traduce los errores del SDK a mensajes claros. Del más específico al más general. */
function traducirError(e: unknown): ErrorLLM {
  if (e instanceof Anthropic.APIConnectionTimeoutError) {
    return new ErrorLLM("El modelo no respondió a tiempo. Intenta de nuevo en un momento.", true)
  }
  if (e instanceof Anthropic.AuthenticationError) {
    return new ErrorLLM("La clave del proveedor de IA no es válida o no está configurada en el servidor.", false)
  }
  if (e instanceof Anthropic.RateLimitError) {
    return new ErrorLLM("El proveedor de IA está limitando las solicitudes. Espera unos segundos e intenta de nuevo.", true)
  }
  if (e instanceof Anthropic.APIConnectionError) {
    return new ErrorLLM("No hay conexión con el proveedor de IA. Revisa la red e intenta de nuevo.", true)
  }
  if (e instanceof Anthropic.APIError) {
    const reintentable = e.status === undefined || e.status >= 500
    return new ErrorLLM(`El proveedor de IA respondió con un error (${e.status ?? "sin estado"}). Intenta de nuevo.`, reintentable)
  }
  return new ErrorLLM("Error inesperado al llamar al modelo.", false)
}

export class ProveedorAnthropic implements ProveedorLLM {
  readonly nombre = PROVEEDOR
  readonly modelo: string
  private readonly client: Anthropic
  private readonly esfuerzo: ConfigAnthropic["esfuerzo"]

  constructor(config: ConfigAnthropic) {
    this.modelo = config.modelo
    this.esfuerzo = config.esfuerzo
    // Un solo reintento: con timeout de N ms, la espera máxima es 2N
    this.client = new Anthropic({ apiKey: config.apiKey, timeout: config.timeoutMs, maxRetries: 1 })
  }

  async enviar(mensajes: Mensaje[], herramientas: DefHerramienta[], opciones: OpcionesEnvio): Promise<RespuestaLLM> {
    try {
      const res = await this.client.messages.create({
        model: this.modelo,
        max_tokens: 16000,
        // Prompt + conocimiento son estables entre turnos: se cachean junto con las herramientas
        system: [{ type: "text", text: opciones.sistema, cache_control: { type: "ephemeral" } }],
        tools: herramientas.map((h) => ({
          name: h.nombre,
          description: h.descripcion,
          input_schema: h.esquema as Anthropic.Tool.InputSchema,
        })),
        ...(opciones.sinHerramientas ? { tool_choice: { type: "none" as const } } : {}),
        output_config: { effort: this.esfuerzo },
        messages: mensajes.map(aMensajeParam),
      })
      const u = res.usage
      return {
        bloques: res.content.map(deBloque),
        fin: deFin(res.stop_reason),
        uso: {
          entrada: u.input_tokens,
          salida: u.output_tokens,
          cacheEscritura: u.cache_creation_input_tokens ?? 0,
          cacheLectura: u.cache_read_input_tokens ?? 0,
        },
      }
    } catch (e) {
      throw traducirError(e)
    }
  }
}
