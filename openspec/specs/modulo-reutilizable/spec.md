# modulo-reutilizable Specification

## Purpose

Empaquetar el agente (comportamiento, herramientas y conocimiento) en `modulo/` para integrarlo a otras plataformas de agentes sin depender del servidor (bonus PRD 9.4), garantizando que sean las mismas piezas que usa la aplicación.

## Requirements

### Requirement: Estructura del módulo
El repositorio SHALL incluir `modulo/agent.md`, `modulo/tools/oc.ts` y `modulo/skill/ordenes-compra/SKILL.md`. `agent.md` SHALL tener un frontmatter con `description`, `mode: primary` y `permission` con `edit: deny` y `bash: deny`, y su cuerpo SHALL ser el system prompt. `SKILL.md` SHALL tener un frontmatter con `name` y `description`, y su cuerpo SHALL ser el conocimiento del proceso.

#### Scenario: Frontmatter del agente
- **WHEN** se lee `modulo/agent.md`
- **THEN** su frontmatter contiene `mode: primary`, `edit: deny` y `bash: deny`

### Requirement: Sin copias divergentes
El cuerpo de `agent.md` SHALL ser idéntico a `agent/prompt.md`. El cuerpo de `SKILL.md` SHALL ser idéntico a `src/knowledge/ordenes-compra.md`. `modulo/tools/oc.ts` SHALL exponer las mismas herramientas que `src/tools/oc.ts`, importables sin levantar el servidor. Un script SHALL regenerar el módulo desde las fuentes y una prueba SHALL fallar si el módulo diverge.

#### Scenario: Prompt modificado sin regenerar
- **WHEN** se cambia `agent/prompt.md` y no se regenera el módulo
- **THEN** la prueba de sincronía falla

#### Scenario: Herramientas importables
- **WHEN** un script externo importa `modulo/tools/oc.ts` y llama `leer_paquete.execute({ caso: "sol-001" }, ctx)`
- **THEN** obtiene el paquete sin que se levante ningún servidor
