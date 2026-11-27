# chat-web Specification

## Purpose

Darle a la analista una interfaz de chat accesible desde un link público. Muestra lo que hace el agente (cada tool call) y resalta cuándo necesita su confirmación, sobre una API HTTP documentada (PRD 6.4).

## Requirements

### Requirement: API de chat
El backend SHALL exponer `POST /api/chat` con cuerpo `{ sessionId?, message, confirmar?, caso? }`. SHALL responder `{ sessionId, reply, toolCalls[], needsConfirmation, pendientes[], uso }`. `toolCalls[]` contiene, por llamada del turno, `{ nombre, args, resumen, ok }`. `pendientes[]` contiene una entrada `{ caso, solicitud_id, confirmaciones[] }` por cada caso con confirmación abierta. `uso` reporta los tokens acumulados de la sesión y el tope. Si no se envía `sessionId`, SHALL crear una sesión nueva. `confirmar` SHALL ser `"si"` o `"no"` y `caso` el caso del botón cuando el mensaje viene de los botones. El cuerpo SHALL validarse y un cuerpo inválido SHALL responder 400 con un error legible.

#### Scenario: Primer mensaje
- **WHEN** se envía `POST /api/chat` con `{ message: "Procesa sol-001" }`
- **THEN** la respuesta incluye un `sessionId` nuevo, un `reply` y las tool calls ejecutadas

#### Scenario: Cuerpo inválido
- **WHEN** se envía `POST /api/chat` sin `message`
- **THEN** responde 400 con `{ ok: false, error }`

### Requirement: Historial, salud y reinicio
El backend SHALL exponer `GET /api/sessions/:id`, que devuelve el historial completo (mensajes y tool calls) o 404 si no existe. SHALL exponer `GET /api/health`, que devuelve `{ ok: true, provider, model }` sin claves. SHALL exponer `POST /api/reset` con cuerpo opcional `{ modo: "demo" | "vacio" }` (por defecto `demo`), que reinicia el SAP simulado en ese modo. SHALL exponer `GET /api/sap`, que lista las OC del SAP simulado (para el contador del front), y `GET /api/evidencia/:caso/:archivo`, que sirve solo `aprobacion.pdf`, `aprobacion.txt` o `trazabilidad.json` de un caso con nombre válido (404 si no existe). El servidor SHALL escuchar en el puerto de la variable `PORT`.

#### Scenario: Evidencia descargable sin exponer otros archivos
- **WHEN** se pide `GET /api/evidencia/sol-001/aprobacion.pdf` tras crear sol-001, y luego `GET /api/evidencia/sap/ordenes.jsonl`
- **THEN** la primera responde el PDF y la segunda 404

#### Scenario: Health sin secretos
- **WHEN** se consulta `GET /api/health`
- **THEN** responde `{ ok: true, provider: "anthropic", model: "claude-haiku-5-5" }` y no contiene la clave

### Requirement: Front de chat
El backend SHALL servir en `/` un front de chat con historial, campo de entrada e indicador de "pensando" mientras espera la respuesta. Cada tool call SHALL mostrarse con nombre, argumentos y resultado resumido, en un bloque plegable. Los errores SHALL mostrarse como mensajes legibles en el historial. La clave del proveedor MUST NOT llegar al front.

#### Scenario: Tool calls visibles
- **WHEN** el agente procesa `sol-004`
- **THEN** el chat muestra las llamadas `oc_leer_paquete`, `oc_validar` y `oc_construir_payload` con sus argumentos y resúmenes

### Requirement: Confirmación resaltada
Cuando `needsConfirmation = true`, el front SHALL mostrar un panel destacado con un bloque por cada caso pendiente: el caso, sus confirmaciones y los botones "Confirmar" y "Cancelar" de ese caso, que envían `confirmar = "si"` o `"no"` con su `caso`. La usuaria SHALL poder confirmar también por texto. Cada bloque SHALL seguir visible mientras su confirmación esté pendiente, incluso si la usuaria hace preguntas intermedias o trabaja otros casos.

#### Scenario: Confirmar con botón
- **WHEN** el panel muestra RC5 de `sol-004` y la usuaria pulsa "Confirmar"
- **THEN** el agente crea la OC, el chat muestra el número y el panel desaparece

### Requirement: Reinicio desde el front
El front SHALL ofrecer dos opciones de reinicio: "Reiniciar demo" (con sol-001 ya creada) y "SAP vacío" (sin órdenes). Cada una SHALL mostrar qué estado deja antes de ejecutarse, llamar `POST /api/reset` con su modo y empezar una sesión nueva. El front SHALL indicar en todo momento cuántas OC hay en el SAP simulado.

#### Scenario: Reiniciar demo
- **WHEN** la usuaria elige "Reiniciar demo"
- **THEN** el chat queda vacío con una sesión nueva y el SAP vuelve a tener solo la OC `4500000001`

#### Scenario: SAP vacío para mostrar O1
- **WHEN** la usuaria elige "SAP vacío" y escribe "Procesa sol-001"
- **THEN** el agente crea la OC `4500000001` en vivo, sin pedir confirmación
