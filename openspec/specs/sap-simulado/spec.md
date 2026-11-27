# sap-simulado Specification

## Purpose

Crear la orden de compra en un SAP simulado sobre archivos, con numeración, idempotencia y un log de control que mide bloqueos, pendientes y OC retroactivas. La interfaz `SapAdapter` permite cambiarlo después por una integración real.

## Requirements

### Requirement: Interfaz SapAdapter
El SAP simulado SHALL implementar la interfaz de PRD 7.4: `consultarProveedor(nit)`, `crearOrden(orden)` y `buscarOrdenPorReferencia(solicitud_id)`. SHALL persistir en `out/sap/ordenes.jsonl` (una línea por OC). Las herramientas SHALL operar a través de la interfaz: reciben el adaptador en `ctx.sap` y, si no viene, usan el SAP simulado como valor por defecto. Cambiar a un SAP real MUST NOT requerir cambios en las herramientas.

#### Scenario: Consultar proveedor
- **WHEN** se llama `consultarProveedor("901777888")`
- **THEN** devuelve `{ codigo_sap: "100402", activo: false }`

### Requirement: Numeración secuencial
`crearOrden` SHALL asignar números secuenciales desde `4500000001`, calculados a partir de lo ya escrito en `ordenes.jsonl`, de modo que la secuencia continúe tras reiniciar el proceso. SHALL devolver `{ numero_oc, fecha }`.

#### Scenario: Segunda OC
- **WHEN** existe la OC `4500000001` y se crea otra
- **THEN** recibe el número `4500000002`

### Requirement: Creación con condiciones
La herramienta `oc_crear` SHALL recibir `{ caso, payload?, confirmado? }`, revalidar el caso desde disco y crear la OC solo si `apta = true` y (no hay confirmaciones o `confirmado = true`). Si hay bloqueos, SHALL devolver `{ ok: false, error }` con los bloqueos. Si faltan confirmaciones, SHALL devolver `{ ok: false, error }` indicando que requiere confirmación y listándolas. Al crear con confirmaciones, cada excepción SHALL quedar con `confirmado_por = "analista"`. Si la evidencia no existe, SHALL generarla antes de crear. Si tiene éxito, SHALL devolver `{ ok: true, data: { numero_oc, fecha, idempotente: false, ruta_evidencia } }`.

#### Scenario: Crear sin confirmar
- **WHEN** se llama `oc_crear` para `sol-004` sin `confirmado`
- **THEN** devuelve `ok: false` indicando la confirmación RC5 pendiente y no escribe en `ordenes.jsonl`

#### Scenario: Crear confirmando
- **WHEN** se llama `oc_crear` para `sol-004` con `confirmado = true`
- **THEN** devuelve un `numero_oc` nuevo y la OC guardada tiene la excepción RC5 con `confirmado_por = "analista"`

#### Scenario: Caso bloqueado
- **WHEN** se llama `oc_crear` para `sol-003` con `confirmado = true`
- **THEN** devuelve `ok: false` con los bloqueos RC2 y RC3

### Requirement: La OC creada sale de la fuente
La OC escrita SHALL construirse desde disco con las mismas reglas de `oc_construir_payload`. Si el `payload` recibido difiere, SHALL ignorarse y las diferencias SHALL informarse en la respuesta.

#### Scenario: Monto alterado por el modelo
- **WHEN** se llama `oc_crear` para `sol-004` confirmado con un payload cuyo precio unitario es 265000
- **THEN** la OC se crea con precio 250000 y la respuesta reporta la diferencia

### Requirement: Idempotencia por solicitud
Si ya existe una OC con el mismo `solicitud_id`, `oc_crear` SHALL devolver `{ ok: true, data: { numero_oc, fecha, idempotente: true } }` con el número y la fecha de la OC existente, sin crear otra.

#### Scenario: Crear sol-001 dos veces
- **WHEN** se llama `oc_crear` para `sol-001` dos veces
- **THEN** ambas respuestas tienen el mismo `numero_oc`, la segunda con `idempotente = true`, y `ordenes.jsonl` tiene una sola OC de `SOL-2026-001`

### Requirement: Log de control
Cada intento de `oc_crear` SHALL agregar una fila a `out/control.csv` con las columnas `solicitud_id, resultado, numero_oc, retroactiva, bloqueos, confirmaciones, ts`. `resultado` es uno de `creada | existente | bloqueada | pendiente`. Los códigos múltiples se separan con `|`. El archivo SHALL crearse con encabezado si no existe.

#### Scenario: OC retroactiva registrada
- **WHEN** se crea `sol-005` confirmando
- **THEN** `control.csv` tiene una fila `SOL-2026-005` con `resultado = creada`, `retroactiva = true` y `RC8` en confirmaciones

#### Scenario: Pendiente registrado
- **WHEN** se intenta `sol-006` sin confirmar
- **THEN** `control.csv` tiene una fila con `resultado = pendiente` y `RC6` en confirmaciones

### Requirement: Estado inicial y reinicio
Al arrancar el servidor, si `out/sap/ordenes.jsonl` no existe, el sistema SHALL sembrar el estado de demo creando `sol-001` con las mismas herramientas (OC `4500000001`). La operación de reinicio SHALL borrar `out/` y aceptar un modo: `demo` vuelve a sembrar ese estado y `vacio` deja el SAP sin órdenes, para que `sol-001` pueda crearse en vivo y cumplir O1 frente al evaluador. Si no se indica modo, SHALL usarse `demo`.

#### Scenario: Arranque limpio
- **WHEN** el servidor arranca sin `out/`
- **THEN** existe la OC `4500000001` de `SOL-2026-001` y la siguiente OC creada es `4500000002`

#### Scenario: Reinicio en modo demo
- **WHEN** se ejecuta el reinicio en modo `demo` tras crear varias OC
- **THEN** solo queda la OC `4500000001`

#### Scenario: Reinicio en modo vacío
- **WHEN** se ejecuta el reinicio en modo `vacio` y luego se crea `sol-001`
- **THEN** `sol-001` recibe la OC `4500000001` en ese momento, creada sin intervención humana porque no tiene confirmaciones
