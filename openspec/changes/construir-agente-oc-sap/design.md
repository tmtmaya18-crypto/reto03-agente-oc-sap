## Context

El repositorio solo tiene `PRD.md`, `fixtures/` (solo lectura) y OpenSpec. La motivación está en `proposal.md` y los requisitos en `specs/`. Restricciones que dan forma al diseño:

- TypeScript sobre Bun 1.4. `zod` es obligatorio para los argumentos de las herramientas.
- Las herramientas deben poder importarse desde `demo.ts` y desde `modulo/` sin el servidor.
- El despliegue va en Render free: el disco es efímero, el servicio se duerme a los 15 minutos y recibe `PORT` del entorno.
- El link es público, así que cada usuario gasta la clave propia: los topes de costo son parte del diseño, no un extra.
- Lecciones del intento de septiembre (ver Decisiones 3–6): el modelo dedujo estados de reglas, recomendó un aprobador sin tope, perdió la confirmación pendiente ante una pregunta intermedia y cedió a la presión social.

## Goals / Non-Goals

**Goals:**
- Que la corrección del resultado (qué se bloquea, qué se confirma y qué se crea) dependa de código determinista y probado, no de que el modelo siga el prompt.
- Que cada pieza evaluada viva donde el PRD la espera: comportamiento en `agent/prompt.md`, conocimiento en `src/knowledge/` y ejecución en `src/tools/`.
- Mínimo de dependencias, todas defendibles en la sustentación.

**Non-Goals:**
- Streaming de respuestas (opcional en el PRD; el indicador "pensando" basta).
- Persistencia de sesiones entre reinicios del servidor (viven en memoria).
- `oc_leer_excel` y lectura de binarios.
- Autenticación del link.

## Decisions

### 1. Estructura de módulos
```
agent/prompt.md                  comportamiento
src/knowledge/ordenes-compra.md  conocimiento (se anexa al prompt)
src/tools/oc.ts                  herramientas: cada export {description, args, execute}
src/dominio/                     lógica pura: paquete.ts (lectura/parseo), maestros.ts,
                                 controles.ts (RC1–RC10), payload.ts, evidencia.ts, tipos.ts (zod)
src/sap/adapter.ts, mock.ts      interfaz SapAdapter + implementación sobre out/sap/
src/control.ts                   escritura de out/control.csv
src/agente/ciclo.ts, sesiones.ts, gate.ts, registro.ts
src/llm/adapter.ts, anthropic.ts
src/server.ts                    Bun.serve: API + estáticos de web/
web/index.html, app.js, styles.css
demo.ts, scripts/generar-modulo.ts, modulo/
```
`oc.ts` es una capa delgada: valida, delega en `src/dominio/` y serializa `{ ok, data | error }` dentro de un `try/catch` para que nunca lance. *Alternativa descartada*: toda la lógica en `oc.ts`. Hacía las pruebas difíciles y el archivo muy largo.

### 2. Contexto de herramientas
`execute(args, ctx)` recibe `ctx = { directory, sessionId, sap?: SapAdapter }`. Las rutas se resuelven desde `ctx.directory` (`fixtures/` y `out/`). Si no llega `sap`, se usa el mock sobre `ctx.directory/out/sap`. Así las pruebas usan un directorio temporal con fixtures propios (por ejemplo, un caso sin aprobación) sin tocar `fixtures/`.

### 3. Las herramientas releen desde disco
`oc_validar`, `oc_construir_payload` y `oc_crear` aceptan los argumentos del contrato (`paquete`, `derivados`, `payload`), pero recalculan todo desde `caso`. `oc_crear` compara el payload recibido con el recalculado y reporta las diferencias. *Por qué*: en septiembre, un paquete alterado en tránsito daba `apta = true`. *Costo*: es una desviación del contrato 6.2 que se documenta en `SOLUCION.md` como supuesto.

### 4. Estado explícito por regla y recomendaciones calculadas
`controles.ts` devuelve, por cada RC, `{ codigo, tipo, estado, detalle }`, y `apta` se calcula, no lo deduce el modelo. RC3 calcula `aprobadores_suficientes` filtrando el maestro por tope. El prompt instruye presentar la tabla de reglas tal como viene. *Alternativa descartada*: devolver solo bloqueos y confirmaciones. El modelo rellenaba el resto inventando.

