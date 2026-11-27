# Agente de órdenes de compra SAP

Agente conversacional que lee el paquete de una solicitud de compra (solicitud, cotización, aprobación y factura), lo valida contra los maestros con las reglas RC1–RC10, construye la orden de compra y la crea en un SAP simulado. Las excepciones se bloquean o se convierten en una confirmación humana; nunca se resuelven a la fuerza.

Reto técnico 03 · Perxia 2.0 · Periferia IT Group. El planteamiento completo está en [`SOLUCION.md`](SOLUCION.md).

## Probarlo

**Link público:** <https://agente-oc-sap-60cr.onrender.com> (sin clave de acceso)

> El plan gratuito de Render se duerme tras 15 minutos sin uso: la primera carga puede tardar unos 50 segundos.

Para empezar, toca una de las sugerencias del chat o escribe, por ejemplo:

```
Procesa la solicitud "sol-004". Muéstrame la OC como quedaría en SAP, qué
validaciones pasó y cuáles no, y no la crees hasta que yo lo confirme.
```

El botón **Reiniciar** ofrece dos estados: *Reiniciar demo* (sol-001 ya creada como 4500000001) y *SAP vacío* (para ver sol-001 creándose en vivo).

## Levantarlo en local

Requisitos: [Bun](https://bun.sh) 1.4 o superior.

```bash
cp .env.example .env      # y pega tu ANTHROPIC_API_KEY
bun install
bun run dev               # http://localhost:3000 (front + backend)
```

Sin clave el servidor arranca igual: el chat avisa que falta el modelo y las herramientas siguen funcionando con `demo.ts`.

### Variables de entorno

| Variable | Por defecto | Para qué |
|---|---|---|
| `ANTHROPIC_API_KEY` | (obligatoria para el chat) | Clave del modelo. Solo en el backend; nunca llega al front, los logs ni las respuestas. |
| `LLM_MODEL` | `claude-haiku-5-5` | Modelo de Anthropic. |
| `LLM_EFFORT` | `medium` | Esfuerzo de razonamiento: `low`, `medium` o `high`. |
| `LLM_TIMEOUT_MS` | `60000` | Timeout por llamada al modelo. |
| `MAX_ITERACIONES` | `25` | Tope de llamadas modelo ↔ herramientas por turno. |
| `MAX_TOKENS_SESION` | `200000` | Tope de tokens por sesión (incluye caché). |
| `MAX_TOKENS_GLOBAL` | `3000000` | Tope de tokens del proceso (protege el link público). |
| `PORT` | `3000` | Puerto HTTP. |

## Verificación sin modelo

```bash
bun install && bun run demo.ts
```

Procesa los 6 casos llamando directamente a las herramientas, sin ninguna clave: muestra `apta`, bloqueos, confirmaciones, `retroactiva` y el número de OC o el motivo. Incluye la idempotencia (sol-001 dos veces) y la confirmación explícita de sol-004. Limpia `out/` al empezar.

> `demo.ts` y el servidor local comparten `out/`. No corras la demo mientras pruebas el chat local.

Resultado esperado:

| Caso | Resultado |
|---|---|
| sol-001 | OC 4500000001; la segunda vez, la misma (idempotente) |
| sol-002 | Bloqueada: RC1, proveedor inexistente |
| sol-003 | Bloqueada: RC2 y RC3; ningún aprobador de CC-2020 alcanza el valor → escalar |
| sol-004 | Pendiente por RC5 (6 %); con confirmación, OC 4500000002 |
| sol-005 | Retroactiva (RC8); con confirmación, OC 4500000003 |
| sol-006 | IVA C1 derivado (RC6); con confirmación, OC 4500000004 |

## Pruebas

```bash
bun test            # 145 pruebas: dominio, herramientas, ciclo con modelo falso, API, módulo
bun run typecheck   # TypeScript estricto, sin any
```

## API

| Método | Ruta | Cuerpo → respuesta |
|---|---|---|
| `POST` | `/api/chat` | `{ sessionId?, message, confirmar?: "si" \| "no", caso? }` → `{ sessionId, reply, toolCalls[], needsConfirmation, pendientes[], uso, error }` |
| `GET` | `/api/sessions/:id` | Historial completo de la sesión y confirmación pendiente |
| `GET` | `/api/health` | `{ ok, provider, model, modelo_configurado }`, sin claves |
| `POST` | `/api/reset` | `{ modo?: "demo" \| "vacio" }` → reinicia el SAP simulado |
| `GET` | `/api/sap` | Órdenes creadas en el SAP simulado |
| `GET` | `/api/evidencia/:caso/:archivo` | `aprobacion.pdf`, `aprobacion.txt` o `trazabilidad.json` de un caso (el chat los enlaza) |

`toolCalls[]` trae, por cada llamada del turno, `{ nombre, args, resumen, ok, detalle }`. `pendientes[]` trae una entrada por cada caso con confirmación abierta. `confirmar: "si"` con `caso` es el botón de confirmar de ese caso; solo cuenta si el agente ya había hecho la pregunta.

## Estructura

```
agent/prompt.md                  comportamiento (system prompt)
src/knowledge/ordenes-compra.md  conocimiento del proceso (se anexa al prompt)
src/tools/oc.ts                  herramientas oc_* (ejecución)
src/dominio/                     lectura, controles RC1–RC10, payload, evidencia
src/sap/                         interfaz SapAdapter, mock sobre out/sap/, estado inicial
src/agente/                      ciclo del agente, gate de confirmación, sesiones, log
src/llm/                         adaptador propio + implementación Anthropic
src/server.ts                    API HTTP + estáticos
web/                             chat en HTML/CSS/JS plano
demo.ts                          verificación sin modelo
modulo/                          bonus: agente empaquetado (generado con `bun run modulo`)
fixtures/                        entregados por Periferia, sin modificar
out/                             generado en ejecución (no se versiona)
```

Archivos que se generan en `out/`: `sap/ordenes.jsonl`, `control.csv`, `log.jsonl` y, por caso, `aprobacion.txt`, `aprobacion.pdf` y `trazabilidad.json`.

## Despliegue

El repositorio incluye `Dockerfile` y `render.yaml`. En Render: **New → Blueprint →** este repositorio, y pegar `ANTHROPIC_API_KEY` cuando lo pida. El health check es `/api/health`.

## Módulo reutilizable

`modulo/` empaqueta el agente para otras plataformas: `agent.md` (prompt), `tools/oc.ts` (las mismas herramientas) y `skill/ordenes-compra/SKILL.md` (conocimiento). Se regenera con `bun run modulo`, y una prueba falla si diverge de las fuentes.
