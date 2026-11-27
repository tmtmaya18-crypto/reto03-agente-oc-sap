## 1. Base del proyecto

- [x] 1.1 Crear `package.json` (scripts `dev`, `start`, `demo`, `test`, `typecheck`, `modulo`), `tsconfig.json` estricto, `.gitignore` (`node_modules/`, `out/`, `.env`) y `.env.example` sin valores
- [x] 1.2 Instalar `zod`, `@anthropic-ai/sdk`, `pdf-lib` y, como dev, `typescript` y `@types/bun`; verificar `bun run typecheck` en verde
- [x] 1.3 Conectar el remoto `git@github-personal:tmtmaya18-crypto/<repo>.git` (repo vacío creado a mano en GitHub) y hacer el primer commit con PRD, fixtures, OpenSpec y la base

## 2. Dominio: lectura del paquete

- [x] 2.1 Definir en `src/dominio/tipos.ts` los esquemas `zod` de solicitud, correo, aprobación, maestros, `Paquete` y `OrdenCompra`
- [x] 2.2 Implementar `src/dominio/maestros.ts` (carga de los 4 maestros y búsqueda de proveedor por NIT o nombre normalizado)
- [x] 2.3 Implementar `src/dominio/paquete.ts`: lectura del caso con protección de rutas, parseo de cotización y factura, `faltantes[]` y errores legibles
- [x] 2.4 Pruebas de lectura: sol-001, sol-005 (factura), sol-006 (opcionales), caso inexistente, traversal, adjunto faltante y JSON malformado (fixtures temporales)

## 3. Dominio: controles RC1–RC10

- [x] 3.1 Implementar `src/dominio/controles.ts` con estado por regla, bloqueos con acción sugerida, confirmaciones con valores, derivados y `retroactiva`
- [x] 3.2 RC3 con tope 0 para quien no es aprobador del centro y cálculo de `aprobadores_suficientes`; recomendación de escalar si la lista está vacía
- [x] 3.3 Derivados: IVA (RC6), condiciones de pago (RC7), NIT por nombre, descripción a 40 caracteres sin partir palabras y unidad de medida
- [x] 3.4 Pruebas de los 6 casos con el resultado esperado de cada regla (incluye RC9 el mismo día en sol-004)

## 4. SAP simulado, control y evidencia

- [x] 4.1 Definir la interfaz `SapAdapter` en `src/sap/adapter.ts` e implementar `src/sap/mock.ts` sobre `out/sap/ordenes.jsonl` (numeración desde 4500000001, búsqueda por referencia, consulta de proveedor)
- [x] 4.2 Implementar `src/control.ts` (append a `out/control.csv` con encabezado)
- [x] 4.3 Implementar `src/dominio/evidencia.ts`: `aprobacion.txt` + `sha256` y `aprobacion.pdf` con `pdf-lib` y fuente estándar compatible con tildes
- [x] 4.4 Implementar `src/dominio/payload.ts`: `OrdenCompra` validada con `zod` y `trazabilidad.json`
- [x] 4.5 Pruebas de numeración, idempotencia, CSV, hash determinista, PDF válido, payload de sol-004 y trazabilidad de sol-006

## 5. Herramientas

- [x] 5.1 Implementar `src/tools/oc.ts` con `leer_paquete`, `validar`, `construir_payload`, `generar_evidencia` y `crear`: capa delgada con `try/catch` que relee desde disco y nunca lanza
- [x] 5.2 `crear`: revalidación, condición de confirmación, comparación con el payload recibido, evidencia previa, `confirmado_por = "analista"` y fila de control en cada intento
- [x] 5.3 Pruebas de las herramientas: paquete alterado (sol-002), derivados manipulados (sol-006), monto alterado al crear (sol-004), crear sin confirmar y bloqueado

## 6. Demo sin modelo

- [x] 6.1 Implementar `demo.ts`: limpia `out/`, procesa los 6 casos, repite sol-001 (idempotencia) y muestra sol-004 sin confirmar y luego confirmada
- [x] 6.2 Verificar dos corridas consecutivas sin `ANTHROPIC_API_KEY` con salida idéntica salvo timestamps; commit

## 7. Prompt y conocimiento

