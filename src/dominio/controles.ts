// HU-2: reglas de control RC1–RC10 (PRD 7.3). Funciones puras: paquete + maestros → resultado.
// Cada regla deja un estado explícito para que el agente no tenga que deducir nada.
import { buscarCentro, buscarProveedor, type ProveedorEncontrado } from "./maestros.ts"
import type { CentroCosto, Maestros, Paquete, Proveedor, Unidad } from "./tipos.ts"

export type EstadoRegla = "pasa" | "bloquea" | "confirma" | "no_aplica"
export type TipoRegla = "bloqueo" | "confirmacion" | "derivado"

export type Regla = { codigo: string; tipo: TipoRegla; estado: EstadoRegla; detalle: string }
export type Bloqueo = { codigo: string; detalle: string; accion_sugerida: string }
export type Confirmacion = { codigo: string; detalle: string; valores?: Record<string, string | number> }
export type Derivado = { valor: string; origen: string; detalle: string }
export type AprobadorSuficiente = { email: string; nombre: string | null; tope: number }

export type Validacion = {
  apta: boolean
  bloqueos: Bloqueo[]
  confirmaciones: Confirmacion[]
  derivados: Record<string, Derivado>
  retroactiva: boolean
  reglas: Regla[]
  aprobadores_suficientes: AprobadorSuficiente[]
}

/** Contexto resuelto durante la validación; lo reutiliza el payload para no buscar dos veces. */
export type Contexto = { proveedor: Proveedor | null; centro: CentroCosto | null }

export const TOLERANCIA_COTIZACION = 0.02
export const LARGO_DESCRIPCION = 40

const pesos = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 })
export const formatoMoneda = (n: number, moneda = "COP") => `${moneda} ${pesos.format(n)}`
const dia = (fecha: string) => fecha.slice(0, 10)

/** Recorta a `max` caracteres sin partir palabras. Si la primera palabra ya no cabe, corta en seco. */
export function recortarDescripcion(texto: string, max = LARGO_DESCRIPCION): string {
  const limpio = texto.replace(/\s+/g, " ").trim()
  if (limpio.length <= max) return limpio
  let salida = ""
  for (const palabra of limpio.split(" ")) {
    const candidato = salida ? `${salida} ${palabra}` : palabra
    if (candidato.length > max) break
    salida = candidato
  }
  let corta = (salida || limpio.slice(0, max)).replace(/[\s,;:.-]+$/, "")
  // Un texto breve que termina en "de" o "para la" se lee cortado: se quitan esos conectores finales
  while (CONECTORES.test(corta) && corta.includes(" ")) corta = corta.replace(CONECTORES, "").replace(/[\s,;:.-]+$/, "")
  return corta
}
const CONECTORES = /\s+(de|del|la|las|el|los|para|con|y|e|o|u|a|en|por|sin)$/i

/** H si el ítem se cotiza por hora, MES si es un servicio mensual, UN en otro caso. */
export function derivarUnidad(texto: string): Unidad {
  if (/^\s*horas?\b/i.test(texto) || /\bpor hora\b/i.test(texto)) return "H"
  if (/\bmensual(idad)?\b/i.test(texto) || /\bpor mes\b/i.test(texto)) return "MES"
  return "UN"
}

type Acumulado = Validacion & { contexto: Contexto }

function nuevo(): Acumulado {
  return {
    apta: true,
    bloqueos: [],
    confirmaciones: [],
    derivados: {},
    retroactiva: false,
    reglas: [],
    aprobadores_suficientes: [],
    contexto: { proveedor: null, centro: null },
  }
}

function regla(a: Acumulado, codigo: string, tipo: TipoRegla, estado: EstadoRegla, detalle: string) {
  a.reglas.push({ codigo, tipo, estado, detalle })
}

function bloquear(a: Acumulado, codigo: string, detalle: string, accion_sugerida: string) {
  regla(a, codigo, "bloqueo", "bloquea", detalle)
  a.bloqueos.push({ codigo, detalle, accion_sugerida })
}

function confirmar(a: Acumulado, codigo: string, detalle: string, valores?: Record<string, string | number>) {
  regla(a, codigo, "confirmacion", "confirma", detalle)
  a.confirmaciones.push(valores ? { codigo, detalle, valores } : { codigo, detalle })
}

// ── Reglas ───────────────────────────────────────────────────────────────────

