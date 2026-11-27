// Genera modulo/ (bonus PRD 9.4) desde las mismas fuentes que usa la aplicación:
//   agent/prompt.md                 → modulo/agent.md                     (frontmatter + prompt)
//   src/knowledge/ordenes-compra.md → modulo/skill/ordenes-compra/SKILL.md (frontmatter + conocimiento)
//   src/tools/oc.ts                 → modulo/tools/oc.ts                  (re-export, no copia)
//
//   bun run modulo
//
// test/modulo.test.ts falla si modulo/ no coincide con lo que este script generaría.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

const AGENTE = `---
description: Prepara y crea órdenes de compra en SAP a partir del paquete de una solicitud (solicitud, cotización, aprobación y factura), aplicando las reglas de control RC1–RC10 y pidiendo confirmación humana ante excepciones.
mode: primary
permission:
  edit: deny
  bash: deny
---

`

const SKILL = `---
name: ordenes-compra
description: Conocimiento del proceso de órdenes de compra en SAP de Periferia — actores, reglas de control RC1–RC10, qué pedir ante cada bloqueo, OC retroactivas y datos de la OC (sociedad, IVA, condiciones de pago, texto breve).
---

`

const HERRAMIENTAS = `// Las mismas herramientas de la aplicación, importables sin levantar el servidor.
// No es una copia: re-exporta src/tools/oc.ts (cada export → oc_<export>).
export * from "../../src/tools/oc.ts"
export type { ContextoHerramienta } from "../../src/tools/tipos.ts"
`

/** Contenido esperado de cada archivo del módulo, calculado desde las fuentes. */
export function contenidoModulo(directory: string): Record<string, string> {
  const leer = (ruta: string) => readFileSync(join(directory, ruta), "utf8")
  return {
    "modulo/agent.md": AGENTE + leer("agent/prompt.md"),
    "modulo/skill/ordenes-compra/SKILL.md": SKILL + leer("src/knowledge/ordenes-compra.md"),
    "modulo/tools/oc.ts": HERRAMIENTAS,
  }
}

export function generarModulo(directory: string): string[] {
  const archivos = contenidoModulo(directory)
  for (const [ruta, contenido] of Object.entries(archivos)) {
    mkdirSync(dirname(join(directory, ruta)), { recursive: true })
    writeFileSync(join(directory, ruta), contenido)
  }
  return Object.keys(archivos)
}

if (import.meta.main) {
  const raiz = resolve(import.meta.dir, "..")
  for (const ruta of generarModulo(raiz)) console.log(`generado ${ruta}`)
}
