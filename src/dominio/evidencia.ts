// HU-4: evidencia del correo de aprobación en texto (P0) y PDF (P1), con sha256 del texto.
// El texto se arma con una función pura: el payload calcula el mismo hash sin escribir archivos.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib"
import { rutas, validarNombreCaso } from "./archivos.ts"
import { leerAprobacionArchivo } from "./paquete.ts"
import { fallo, ok, type AprobacionArchivo, type Resultado } from "./tipos.ts"

export type Evidencia = { ruta: string; ruta_pdf: string; sha256: string }

export function textoEvidencia(a: AprobacionArchivo): string {
  const encabezados = [`De: ${a.de}`, `Para: ${a.para}`]
  if (a.cc?.length) encabezados.push(`CC: ${a.cc.join(", ")}`)
  encabezados.push(`Fecha: ${a.fecha}`, `Asunto: ${a.asunto}`)
  return `${encabezados.join("\n")}\n\n${a.cuerpo.trim()}\n`
}

export const sha256 = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex")

/** Las fuentes estándar del PDF usan WinAnsi (tildes y ñ sí); lo demás se reemplaza para no fallar. */
function codificable(texto: string, fuente: PDFFont): string {
  return [...texto]
    .map((ch) => {
      try {
        fuente.encodeText(ch)
        return ch
      } catch {
        return "?"
      }
    })
    .join("")
}

function partirLinea(linea: string, fuente: PDFFont, tam: number, ancho: number): string[] {
  if (!linea) return [""]
  const lineas: string[] = []
  let actual = ""
  for (const palabra of linea.split(" ")) {
    const candidato = actual ? `${actual} ${palabra}` : palabra
    if (fuente.widthOfTextAtSize(candidato, tam) > ancho && actual) {
      lineas.push(actual)
      actual = palabra
    } else {
      actual = candidato
    }
  }
  lineas.push(actual)
  return lineas
}

async function generarPdf(caso: string, texto: string, hash: string, fecha: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  // Fechas fijas (las del correo): el mismo caso produce el mismo PDF en cada corrida
  const f = new Date(fecha)
  doc.setCreationDate(f)
  doc.setModificationDate(f)
  doc.setTitle(`Evidencia de aprobación ${caso}`)
  doc.setProducer("agente-oc-sap")
  doc.setCreator("agente-oc-sap")

  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const mono = await doc.embedFont(StandardFonts.Courier)
  const [ancho, alto, margen] = [595.28, 841.89, 56] // A4 en puntos
  let pagina = doc.addPage([ancho, alto])
  let y = alto - margen

  const escribir = (t: string, fuente: PDFFont, tam: number, color = rgb(0.1, 0.1, 0.12)) => {
    for (const l of partirLinea(codificable(t, fuente), fuente, tam, ancho - 2 * margen)) {
      if (y < margen) {
        pagina = doc.addPage([ancho, alto])
        y = alto - margen
      }
      pagina.drawText(l, { x: margen, y, size: tam, font: fuente, color })
      y -= tam * 1.45
    }
  }

  escribir(`Evidencia de aprobación · ${caso}`, negrita, 15)
  y -= 6
  for (const linea of texto.split("\n")) escribir(linea, normal, 10.5)
  y -= 10
  escribir("SHA-256 del texto de la evidencia (aprobacion.txt):", negrita, 9)
  escribir(hash, mono, 8.5, rgb(0.25, 0.25, 0.3))
  return doc.save()
}

/** Escribe out/<caso>/aprobacion.txt y aprobacion.pdf. Rutas devueltas relativas a la raíz. */
export async function generarEvidencia(directory: string, caso: string): Promise<Resultado<Evidencia>> {
  if (validarNombreCaso(caso).ok && !existsSync(rutas.caso(directory, caso))) {
    return fallo(`El caso "${caso}" no existe en fixtures/reto-03/solicitudes/.`)
  }
  const a = leerAprobacionArchivo(directory, caso)
  if (!a.ok) return a
  if (!a.data) return fallo(`El caso ${caso} no tiene correo de aprobación: pide al solicitante que lo reenvíe.`)
  const texto = textoEvidencia(a.data)
  const hash = sha256(texto)
  const dir = rutas.outCaso(directory, caso)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "aprobacion.txt"), texto, "utf8")
  writeFileSync(join(dir, "aprobacion.pdf"), await generarPdf(caso, texto, hash, a.data.fecha))
  return ok({ ruta: `out/${caso}/aprobacion.txt`, ruta_pdf: `out/${caso}/aprobacion.pdf`, sha256: hash })
}