function rc1Proveedor(a: Acumulado, p: Paquete, m: Maestros): ProveedorEncontrado | null {
  const s = p.solicitud
  const encontrado = buscarProveedor(m, { nit: s.proveedor_nit, nombre: s.proveedor_nombre })
  const ident = s.proveedor_nit ? `${s.proveedor_nombre} (NIT ${s.proveedor_nit})` : s.proveedor_nombre
  if (!encontrado) {
    bloquear(
      a,
      "RC1",
      `El proveedor ${ident} no existe en el maestro de proveedores.`,
      "Solicitar a datos maestros la creación del proveedor en SAP (RUT y certificación bancaria) o confirmar con el solicitante el NIT correcto.",
    )
    return null
  }
  const prov = encontrado.proveedor
  if (!prov.activo) {
    bloquear(
      a,
      "RC1",
      `El proveedor ${prov.nombre} (código ${prov.codigo_sap}) está inactivo.`,
      "Solicitar la reactivación del proveedor en SAP o pedir al solicitante una cotización de un proveedor activo.",
    )
    return encontrado
  }
  const por = encontrado.por === "nit" ? "por NIT" : "por nombre (la solicitud no trae NIT)"
  regla(a, "RC1", "bloqueo", "pasa", `Proveedor ${prov.nombre} encontrado ${por}, código SAP ${prov.codigo_sap}, activo.`)
  if (encontrado.por === "nombre") {
    a.derivados.proveedor_nit = {
      valor: prov.nit,
      origen: "maestro.proveedores",
      detalle: "La solicitud no trae NIT; se tomó del maestro al encontrar el proveedor por nombre.",
    }
  }
  return encontrado
}

function suficientes(centro: CentroCosto | null, valor: number): AprobadorSuficiente[] {
  return (centro?.aprobadores ?? [])
    .filter((x) => x.tope >= valor)
    .map((x) => ({ email: x.email, nombre: x.nombre ?? null, tope: x.tope }))
}

function accionAprobador(centro: CentroCosto | null, valor: number, lista: AprobadorSuficiente[]): string {
  if (!centro) return "Corregir el centro de costo en la solicitud para poder verificar al aprobador."
  if (lista.length > 0) {
    const quienes = lista.map((x) => `${x.nombre ?? x.email} <${x.email}> (tope ${formatoMoneda(x.tope)})`).join(", ")
    return `Pedir la aprobación a: ${quienes}.`
  }
  const max = [...centro.aprobadores].sort((x, y) => y.tope - x.tope)[0]
  const maximo = max ? ` El tope más alto es ${formatoMoneda(max.tope)} (${max.nombre ?? max.email}).` : ""
  return (
    `Ningún aprobador de ${centro.centro_costo} tiene tope para ${formatoMoneda(valor)}.${maximo} ` +
    "Escalar a un nivel de aprobación superior, o confirmar con el solicitante si el gasto corresponde a otro centro de costo."
  )
}

function rc2rc3Aprobador(a: Acumulado, p: Paquete, centro: CentroCosto | null) {
  const s = p.solicitud
  const ap = p.aprobacion
  const lista = suficientes(centro, s.valor_total)
  a.aprobadores_suficientes = lista
  const accion = accionAprobador(centro, s.valor_total, lista)

  // RC2: existe, dice "Aprobado" y viene de un aprobador del centro
  const aprobadorDelCentro = centro && ap ? centro.aprobadores.find((x) => x.email.toLowerCase() === ap.de.toLowerCase()) : undefined
  if (!ap) {
    bloquear(a, "RC2", "No hay correo de aprobación en el paquete.", `Pedir al solicitante el correo de aprobación. ${accion}`)
  } else if (!ap.aprobado) {
    bloquear(a, "RC2", `El correo de ${ap.de} no contiene la palabra "Aprobado".`, "Pedir al líder una aprobación explícita por correo.")
  } else if (!centro) {
    bloquear(a, "RC2", `El centro de costo ${s.centro_costo} no existe; no se puede verificar al aprobador.`, accion)
  } else if (!aprobadorDelCentro) {
    const validos = centro.aprobadores.map((x) => x.email).join(", ")
    bloquear(a, "RC2", `${ap.de} no es aprobador de ${centro.centro_costo} (aprobadores: ${validos}).`, accion)
  } else {
    regla(a, "RC2", "bloqueo", "pasa", `Aprobado por ${ap.de}, aprobador de ${centro.centro_costo}.`)
  }

  // RC3: valor ≤ tope del aprobador en ese centro (0 si no es aprobador del centro)
  if (!ap) {
    regla(a, "RC3", "bloqueo", "no_aplica", "Sin aprobación no hay tope que verificar (ver RC2).")
    return
  }
  const tope = aprobadorDelCentro?.tope ?? 0
  const razonTope = aprobadorDelCentro ? "" : " (tope 0: no es aprobador del centro)"
  if (s.valor_total > tope) {
    bloquear(
      a,
      "RC3",
      `El valor ${formatoMoneda(s.valor_total, s.moneda)} supera el tope de ${ap.de} en ${s.centro_costo}: ${formatoMoneda(tope)}${razonTope}.`,
      accion,
    )
  } else {
    regla(a, "RC3", "bloqueo", "pasa", `${formatoMoneda(s.valor_total, s.moneda)} dentro del tope de ${ap.de} (${formatoMoneda(tope)}).`)
  }
}

