## Why

La analista administrativa digita a mano en SAP cada orden de compra (proveedor, centro de costo, subárea, valor, IVA, aprobador, condiciones de pago). Valida de memoria que quien aprobó tenga autoridad para ese monto, y nadie mide cuántas OC se crean después de que llega la factura. El reto 03 de Periferia (ver `PRD.md`) pide un agente conversacional completo que lea el paquete, lo valide contra los maestros, construya la OC y la cree en un SAP simulado. Las excepciones se convierten en bloqueos o en confirmaciones humanas, nunca en errores silenciosos. Se construye desde cero hoy (2026-11-26) en un repositorio vacío.

## What Changes

- Herramientas tipadas con `zod` en `src/tools/oc.ts` (`oc_leer_paquete`, `oc_validar`, `oc_construir_payload`, `oc_generar_evidencia`, `oc_crear`). Son la única fuente de valores que el agente puede afirmar. Releen el caso desde `fixtures/` en lugar de confiar en los valores que envía el modelo.
- Motor de controles RC1–RC10 que devuelve el estado explícito de cada regla (`pasa`, `bloquea`, `confirma` o `no_aplica`). También devuelve una acción sugerida por cada bloqueo, qué aprobadores alcanzan el tope (RC3) y si la OC ya existe.
- Payload `OrdenCompra` validado con `zod`, con trazabilidad por campo en `out/<caso>/trazabilidad.json`.
- Evidencia de aprobación en `aprobacion.txt` con `sha256` (P0) y en `aprobacion.pdf` (P1).
- SAP simulado sobre `out/sap/`: números secuenciales desde `4500000001`, idempotencia por `solicitud_id` y log de control `out/control.csv`. Arranca con `sol-001` ya creada y tiene una operación de reinicio.
- Ciclo del agente escrito a mano: tope de iteraciones, tope de tokens por sesión (contando también los tokens de caché), timeout del proveedor y log `out/log.jsonl`. Incluye un gate de confirmación humana en el servidor: si el modelo intenta `confirmado: true` sin que la usuaria haya confirmado, se bloquea y se registra.
- Adaptador LLM propio (`enviar(mensajes, herramientas)`) con implementación Anthropic, modelo `claude-haiku-5-5`.
- System prompt en `agent/prompt.md` y conocimiento del proceso en `src/knowledge/ordenes-compra.md`, que se anexa al prompt.
- API HTTP (`/api/chat`, `/api/sessions/:id`, `/api/health`, `/api/reset`) y front de chat en HTML plano servido por el backend. Muestra las tool calls y resalta las confirmaciones con texto y botón.
- `demo.ts`: procesa los 6 casos sin modelo, con idempotencia de `sol-001` y confirmación explícita de `sol-004`.
- Bonus: carpeta `modulo/` (agent.md, tools/oc.ts, skill/ordenes-compra/SKILL.md) generada desde las mismas fuentes que usa la aplicación.
- Entrega: `README.md`, `SOLUCION.md` con sus 12 secciones, `.env.example` y despliegue público en Render.

## Capabilities

### New Capabilities
- `lectura-paquete`: lectura y normalización del paquete de un caso (correo, solicitud, cotización, aprobación, factura). Los adjuntos ausentes se reportan y hay errores legibles.
- `validacion-controles`: aplicación de RC1–RC10 contra los maestros. Devuelve `apta`, bloqueos, confirmaciones, derivados, `retroactiva`, el estado por regla y las recomendaciones.
- `payload-oc`: construcción del payload `OrdenCompra` validado, con valores derivados y trazabilidad por campo.
- `evidencia-aprobacion`: generación de la evidencia del correo de aprobación en texto y PDF, con su hash.
- `sap-simulado`: creación de OC en el SAP simulado con numeración, idempotencia, condición de confirmación, log de control, estado inicial sembrado y reinicio.
- `ciclo-agente`: bucle modelo ↔ herramientas con topes, confirmación humana como estado de sesión con gate en el servidor, manejo de errores, registro de tool calls y adaptador de proveedor intercambiable.
- `chat-web`: API HTTP y front de chat que muestra el historial, las tool calls, el estado "pensando" y las confirmaciones resaltadas.
- `demo-sin-modelo`: script de verificación determinista de los 6 casos sin clave de proveedor.
- `modulo-reutilizable`: empaquetado del agente (prompt, herramientas y conocimiento) para otras plataformas, sin copias divergentes.

### Modified Capabilities
(ninguna: el repositorio no tiene specs previos)

## Impact

- Repositorio nuevo: `agent/`, `src/` (server, llm, tools, sap, knowledge), `web/`, `demo.ts`, `modulo/`, `scripts/`, `README.md`, `SOLUCION.md` y `.env.example`. `fixtures/` es de solo lectura y no se modifica.
- Dependencias: `zod` (obligatoria), `@anthropic-ai/sdk` y `pdf-lib`. Runtime Bun y `typescript` para verificar tipos.
- Variables de entorno: `ANTHROPIC_API_KEY` (solo en el backend), `LLM_MODEL`, topes de iteraciones y tokens, timeout y `PORT`.
- Despliegue: Render free web service con health check en `/api/health`. Se duerme a los 15 minutos, así que hay que abrirlo antes de la defensa.
- Fuera de alcance: lectura de `.xlsx` real (`oc_leer_excel`, P1 opcional), conexión real a SAP (solo se diseña en `SOLUCION.md`), autenticación y base de datos.