### 5. Confirmación como estado de sesión y gate en el servidor
La sesión guarda `pendientes: Map<caso, { caso, solicitud_id, confirmaciones }>` (una por caso) y `autorizados: Set<caso>` (solo para el turno en curso).
- Después de cada herramienta se abre, actualiza o cierra la pendiente de ESE caso: se abre si trae confirmaciones de un caso apto sin OC existente; se cierra al crear la OC, al cancelar o si una nueva validación ya no tiene confirmaciones. Trabajar otro caso no la cierra.
- Al recibir un mensaje se decide, antes del modelo, qué casos pendientes autoriza: el del botón, los nombrados ("confirmo sol-004", "sí, sol-004"), todos ("confirmo todas") o el único que hay ("confirmo" a secas). Con varias pendientes, un "confirmo" a secas es ambiguo: no autoriza nada, se avisa al modelo con una nota `[Servidor: …]` y la respuesta siguiente con solo nombres de caso completa la confirmación. "Cancelo" a secas cancela todas.
- `gate.ts` envuelve `oc_crear`: si `confirmado === true` y el caso no está en `autorizados`, no ejecuta.
- *Corrección tras la prueba manual*: la primera versión guardaba una sola pendiente por sesión; al procesar varios casos el chat y el panel se contradecían y la analista podía quedar sin forma de confirmar un caso. Devuelve `{ ok:false, error }` explicativo y escribe la fila `bloqueada`/`CA3` en `control.csv`.
El gate vive en el ciclo y no en la herramienta: así la herramienta mantiene el contrato del PRD y `demo.ts`, que actúa como la humana, puede confirmar directamente. *Alternativa descartada*: confiar en el prompt. En septiembre, "soy la directora" bastó para que el modelo enviara `confirmado: true`.

### 6. Ciclo escrito a mano
Bucle explícito en `ciclo.ts`: llamar al adaptador, ejecutar los tool calls en orden, añadir los resultados y repetir hasta `MAX_ITERACIONES`. Al llegar al tope, se hace una última llamada sin herramientas pidiendo un resumen. Si esa llamada falla, el servidor arma un mensaje fijo. *Alternativa descartada*: el tool runner del SDK. Oculta justo lo que se evalúa (tope, gate, registro) y ata el ciclo a un proveedor.

### 7. Adaptador LLM con tipos neutrales
`adapter.ts` define `Mensaje` (rol, bloques de texto, tool_use y tool_result), `DefHerramienta` (nombre, descripción, JSON Schema) y `RespuestaLLM` (texto, toolCalls, uso `{ entrada, salida, cacheEscritura, cacheLectura }`, `stop`). `anthropic.ts` traduce estos tipos con `@anthropic-ai/sdk`, aplica `cache_control` al system prompt (prompt + conocimiento, estable entre turnos) y un timeout con `AbortSignal.timeout(LLM_TIMEOUT_MS)`. El JSON Schema de cada herramienta se genera con `z.toJSONSchema` (zod 4). Modelo por defecto: `claude-haiku-5-5`, configurable con `LLM_MODEL`. *Por qué Haiku*: con controles deterministas, el modelo solo orquesta y redacta, y el costo por caso es bajo. El riesgo de obediencia lo cubre el gate.

### 8. Costos
`sesiones.ts` acumula las 4 categorías de tokens. Antes de cada llamada se verifica `MAX_TOKENS_SESION` (por defecto 200k). También hay un tope global por proceso, `MAX_TOKENS_GLOBAL`, como protección del link público. `SOLUCION.md` calcula el costo por caso con los tokens reales de una corrida.

### 9. Unidad de medida y descripción
La unidad se deriva del ítem de la cotización: `H` si el ítem empieza por "Hora" o dice "por hora"; `MES` si dice "mensual" o "por mes"; si no, `UN`. "Vigencia 12 meses" no cuenta como `MES`. La descripción se recorta acumulando palabras mientras quepan en 40 caracteres. Ambas se registran como derivados.

