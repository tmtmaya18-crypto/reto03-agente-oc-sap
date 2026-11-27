# evidencia-aprobacion Specification

## Purpose

Dejar el correo de aprobación del líder como evidencia auditable adjunta a la OC, en texto (P0) y PDF (P1), con un hash que permite demostrar que no se alteró.

## Requirements

### Requirement: Evidencia en texto con hash
La herramienta `oc_generar_evidencia` SHALL recibir `{ caso }` y escribir `out/<caso>/aprobacion.txt` con los encabezados (de, para, fecha, asunto), una línea en blanco y el cuerpo. SHALL devolver `{ ok: true, data: { ruta, ruta_pdf, sha256 } }`, donde `sha256` es el hash hexadecimal del contenido exacto de `aprobacion.txt`. Las rutas SHALL ser relativas a la raíz del proyecto.

#### Scenario: Evidencia de sol-001
- **WHEN** se genera la evidencia de `sol-001`
- **THEN** existe `out/sol-001/aprobacion.txt` con `De: mlopez@periferia-ficticia.com` y `sha256` corresponde a su contenido

#### Scenario: Determinismo
- **WHEN** se genera dos veces la evidencia del mismo caso
- **THEN** el `sha256` es idéntico

### Requirement: Evidencia en PDF
La herramienta SHALL escribir además `out/<caso>/aprobacion.pdf` con el mismo contenido que el texto, incluido el `sha256` del texto. Los caracteres en español (tildes, ñ) SHALL verse correctamente.

#### Scenario: PDF generado
- **WHEN** se genera la evidencia de `sol-004`
- **THEN** existe `out/sol-004/aprobacion.pdf` y es un PDF válido

### Requirement: Sin aprobación
Si el caso no tiene aprobación, la herramienta SHALL devolver `{ ok: false, error }` indicando que falta el correo de aprobación.

#### Scenario: Aprobación ausente
- **WHEN** el caso no tiene `aprobacion.json`
- **THEN** devuelve `ok: false` y no escribe archivos
