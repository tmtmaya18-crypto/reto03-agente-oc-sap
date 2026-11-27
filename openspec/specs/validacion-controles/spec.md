# validacion-controles Specification

## Purpose

Verificar de forma sistemática un paquete contra los maestros y las reglas RC1–RC10 (PRD 7.3). El resultado separa lo que bloquea, lo que requiere confirmación humana y lo que se completó desde maestros, con un estado explícito por regla para que el agente no tenga que deducir nada.

## Requirements

### Requirement: Resultado de validación explícito
La herramienta `oc_validar` SHALL recibir `{ caso, paquete? }` y devolver `{ ok: true, data }` con `apta`, `bloqueos[]`, `confirmaciones[]`, `derivados{}`, `retroactiva`, `reglas[]` y `oc_existente`. `apta` SHALL ser `true` si y solo si `bloqueos` está vacío. `reglas[]` SHALL contener exactamente una entrada por cada RC1–RC10, con `estado` en `pasa | bloquea | confirma | no_aplica` y un `detalle` legible. Cada bloqueo SHALL incluir `codigo`, `detalle` y `accion_sugerida`. Cada confirmación SHALL incluir `codigo`, `detalle` y los valores en conflicto cuando existan. Cada entrada de `derivados` SHALL ser `{ valor, origen, detalle }`.

#### Scenario: Caso limpio
- **WHEN** se valida `sol-001`
- **THEN** `apta = true`, `bloqueos = []`, `confirmaciones = []`, `retroactiva = false` y las 10 reglas tienen estado `pasa` o `no_aplica`

### Requirement: Valores releídos desde la fuente
`oc_validar` SHALL leer el paquete y los maestros desde disco a partir de `caso`. Si recibe un argumento `paquete`, MUST NOT usar sus valores para decidir. Esta es una desviación consciente del contrato 6.2: evita que un valor alterado por el modelo cambie el resultado.

#### Scenario: Paquete alterado por el modelo
- **WHEN** se llama `oc_validar` con `caso = "sol-002"` y un `paquete` cuyo NIT fue cambiado a uno existente
- **THEN** el resultado sigue siendo `apta = false` con bloqueo RC1

### Requirement: RC1 proveedor existente y activo
El proveedor SHALL buscarse en `proveedores.json` por NIT. Si la solicitud no trae NIT, SHALL buscarse por nombre normalizado (minúsculas, sin tildes, sin puntuación ni espacios repetidos). Si no existe o no está `activo`, RC1 SHALL bloquear y sugerir registrar o activar el proveedor en SAP. Si se encontró por nombre, el NIT del maestro SHALL informarse como derivado.

#### Scenario: Proveedor inexistente
- **WHEN** se valida `sol-002` (NIT 901999000)
- **THEN** `apta = false` y hay un bloqueo RC1 con acción sugerida

#### Scenario: Proveedor por nombre
- **WHEN** se valida `sol-006` (sin NIT)
- **THEN** RC1 `pasa` con el proveedor `100234` y `derivados.proveedor_nit.valor = "900555111"`

### Requirement: RC2 y RC3 autoridad del aprobador
RC2 SHALL bloquear si no hay aprobación, si no contiene "Aprobado" o si el remitente no está listado como aprobador del `centro_costo`. Para RC3, el tope del remitente en ese centro SHALL ser 0 si no es aprobador del centro. RC3 SHALL bloquear si `valor_total` supera ese tope. Cuando RC3 bloquea, el resultado SHALL listar los aprobadores del centro cuyo tope alcanza `valor_total`. Si ninguno alcanza, la acción sugerida SHALL ser escalar fuera del centro, sin recomendar a nadie sin tope suficiente.

#### Scenario: Aprobador de otro centro
- **WHEN** se valida `sol-003` (aprueba `fvargas`, centro `CC-2020`, valor 74.000.000)
- **THEN** RC2 y RC3 bloquean, la lista de aprobadores suficientes está vacía (rtorres tiene tope 30.000.000) y la acción sugerida es escalar

### Requirement: RC4 subárea del centro
RC4 SHALL bloquear si el `centro_costo` no existe o si la `subarea` no pertenece a él.

#### Scenario: Subárea válida
- **WHEN** se valida `sol-004` (CC-1010 / Desarrollo)
- **THEN** RC4 `pasa`

### Requirement: RC5 cotización frente a solicitud
Si `abs(cotizacion.total − valor_total) / valor_total` supera 2 %, RC5 SHALL pedir confirmación indicando ambos valores y la diferencia porcentual. Sin cotización, RC5 SHALL pedir confirmación.

#### Scenario: Diferencia del 6 %
- **WHEN** se valida `sol-004` (solicitud 25.000.000, cotización 26.500.000)
- **THEN** `apta = true` y hay una confirmación RC5 con los dos valores y 6 %

### Requirement: RC6 y RC7 derivados del proveedor
Si falta `indicador_iva`, SHALL derivarse del `indicador_iva_default` del proveedor y RC6 SHALL pedir confirmación. Si falta `condiciones_pago`, SHALL derivarse de `condiciones_pago_default` y RC7 SHALL solo informarlo como derivado, sin pedir confirmación.

#### Scenario: IVA y condiciones ausentes
- **WHEN** se valida `sol-006`
- **THEN** hay una confirmación RC6 con `C1` derivado, `derivados.indicador_iva.valor = "C1"` y `derivados.condiciones_pago.valor = "Z030"`, y RC7 no genera confirmación

### Requirement: RC8 OC retroactiva
Si existe factura con fecha anterior a `fecha_solicitud`, `retroactiva` SHALL ser `true` y RC8 SHALL pedir confirmación.

#### Scenario: Factura previa
- **WHEN** se valida `sol-005` (factura 2026-08-10, solicitud 2026-08-27)
- **THEN** `retroactiva = true` y hay una confirmación RC8

### Requirement: RC9 fecha de aprobación
RC9 SHALL comparar solo el día calendario de la fecha de aprobación (la parte de fecha de su ISO, sin hora) contra `fecha_solicitud`. Si la aprobación es anterior, SHALL pedir confirmación.

#### Scenario: Aprobación el mismo día
- **WHEN** se valida `sol-004` (aprobación 2026-08-26T18:45, solicitud 2026-08-26)
- **THEN** RC9 `pasa`

### Requirement: RC10 consistencia aritmética
RC10 SHALL bloquear si `abs(cantidad × valor_unitario − valor_total)` supera 1 unidad monetaria.

#### Scenario: Valores consistentes
- **WHEN** se valida cualquiera de los 6 casos de fixtures
- **THEN** RC10 `pasa`

### Requirement: Descripción derivada a 40 caracteres
Si la descripción supera 40 caracteres, SHALL recortarse a 40 o menos sin partir palabras y SHALL informarse como derivado con el texto original.

#### Scenario: Descripción larga
- **WHEN** se valida `sol-001`
- **THEN** `derivados.descripcion` tiene como máximo 40 caracteres, termina en una palabra completa y el original queda registrado

### Requirement: OC ya existente
`oc_validar` SHALL consultar el SAP simulado por `solicitud_id` e informar `oc_existente = { numero_oc }` o `null`, para que el agente lo diga antes de proponer crear.

#### Scenario: sol-001 ya creada
- **WHEN** se valida `sol-001` con el SAP en su estado inicial
- **THEN** `oc_existente.numero_oc = "4500000001"`