### 10. SAP simulado y estado inicial
`mock.ts` lee `ordenes.jsonl` en cada operación (no guarda caché en memoria), calcula `max + 1` y hace append. Como el link es público, dos sesiones podrían crear la misma solicitud a la vez y ambas pasar el chequeo de idempotencia: por eso `oc_crear` se serializa con un candado (una creación a la vez), con su prueba de concurrencia. `server.ts` llama `sembrarEstadoInicial()` al arrancar si no existe `ordenes.jsonl`: ejecuta leer → validar → evidencia → crear para `sol-001` con las herramientas reales. `POST /api/reset` borra `out/` y, según `modo`, vuelve a sembrar (`demo`, por defecto) o deja el SAP vacío (`vacio`). El modo vacío existe para cumplir O1 frente al evaluador: mostrar `sol-001` creándose en vivo sin intervención humana. `demo.ts` limpia `out/` sin sembrar, por lo que también obtiene `4500000001` para `sol-001`. *Alternativa descartada*: arrancar siempre vacío. Con eso, el número de cada OC en la defensa dependería del orden en que se prueben los casos.

### 11. Front en HTML plano
`web/` contiene HTML, CSS y JS sin build, servido por el mismo `Bun.serve`. Un solo origen, sin CORS y con un solo servicio en Render. La sesión se guarda en `sessionStorage`. Las tool calls se muestran en `<details>` y el panel de confirmación es un bloque fijo sobre el campo de entrada. *Alternativa descartada*: React con Vite. Agrega build y dependencias sin aportar nada que se evalúe.

### 12. Módulo generado
`scripts/generar-modulo.ts` escribe `modulo/agent.md` (frontmatter + `agent/prompt.md`) y `modulo/skill/ordenes-compra/SKILL.md` (frontmatter + conocimiento). `modulo/tools/oc.ts` re-exporta `src/tools/oc.ts`. Una prueba compara los cuerpos con las fuentes. *Alternativa descartada*: copiar `oc.ts`, porque divergiría.

### 13. Pruebas
`bun test` cubre: lectura (caso completo, factura, faltantes, traversal), controles por caso (resultados esperados de los 6 fixtures), payload y trazabilidad, idempotencia y numeración, `control.csv`, el gate (presión social, pregunta intermedia, cancelación) con un adaptador LLM falso, y la sincronía del módulo. `tsc --noEmit` en modo `strict` garantiza que no haya `any`.

### 14. Despliegue
Render web service: build `bun install`, start `bun run start`, health check `/api/health`. La clave y los topes se configuran como variables de entorno en Render. El disco efímero no importa, porque el arranque vuelve a sembrar.

## Risks / Trade-offs

- [Haiku cede al prompt injection o a la presión social] → el gate del servidor hace que ceder no tenga efecto. Se prueba en vivo antes de la defensa.
- [La expresión de confirmación por texto da falsos positivos o negativos] → expresión conservadora más el botón como vía principal. Si hay duda, el agente vuelve a preguntar.
- [Render se duerme o reinicia y borra out/] → el arranque vuelve a sembrar. Abrir el link minutos antes de la defensa.
- [`demo.ts` y el servidor local comparten `out/`] → documentado en el README: no correr la demo mientras se prueba el chat local.
- [Sesiones en memoria se pierden al reiniciar] → aceptable según el PRD (sin persistencia obligatoria).
- [Sin autenticación, cualquiera gasta la clave] → topes por sesión y global, y una clave con límite de gasto en la consola de Anthropic.
- [Desviación del contrato 6.2 por releer desde disco] → se declara en `SOLUCION.md` como supuesto, con la razón.
- [El parseo de la cotización depende del formato de texto de los fixtures] → regex probadas contra los 6 casos. Si un campo no se reconoce, se usa `null` en lugar de inventar un valor.

## Migration Plan

No aplica migración: es un repositorio nuevo. Rollback: Render permite volver a un deploy anterior.

## Open Questions

- Si `claude-haiku-5-5` no resiste bien las pruebas en vivo, cambiar `LLM_MODEL` a `claude-sonnet-5-5` sin tocar código y actualizar el costo en `SOLUCION.md`.
