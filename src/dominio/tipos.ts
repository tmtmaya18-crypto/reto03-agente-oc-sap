// Esquemas zod del dominio: lo que viene en fixtures (entrada) y la OrdenCompra (salida, PRD 7.4).
// Validar en el borde convierte un archivo malformado en un error legible en vez de un fallo raro después.
import { z } from "zod"

/** Resultado estándar de toda operación que puede fallar: nunca se lanza, se devuelve. */
export type Resultado<T> = { ok: true; data: T } | { ok: false; error: string }

export const ok = <T>(data: T): Resultado<T> => ({ ok: true, data })
export const fallo = <T = never>(error: string): Resultado<T> => ({ ok: false, error })

// ── Fixtures de cada caso ────────────────────────────────────────────────────

const fechaDia = z.string().regex(/^\d{4}-\d{2}-\d{2}/, "debe ser una fecha AAAA-MM-DD")

export const CorreoSchema = z.object({
  id: z.string(),
  de: z.string(),
  asunto: z.string(),
  fecha: fechaDia,
  cuerpo: z.string().optional(),
  adjuntos: z.array(z.string()).optional(),
})

export const SolicitudSchema = z.object({
  solicitud_id: z.string().min(1),
  solicitante: z.string(),
  proveedor_nombre: z.string().min(1),
  proveedor_nit: z.string().optional(),
  descripcion: z.string().min(1),
  centro_costo: z.string().min(1),
  subarea: z.string().min(1),
  cantidad: z.number({ error: "cantidad debe ser numérica" }),
  valor_unitario: z.number({ error: "valor_unitario debe ser numérico" }),
  valor_total: z.number({ error: "valor_total debe ser numérico" }),
  moneda: z.string().min(1),
  indicador_iva: z.string().optional(),
  condiciones_pago: z.string().optional(),
  fecha_solicitud: fechaDia,
})
export type Solicitud = z.infer<typeof SolicitudSchema>

export const AprobacionArchivoSchema = z.object({
  de: z.string(),
  para: z.string(),
  cc: z.array(z.string()).optional(),
  fecha: fechaDia,
  asunto: z.string(),
  cuerpo: z.string(),
})
export type AprobacionArchivo = z.infer<typeof AprobacionArchivoSchema>

// ── Paquete normalizado (PRD 7.2) ────────────────────────────────────────────
// Se agregan `referencia`, `fecha` e `items` a la cotización: los necesita el payload
// (cotizacion_ref) y la unidad de medida. Es un superconjunto de 7.2, no un cambio.

export type ItemCotizacion = { descripcion: string; cantidad: number | null; precio_unitario: number | null }

export type Cotizacion = {
  proveedor: string
  nit: string | null
  total: number
  moneda: string
  validez_hasta: string | null
  texto: string
  referencia: string | null
  fecha: string | null
  items: ItemCotizacion[]
}

export type Paquete = {
  correo: { id: string; de: string; asunto: string; fecha: string }
  solicitud: Solicitud
  cotizacion: Cotizacion | null
  aprobacion: { de: string; fecha: string; aprobado: boolean; texto: string } | null
  factura: { numero: string; fecha: string; total: number } | null
  faltantes: string[]
}

// ── Maestros ─────────────────────────────────────────────────────────────────

export const ProveedorSchema = z.object({
  codigo_sap: z.string(),
  nit: z.string(),
  nombre: z.string(),
  condiciones_pago_default: z.string(),
  indicador_iva_default: z.string(),
  activo: z.boolean(),
})
export type Proveedor = z.infer<typeof ProveedorSchema>

export const CentroCostoSchema = z.object({
  centro_costo: z.string(),
  nombre: z.string().optional(),
  subareas: z.array(z.string()),
  aprobadores: z.array(z.object({ email: z.string(), nombre: z.string().optional(), tope: z.number() })),
})
export type CentroCosto = z.infer<typeof CentroCostoSchema>

export const IndicadorIvaSchema = z.object({ codigo: z.string(), descripcion: z.string(), tasa: z.number() })
export const CondicionPagoSchema = z.object({ codigo: z.string(), descripcion: z.string(), dias: z.number() })

export type Maestros = {
  proveedores: Proveedor[]
  centros: CentroCosto[]
  indicadoresIva: z.infer<typeof IndicadorIvaSchema>[]
  condicionesPago: z.infer<typeof CondicionPagoSchema>[]
}

// ── Orden de compra (PRD 7.4) ────────────────────────────────────────────────

export const UnidadSchema = z.enum(["UN", "H", "MES"])
export type Unidad = z.infer<typeof UnidadSchema>

export const OrdenCompraSchema = z.object({
  referencia: z.object({
    solicitud_id: z.string(),
    correo_id: z.string(),
    cotizacion_ref: z.string().nullable(),
  }),
  sociedad: z.literal("1000"),
  organizacion_compras: z.literal("1000"),
  proveedor: z.object({ codigo_sap: z.string(), nit: z.string(), nombre: z.string() }),
  moneda: z.enum(["COP", "USD"]),
  condiciones_pago: z.string(),
  aprobador: z.object({
    email: z.string(),
    fecha_aprobacion: z.string(),
    evidencia_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  posiciones: z
    .array(
      z.object({
        numero: z.number().int().positive(),
        descripcion: z.string().max(40),
        cantidad: z.number().positive(),
        unidad: UnidadSchema,
        precio_unitario: z.number().nonnegative(),
        centro_costo: z.string(),
        subarea: z.string(),
        indicador_iva: z.string(),
      }),
    )
    .min(1),
  excepciones: z.array(z.object({ codigo: z.string(), detalle: z.string(), confirmado_por: z.string().nullable() })),
})
export type OrdenCompra = z.infer<typeof OrdenCompraSchema>

/** Convierte un error de zod en una frase legible: "campo: mensaje; campo: mensaje". */
export function describirErrorZod(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`).join("; ")
}