- [x] 7.1 Escribir `src/knowledge/ordenes-compra.md` (proceso, reglas RC1–RC10 explicadas, glosario, qué pedir al solicitante por cada bloqueo)
- [x] 7.2 Escribir `agent/prompt.md`: rol, CA2 (solo valores de herramientas), orden de las herramientas, presentar la tabla de reglas tal cual, payload en tabla, cerrar con una pregunta si hay confirmaciones, no aceptar autorizaciones anticipadas, informar si la OC ya existe

## 8. Adaptador LLM y ciclo del agente

- [x] 8.1 Definir los tipos neutrales en `src/llm/adapter.ts` e implementar `src/llm/anthropic.ts` (traducción de mensajes, JSON Schema de las herramientas, `cache_control`, timeout y uso de tokens con caché)
- [x] 8.2 Implementar `src/agente/sesiones.ts` (historial, pendiente, confirmación humana, tokens) y `src/agente/registro.ts` (`out/log.jsonl`)
- [x] 8.3 Implementar `src/agente/gate.ts` (detección de confirmación, cancelación, bloqueo CA3 con fila en control)
- [x] 8.4 Implementar `src/agente/ciclo.ts`: bucle con `MAX_ITERACIONES`, validación de argumentos, cierre al tope, topes de tokens de sesión y global, errores sin matar la sesión
- [x] 8.5 Pruebas del ciclo con un adaptador falso: presión social, confirmación válida, pregunta intermedia, cancelación, cambio de caso, tope de iteraciones, tope de tokens y error del proveedor

## 9. Servidor y front

- [x] 9.1 Implementar `src/server.ts` con `Bun.serve`: `/api/chat`, `/api/sessions/:id`, `/api/health`, `/api/reset` con `modo` (`demo` | `vacio`), estáticos de `web/`, `PORT` y siembra inicial de sol-001
- [x] 9.2 Construir `web/` (HTML/CSS/JS): historial, "pensando", tool calls plegables, panel de confirmación con botones, errores legibles, contador de OC en el SAP y las dos opciones de reinicio ("Reiniciar demo" y "SAP vacío")
- [x] 9.3 Pruebas de la API (cuerpo inválido 400, health sin clave, reset `demo` deja solo 4500000001, reset `vacio` deja el SAP sin OC y luego sol-001 recibe 4500000001)
- [x] 9.5 Confirmaciones por caso (varias abiertas a la vez), botones por caso en el panel y elección tras un "confirmo" ambiguo; prueba con la conversación de la prueba manual
- [x] 9.4 Probar en local con el modelo real: el prompt de ejemplo del PRD con sol-004, sol-001 ya existente, sol-003 escalar, presión social, pregunta intermedia; registrar tokens por caso

## 10. Módulo reutilizable

- [x] 10.1 Implementar `scripts/generar-modulo.ts` y generar `modulo/agent.md`, `modulo/skill/ordenes-compra/SKILL.md` y `modulo/tools/oc.ts` (re-export)
- [x] 10.2 Prueba de sincronía del módulo con las fuentes y prueba de importación de las herramientas sin servidor

## 11. Despliegue y documentación

- [x] 11.1 Desplegar en Render (build, start, health check, variables de entorno, límite de gasto en la clave) y verificar el link público
- [x] 11.2 Escribir `README.md`: un comando para levantar, variables, demo, API, link, advertencia sobre `out/` compartido
- [x] 11.3 Escribir `SOLUCION.md` con las 12 secciones de PRD 9.1 (incluye el adaptador SAP real de 7.5, el análisis de OC retroactivas, el costo por caso medido, los supuestos, la justificación de cada dependencia, `oc_leer_excel` como decisión consciente y la declaración de uso de IA)
- [x] 11.4 Verificación final: `bun test`, `bun run typecheck`, `bun run demo.ts`; clonar el repo en una carpeta limpia y levantar con `bun install && bun run dev` en menos de 2 minutos; confirmar que el repo no contiene `node_modules/`, `out/` ni `.env`; link activo
- [ ] 11.5 Recorrer la checklist de cobertura PRD + PDF punto por punto, luego `/opsx:verify` y archivar el change
