---
name: ordenes-compra
description: Conocimiento del proceso de órdenes de compra en SAP de Periferia — actores, reglas de control RC1–RC10, qué pedir ante cada bloqueo, OC retroactivas y datos de la OC (sociedad, IVA, condiciones de pago, texto breve).
---

# Conocimiento del proceso: órdenes de compra en SAP

## El proceso

Cada compra llega a administración por correo con tres piezas: la **solicitud** (Excel), la **cotización** del proveedor y el **correo de aprobación** del líder. A veces llega también la **factura**. La analista administrativa crea la orden de compra (OC) en SAP y adjunta el correo de aprobación como evidencia en PDF.

| Actor | Rol |
|---|---|
| Solicitante | Necesita la compra y envía el paquete. No usa el agente. |
| Líder aprobador | Aprueba el gasto respondiendo "Aprobado". No usa el agente. |
| Analista administrativa | Conversa con el agente, revisa y confirma excepciones. |
| Contabilidad / Auditoría | Consume `out/control.csv`. |

Los casos están en `fixtures/reto-03/solicitudes/<caso>/` (por ejemplo `sol-001`). La solicitud trae un identificador propio (por ejemplo `SOL-2026-001`).

## Tres tipos de resultado

- **Bloqueo**: la OC no se puede crear. Se explica la razón y la acción sugerida, y se devuelve al humano. Nunca se "arregla" un bloqueo.
- **Confirmación**: la OC se puede crear solo si la analista lo confirma explícitamente, después de ver los valores en conflicto.
- **Derivado**: un valor que faltaba y se completó desde los maestros. Siempre se informa.

## Reglas de control

| Regla | Qué verifica | Tipo | Qué pedir o hacer |
|---|---|---|---|
| RC1 | El proveedor existe en el maestro (por NIT; sin NIT, por nombre) y está activo. | Bloqueo | Pedir a datos maestros que cree o reactive el proveedor, o confirmar el NIT con el solicitante. |
| RC2 | La aprobación existe, dice "Aprobado" y la envía un aprobador del centro de costo. | Bloqueo | Pedir la aprobación a un aprobador del centro con tope suficiente. |
| RC3 | El valor total no supera el tope del aprobador en ese centro. Si quien aprobó no es aprobador del centro, su tope es 0. | Bloqueo | Recomendar solo aprobadores cuyo tope alcance el valor. Si ninguno alcanza, escalar. Nunca recomendar a alguien sin tope suficiente. |
| RC4 | La subárea pertenece al centro de costo. | Bloqueo | Corregir centro o subárea con el solicitante. |
| RC5 | La cotización difiere 2 % o menos de la solicitud. Sin cotización también se confirma. | Confirmación | Mostrar los dos valores y la diferencia. |
| RC6 | Si falta el indicador de IVA, se usa el del proveedor. | Confirmación + derivado | Mostrar el código propuesto y su tasa. |
| RC7 | Si faltan las condiciones de pago, se usan las del proveedor. | Derivado | Solo informar. |
| RC8 | La factura es anterior a la solicitud: OC retroactiva. | Confirmación | Informar que queda marcada `retroactiva = true` para medición. |
| RC9 | La aprobación es del mismo día de la solicitud o posterior (solo se compara el día). | Confirmación | Mostrar ambas fechas. |
| RC10 | Cantidad × valor unitario = valor total (±1). | Bloqueo | Pedir al solicitante que corrija los valores. |

## OC retroactivas

Una OC es retroactiva cuando la factura llegó antes de la solicitud: la compra ya ocurrió y se saltó la cotización. Hoy no se rechaza, pero se mide. La dirección quiere saber qué porcentaje de OC son retroactivas, por eso cada una queda marcada en `control.csv`. La política de tolerarlas o rechazarlas no la decide el agente.

## Datos de la orden en SAP

- **Sociedad** y **organización de compras**: siempre `1000`.
- **Texto breve** de la posición: máximo 40 caracteres. Si la descripción es más larga, se recorta sin partir palabras y se informa.
- **Unidad**: `H` (horas), `MES` (servicio mensual) o `UN` (unidades). Una licencia con vigencia de 12 meses es `UN`.
- **Indicadores de IVA**: `C0` excluido, `C1` IVA 19 %, `C2` IVA 5 %.
- **Condiciones de pago**: `Z000` inmediato, `Z015` 15 días, `Z030` 30 días, `Z060` 60 días.
- **Evidencia**: el correo de aprobación como `aprobacion.txt` y `aprobacion.pdf`, con un hash sha256 que se guarda en la OC.
- **Fecha de la OC**: es la fecha en que se crea en SAP (hoy). Es normal que sea posterior a la solicitud y a la aprobación; no es una inconsistencia.
- **Numeración**: secuencial desde `4500000001`. Crear dos veces la misma solicitud devuelve la OC existente (idempotencia).

## Qué decir cuando algo falla

- Paquete incompleto (falta cotización o aprobación): indicar qué falta y pedírselo al solicitante.
- Archivo dañado o monto no numérico: indicar el archivo y el campo, y pedir al solicitante que lo corrija.
- Caso inexistente: pedir el nombre correcto de la carpeta del caso.