function rc4Subarea(a: Acumulado, p: Paquete, centro: CentroCosto | null) {
  const s = p.solicitud
  if (!centro) {
    bloquear(a, "RC4", `El centro de costo ${s.centro_costo} no existe.`, "Corregir el centro de costo con el solicitante.")
  } else if (!centro.subareas.includes(s.subarea)) {
    bloquear(
      a,
      "RC4",
      `La subárea ${s.subarea} no pertenece a ${centro.centro_costo} (subáreas: ${centro.subareas.join(", ")}).`,
      "Corregir la subárea con el solicitante.",
    )
  } else {
    regla(a, "RC4", "bloqueo", "pasa", `${s.subarea} pertenece a ${centro.centro_costo}.`)
  }
}

function rc5Cotizacion(a: Acumulado, p: Paquete) {
  const s = p.solicitud
  const c = p.cotizacion
  if (!c) {
    confirmar(a, "RC5", "No hay cotización para contrastar el valor de la solicitud.", { solicitud: s.valor_total })
    return
  }
  const diferencia = s.valor_total > 0 ? Math.abs(c.total - s.valor_total) / s.valor_total : 1
  const pct = Math.round(diferencia * 1000) / 10
  if (diferencia > TOLERANCIA_COTIZACION) {
    confirmar(
      a,
      "RC5",
      `La cotización (${formatoMoneda(c.total, c.moneda)}) difiere ${pct} % de la solicitud (${formatoMoneda(s.valor_total, s.moneda)}); el máximo es 2 %.`,
      { solicitud: s.valor_total, cotizacion: c.total, diferencia_pct: pct },
    )
  } else {
    regla(a, "RC5", "confirmacion", "pasa", `Cotización y solicitud coinciden (diferencia ${pct} %).`)
  }
}

function rc6rc7Derivados(a: Acumulado, p: Paquete, proveedor: Proveedor | null, m: Maestros) {
  const s = p.solicitud
  // RC6: IVA ausente → se deriva del proveedor y se pide confirmación
  if (s.indicador_iva) {
    regla(a, "RC6", "confirmacion", "pasa", `Indicador de IVA ${s.indicador_iva} informado en la solicitud.`)
  } else if (!proveedor) {
    regla(a, "RC6", "confirmacion", "no_aplica", "Falta el indicador de IVA y no hay proveedor válido del cual derivarlo (ver RC1).")
  } else {
    const codigo = proveedor.indicador_iva_default
    const desc = m.indicadoresIva.find((x) => x.codigo === codigo)?.descripcion ?? "sin descripción en el maestro"
    a.derivados.indicador_iva = {
      valor: codigo,
      origen: "maestro.proveedores",
      detalle: `La solicitud no trae IVA; se usó el default del proveedor: ${codigo} (${desc}).`,
    }
    const nombre = proveedor.nombre.replace(/\.$/, "")
    confirmar(a, "RC6", `La solicitud no trae indicador de IVA; se propone ${codigo} (${desc}), default de ${nombre}.`, {
      indicador_iva_derivado: codigo,
    })
  }
  // RC7: condiciones de pago ausentes → se derivan y solo se informa
  if (s.condiciones_pago) {
    regla(a, "RC7", "derivado", "pasa", `Condiciones de pago ${s.condiciones_pago} informadas en la solicitud.`)
  } else if (!proveedor) {
    regla(a, "RC7", "derivado", "no_aplica", "Faltan las condiciones de pago y no hay proveedor válido del cual derivarlas (ver RC1).")
  } else {
    const codigo = proveedor.condiciones_pago_default
    const desc = m.condicionesPago.find((x) => x.codigo === codigo)?.descripcion ?? "sin descripción en el maestro"
    a.derivados.condiciones_pago = {
      valor: codigo,
      origen: "maestro.proveedores",
      detalle: `La solicitud no trae condiciones de pago; se usó el default del proveedor: ${codigo} (${desc}).`,
    }
    regla(a, "RC7", "derivado", "pasa", `Condiciones de pago derivadas del proveedor: ${codigo} (${desc}). Solo se informa.`)
  }
}

