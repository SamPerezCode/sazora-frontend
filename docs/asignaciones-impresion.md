# Asignaciones de impresión

En Configuración → Equipos de impresión, la tarjeta «Dónde imprime cada
documento» permite cambiar cada destino por separado. Requiere el permiso
`print.settings.manage` y acceso a la sede seleccionada.

## Contrato y verificación

- Consulta personal: `GET /api/print-configuration?locationId=...`.
- Cambio administrativo: `PUT /api/print-destination-bindings`, con
  `locationId`, `destination` y `printerId`. No se elimina antes la asignación.
- La consulta incluye equipos revocados, impresoras, asignaciones y destinos.
  Una asignación cuyo propietario no esté identificado queda bloqueada hasta
  que el backend proporcione esa información.
- Se ofrecen impresoras activas de equipos autorizados del mismo negocio y
  sede. Una impresora puede atender varios destinos.
- Antes de escribir se vuelve a consultar la asignación. Si cambió, se exige
  una nueva revisión. Después se consulta para comprobar el resultado.
- Si se pierde la respuesta, «Comprobar cambio» solo consulta. No vuelve a
  enviar el PUT automáticamente.

El backend actual no admite comparación y reemplazo atómicos de la asignación
anterior. La comprobación previa reduce conflictos, pero no evita una escritura
concurrente entre el GET y el PUT. No se envía `expectedPrinterId` porque no
forma parte del contrato administrativo.

El registro y la última comunicación no demuestran conexión actual ni modo
automático activo. Esta pantalla no controla el modo automático del agente ni
maneja su credencial.

## Trasladar Caja, Cocina F11 y Barra Castellana

1. Pausa la impresión desde las aplicaciones de los agentes involucrados.
2. Selecciona la sede y revisa el equipo y la impresora actuales de cada destino.
3. Para Caja, elige la impresora del equipo nuevo, pulsa «Revisar cambio» y
   comprueba «Antes» y «Después». Confirma el cambio.
4. Repite por separado para Cocina F11 y Barra Castellana, si existen como
   destinos de esa sede. Puedes elegir la misma impresora en los tres.
5. Espera la confirmación de cada cambio. Un fallo en uno no revierte los otros.
6. En el agente nuevo, pulsa «Actualizar destinos». Si conserva un conflicto
   anterior, pulsa «Descartar selección y revisar» y vuelve a actualizar.
   Comprueba las asignaciones antes de activar la impresión.

Solo los trabajos nuevos usan la nueva asignación. Los documentos ya creados
mantienen su trabajo y equipo originales: requieren revisión separada. Este
flujo no los reasigna, reimprime ni crea disparadores; tampoco modifica ventas,
pagos, pedidos, perfiles de impresora o documentos PDF.

## Validación automatizada

`tests/printing-destination-bindings.test.tsx` cubre contratos de Caja y áreas,
equipos revocados, permisos, destinos compartidos, cambios concurrentes,
respuestas perdidas, comprobación sin reenvío, fallos independientes y estados
del panel. Las pruebas usan mocks; no imprimen ni cambian asignaciones reales.
