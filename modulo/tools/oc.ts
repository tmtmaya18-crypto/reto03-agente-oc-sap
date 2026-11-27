// Las mismas herramientas de la aplicación, importables sin levantar el servidor.
// No es una copia: re-exporta src/tools/oc.ts (cada export → oc_<export>).
export * from "../../src/tools/oc.ts"
export type { ContextoHerramienta } from "../../src/tools/tipos.ts"