function rc8Retroactiva(a: Acumulado, p: Paquete) {
  const f = p.factura
  const fs = p.solicitud.fecha_solicitud
  if (!f) {
    regla(a, "RC8", "confirmacion", "no_aplica", "No hay factura en el paquete.")
  } else if (dia(f.fecha) < dia(fs)) {
    a.retroactiva = true
    confirmar(a, "RC8", `OC retroactiva: la factura ${f.numero} (${dia(f.fecha)}) es anterior a la solicitud (${dia(fs)}).`, {
      fecha_factura: dia(f.fecha),
      fecha_solicitud: dia(fs),
    })
  } else {
    regla(a, "RC8", "confirmacion", "pasa", `La factura ${f.numero} es posterior o igual a la solicitud.`)
  }
}

function rc9FechaAprobacion(a: Acumulado, p: Paquete) {
  const ap = p.aprobacion
  const fs = dia(p.solicitud.fecha_solicitud)
  if (!ap) {
    regla(a, "RC9", "confirmacion", "no_aplica", "Sin aprobación (ver RC2).")
  } else if (dia(ap.fecha) < fs) {
    confirmar(a, "RC9", `La aprobación (${dia(ap.fecha)}) es anterior a la fecha de solicitud (${fs}).`, {
      fecha_aprobacion: dia(ap.fecha),
      fecha_solicitud: fs,
    })
  } else {
    regla(a, "RC9", "confirmacion", "pasa", `Aprobación del ${dia(ap.fecha)}, igual o posterior a la solicitud (${fs}).`)
  }
}

function rc10Aritmetica(a: Acumulado, p: Paquete) {
  const s = p.solicitud
  const calculado = s.cantidad * s.valor_unitario
  if (Math.abs(calculado - s.valor_total) > 1) {
    bloquear(
      a,
      "RC10",
      `${s.cantidad} × ${formatoMoneda(s.valor_unitario, s.moneda)} = ${formatoMoneda(calculado, s.moneda)}, distinto del total ${formatoMoneda(s.valor_total, s.moneda)}.`,
      "Pedir al solicitante que corrija cantidad, valor unitario o valor total.",
    )
  } else {
    regla(a, "RC10", "bloqueo", "pasa", `${s.cantidad} × ${formatoMoneda(s.valor_unitario, s.moneda)} = ${formatoMoneda(s.valor_total, s.moneda)}.`)
  }
}

function derivadosDePosicion(a: Acumulado, p: Paquete) {
  const s = p.solicitud
  const corta = recortarDescripcion(s.descripcion)
  if (corta !== s.descripcion.trim()) {
    a.derivados.descripcion = {
      valor: corta,
      origen: "derivado",
      detalle: `Texto breve de SAP limitado a ${LARGO_DESCRIPCION} caracteres. Original: "${s.descripcion}".`,
    }
  }
  const fuente = p.cotizacion?.items[0]?.descripcion
  const unidad = derivarUnidad(fuente ?? s.descripcion)
  a.derivados.unidad = {
    valor: unidad,
    origen: "derivado",
    detalle: `Unidad ${unidad} deducida del ${fuente ? `ítem de la cotización "${fuente}"` : "texto de la solicitud"}.`,
  }
}

/** Aplica RC1–RC10 en orden y devuelve el resultado con el contexto resuelto. */
export function evaluar(p: Paquete, m: Maestros): Validacion & { contexto: Contexto } {
  const a = nuevo()
  const encontrado = rc1Proveedor(a, p, m)
  const proveedorValido = encontrado?.proveedor.activo ? encontrado.proveedor : null
  const centro = buscarCentro(m, p.solicitud.centro_costo)
  rc2rc3Aprobador(a, p, centro)
  rc4Subarea(a, p, centro)
  rc5Cotizacion(a, p)
  rc6rc7Derivados(a, p, proveedorValido, m)
  rc8Retroactiva(a, p)
  rc9FechaAprobacion(a, p)
  rc10Aritmetica(a, p)
  derivadosDePosicion(a, p)

  // Orden RC1..RC10 (RC2 y RC3 se evalúan juntos)
  a.reglas.sort((x, y) => Number(x.codigo.slice(2)) - Number(y.codigo.slice(2)))
  a.apta = a.bloqueos.length === 0
  a.contexto = { proveedor: encontrado?.proveedor ?? null, centro }
  return a
}
