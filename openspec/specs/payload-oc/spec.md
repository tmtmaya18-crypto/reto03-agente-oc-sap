# payload-oc Specification

## Purpose

Construir la orden de compra exactamente como quedaría en SAP (PRD 7.4) y dejar registrado de dónde salió cada valor, para que la analista la revise en un vistazo y auditoría pueda rastrearla.

## Requirements

### Requirement: Payload OrdenCompra válido
La herramienta `oc_construir_payload` SHALL recibir `{ caso, paquete?, derivados? }` y devolver `{ ok: true, data: { orden, ruta_trazabilidad } }`, donde `orden` cumple el esquema `OrdenCompra` de PRD 7.4 validado con `zod`. Los valores fijos son `sociedad = "1000"` y `organizacion_compras = "1000"`. La orden tiene una posición `numero = 10`, `precio_unitario = valor_unitario` y la descripción recortada a 40 caracteres como máximo. Si el caso tiene bloqueos, la herramienta SHALL devolver `{ ok: false, error }` con los bloqueos, sin construir orden.

#### Scenario: Payload de sol-004
- **WHEN** se construye el payload de `sol-004`
- **THEN** la orden tiene proveedor `100310`, moneda `COP`, condiciones `Z000`, posición 10 con cantidad 100, precio 250000, unidad `H`, centro `CC-1010`, subárea `Desarrollo`, IVA `C1`, y `excepciones` incluye RC5 con `confirmado_por = null`

#### Scenario: Caso bloqueado
- **WHEN** se construye el payload de `sol-002`
- **THEN** devuelve `ok: false` con el bloqueo RC1

### Requirement: Valores recalculados desde la fuente
El payload SHALL construirse releyendo el caso y los maestros desde disco y recalculando los derivados. Los argumentos `paquete` y `derivados` enviados por el modelo MUST NOT alterar ningún valor de la orden.

#### Scenario: Derivados manipulados
- **WHEN** se llama con `caso = "sol-006"` y `derivados.indicador_iva = "C0"`
- **THEN** la posición queda con `indicador_iva = "C1"` (derivado del proveedor)

### Requirement: Unidad de medida derivada
La unidad SHALL ser `H` cuando el ítem de la cotización se cotiza por hora, `MES` cuando se cotiza por mes de servicio y `UN` en cualquier otro caso. La unidad SHALL registrarse como derivado.

#### Scenario: Licencias anuales
- **WHEN** se construye el payload de `sol-001` (licencias con vigencia de 12 meses)
- **THEN** la unidad es `UN`

### Requirement: Evidencia en el aprobador
`aprobador` SHALL contener el email y la fecha de la aprobación y el `evidencia_sha256` del contenido de la evidencia de aprobación del caso (el mismo hash que reporta `oc_generar_evidencia`).

#### Scenario: Hash consistente
- **WHEN** se construye el payload de `sol-001` y se genera su evidencia
- **THEN** `orden.aprobador.evidencia_sha256` es igual al `sha256` de la evidencia

### Requirement: Trazabilidad por campo
Cada valor del payload SHALL tener una fuente registrada (`solicitud`, `cotizacion`, `aprobacion`, `correo`, `maestro.<nombre>`, `derivado` o `constante`) en `out/<caso>/trazabilidad.json`.

#### Scenario: Trazabilidad de sol-006
- **WHEN** se construye el payload de `sol-006`
- **THEN** `trazabilidad.json` marca `proveedor.nit` como `maestro.proveedores` y el IVA y las condiciones de pago como `derivado`
