// Interfaz del sistema SAP (PRD 7.4). Las herramientas dependen solo de esto:
// cambiar el mock por OData/BAPI no toca la lógica del agente.
import type { OrdenCompra } from "../dominio/tipos.ts"

export interface SapAdapter {
  consultarProveedor(nit: string): Promise<{ codigo_sap: string; activo: boolean } | null>
  crearOrden(orden: OrdenCompra): Promise<{ numero_oc: string; fecha: string }>
  /** `fecha` es una ampliación compatible del contrato del PRD: la usa la respuesta idempotente. */
  buscarOrdenPorReferencia(solicitud_id: string): Promise<{ numero_oc: string; fecha?: string } | null>
}
