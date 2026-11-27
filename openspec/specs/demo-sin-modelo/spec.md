# demo-sin-modelo Specification

## Purpose

Demostrar sin modelo de lenguaje ni clave que las herramientas resuelven correctamente los 6 casos de fixtures (PRD 6.6), de forma determinista y reproducible por el evaluador.

## Requirements

### Requirement: Procesar los 6 casos sin proveedor
`bun run demo.ts` SHALL limpiar `out/` al inicio y procesar `sol-001` a `sol-006` llamando directamente a las herramientas. No SHALL sembrar el estado inicial del servidor. SHALL ejecutarse sin ninguna variable de clave de proveedor. Por cada caso SHALL imprimir `apta`, bloqueos, confirmaciones, `retroactiva`, y el número de OC o el motivo por el que no se creó.

#### Scenario: Ejecución sin clave
- **WHEN** se ejecuta `bun install && bun run demo.ts` sin `ANTHROPIC_API_KEY`
- **THEN** termina con código 0 e imprime el resultado de los 6 casos

#### Scenario: Resultados esperados
- **WHEN** se ejecuta la demo
- **THEN** `sol-001` crea `4500000001`; `sol-002` queda bloqueada por RC1; `sol-003` queda bloqueada por RC2 y RC3; `sol-004` primero queda pendiente por RC5 y luego, con confirmación explícita, se crea; `sol-005` se crea confirmada con `retroactiva = true`; `sol-006` se crea confirmada con IVA `C1` derivado

### Requirement: Idempotencia y confirmación visibles
La demo SHALL ejecutar `sol-001` dos veces y mostrar que la segunda devuelve el mismo número con `idempotente = true`. Para `sol-004` SHALL mostrar el intento sin confirmar y luego el intento con `confirmado = true`.

#### Scenario: sol-001 repetida
- **WHEN** la demo procesa `sol-001` por segunda vez
- **THEN** imprime el mismo número `4500000001` marcado como idempotente

### Requirement: Un caso malo no detiene la demo
Si un caso devuelve error o queda bloqueado, la demo SHALL imprimir el motivo y continuar con el siguiente caso.

#### Scenario: Caso bloqueado en medio
- **WHEN** la demo procesa `sol-002` (bloqueado) y luego `sol-003`
- **THEN** imprime el motivo de `sol-002` y procesa `sol-003` y los siguientes

### Requirement: Determinismo
Dos ejecuciones consecutivas SHALL producir la misma salida, salvo timestamps.

#### Scenario: Dos corridas
- **WHEN** se ejecuta la demo dos veces seguidas
- **THEN** los números de OC, bloqueos y confirmaciones son idénticos
