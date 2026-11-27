# lectura-paquete Specification

## Purpose

Leer el paquete de una solicitud de compra desde `fixtures/reto-03/solicitudes/<caso>/` y entregarlo normalizado (PRD 7.2), para que el resto del flujo trabaje con un único objeto confiable.

## Requirements

### Requirement: Leer y normalizar el paquete del caso
La herramienta `oc_leer_paquete` SHALL recibir `{ caso }` y devolver `{ ok: true, data }`, donde `data` es `{ correo, solicitud, cotizacion, aprobacion, factura, faltantes[] }` con la forma de PRD 7.2. La cotización SHALL extraerse del texto: proveedor, NIT sin puntos ni dígito de verificación, total, moneda, validez y texto completo. La aprobación SHALL marcar `aprobado = true` solo si el cuerpo contiene la palabra "Aprobado" (sin distinguir mayúsculas). La factura SHALL extraerse con número, fecha de emisión y total.

#### Scenario: Caso completo
- **WHEN** se llama `oc_leer_paquete` con `caso = "sol-001"`
- **THEN** devuelve `ok: true`, la solicitud `SOL-2026-001`, una cotización con `nit = "900555111"` y `total = 11400000`, una aprobación de `mlopez@periferia-ficticia.com` con `aprobado = true`, y `factura = null`

#### Scenario: Caso con factura
- **WHEN** se llama `oc_leer_paquete` con `caso = "sol-005"`
- **THEN** `factura` es `{ numero: "FC-88231", fecha: "2026-08-10", total: 3200000 }`

#### Scenario: Solicitud con campos opcionales ausentes
- **WHEN** se llama `oc_leer_paquete` con `caso = "sol-006"`
- **THEN** la solicitud no trae `proveedor_nit`, `indicador_iva` ni `condiciones_pago` y la herramienta no los inventa

### Requirement: Adjuntos ausentes como null
Un adjunto ausente (cotización, aprobación o factura) SHALL reportarse como `null` y su nombre SHALL listarse en `faltantes[]`. La herramienta MUST NOT lanzar una excepción por un adjunto faltante. La ausencia de factura SHALL considerarse normal y no se lista como faltante.

#### Scenario: Falta la cotización
- **WHEN** el caso no tiene `cotizacion.txt`
- **THEN** devuelve `ok: true` con `cotizacion = null` y `faltantes` incluye `"cotizacion"`

### Requirement: Errores legibles
Si el caso no existe, si falta `solicitud.json` o `correo.json`, si un JSON está malformado o si un monto no es numérico, la herramienta SHALL devolver `{ ok: false, error }` con un mensaje en español que indique qué falta y qué pedir al solicitante. Los nombres de caso con separadores de ruta o `..` SHALL rechazarse.

#### Scenario: Caso inexistente
- **WHEN** se llama con `caso = "sol-999"`
- **THEN** devuelve `ok: false` con un error que menciona que el caso no existe

#### Scenario: Intento de salir de la carpeta de fixtures
- **WHEN** se llama con `caso = "../maestros"`
- **THEN** devuelve `ok: false` y no lee ningún archivo fuera de `fixtures/reto-03/solicitudes/`
