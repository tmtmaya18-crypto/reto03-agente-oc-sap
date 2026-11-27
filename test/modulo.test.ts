import { describe, expect, test } from "bun:test"
import { cpSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import * as moduloOc from "../modulo/tools/oc.ts"
import { contenidoModulo } from "../scripts/generar-modulo.ts"
import * as appOc from "../src/tools/oc.ts"
import { proyectoTemporal, RAIZ } from "./helpers.ts"

describe("modulo/ sin copias divergentes", () => {
  test("cada archivo del módulo coincide con lo que se genera desde las fuentes", () => {
    for (const [ruta, esperado] of Object.entries(contenidoModulo(RAIZ))) {
      // Si falla: corre `bun run modulo` y commitea modulo/
      expect(readFileSync(join(RAIZ, ruta), "utf8")).toBe(esperado)
    }
  })

  test("agent.md: frontmatter requerido y cuerpo idéntico a agent/prompt.md", () => {
    const agente = readFileSync(join(RAIZ, "modulo/agent.md"), "utf8")
    const [, frontmatter = "", cuerpo = ""] = agente.match(/^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/) ?? []
    expect(frontmatter).toContain("description:")
    expect(frontmatter).toContain("mode: primary")
    expect(frontmatter).toMatch(/permission:\n\s+edit: deny\n\s+bash: deny/)
    expect(cuerpo).toBe(readFileSync(join(RAIZ, "agent/prompt.md"), "utf8"))
  })

  test("SKILL.md: name/description y cuerpo idéntico al conocimiento", () => {
    const skill = readFileSync(join(RAIZ, "modulo/skill/ordenes-compra/SKILL.md"), "utf8")
    expect(skill).toMatch(/^---\nname: ordenes-compra\ndescription: .+\n---\n\n/)
    expect(skill.endsWith(readFileSync(join(RAIZ, "src/knowledge/ordenes-compra.md"), "utf8"))).toBe(true)
  })

  test("un prompt modificado sin regenerar se detecta", () => {
    const p = proyectoTemporal()
    try {
      for (const r of ["agent", "src/knowledge", "modulo"]) cpSync(join(RAIZ, r), join(p.dir, r), { recursive: true })
      writeFileSync(join(p.dir, "agent/prompt.md"), "# prompt cambiado\n")
      const esperado = contenidoModulo(p.dir)["modulo/agent.md"]
      expect(readFileSync(join(p.dir, "modulo/agent.md"), "utf8")).not.toBe(esperado)
    } finally {
      p.limpiar()
    }
  })
})

describe("herramientas del módulo", () => {
  test("son exactamente las de la aplicación (mismos objetos)", () => {
    expect(Object.keys(moduloOc).sort()).toEqual(Object.keys(appOc).sort())
    expect(moduloOc.validar).toBe(appOc.validar)
  })

  test("se usan sin levantar el servidor", async () => {
    const r = JSON.parse(await moduloOc.leer_paquete.execute({ caso: "sol-001" }, { directory: RAIZ, sessionId: "externo" })) as {
      ok: boolean
      data: { solicitud: { solicitud_id: string } }
    }
    expect(r.ok).toBe(true)
    expect(r.data.solicitud.solicitud_id).toBe("SOL-2026-001")
  })
})
