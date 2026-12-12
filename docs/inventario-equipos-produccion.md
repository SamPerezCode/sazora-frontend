# Inventario, equipos y costos de producción

Integración del diseño «Sazora-Cambios-inventario-equipos-produccion_v2.pdf» y del contrato de la migración 086. Conserva los componentes, tokens visuales, cliente autenticado y navegación existentes. No cambia ventas, pagos ni impresión.

## Pantallas

- **Inventario → Resumen**: inversión actual, existencias, equipos activos, importes conocidos, valoración incompleta, distribución por tipo/categoría y comparación por ubicación. El período sigue filtrando únicamente compras, producción y actividad.
- **Inventario → Maquinaria y equipos** (`?tab=assets`): listado paginado, filtros, alta, detalle e historial, edición, traslado y baja. Los indicadores corresponden a toda la ubicación, no a los resultados de búsqueda.
- **Inventario → Producción**: otros costos en producción rápida, creación/edición de borradores y finalización de órdenes. Costos reales o estimados del lote completo; asignación por producto y distinción entre costo unitario del lote y promedio de inventario.
- El formulario de producción que se abre desde movimientos incorpora los mismos costos adicionales.

## Contratos y protección de datos

- El resumen usa `investment.byLocation`, no la comparación antigua de existencias. Un importe desconocido permanece `null`; los importes conocidos en cero se muestran como cero. La valoración activa y la exclusión de equipos dados de baja provienen del backend.
- Equipos: `/inventory-assets`, `acquisitionCost`, UUID de idempotencia solo en POST y `version` solo en PUT. La intención de alta se guarda localmente, por negocio y miembro, antes de enviarse. Si se pierde la respuesta se recupera exactamente la misma clave y cuerpo. No se almacena la credencial de sesión en esta intención.
- Una respuesta definitiva de validación, acceso, código duplicado o ubicación no disponible conserva el formulario y permite corregirlo. Una respuesta incierta conserva la solicitud original; un conflicto de clave no genera otra automáticamente.
- Una versión de equipo desactualizada consulta el registro actual y muestra las diferencias. Cargar la nueva versión requiere una acción explícita antes de volver a editar. Los traslados conservan los campos y agregan la nota a las notas existentes. Las bajas conservan el registro y requieren motivo.
- Acceso a equipos controlado mediante `inventory.assets.read` y `inventory.assets.manage`; consultar no exige permisos de administrar artículos. Consultar sus indicadores requiere además `inventory.reports.read`; las ubicaciones requieren `locations.read`.
- Costos: `additionalCosts[{concept,amount,costType,notes}]`, hasta 50 líneas, `ACTUAL`/`ESTIMATED`, cantidades positivas y decimales validados. `[]` reemplaza y elimina los costos anteriores; omitir la lista al completar los conserva. Los formularios envían la lista completa que revisó el usuario.
- Las proyecciones usan aritmética decimal con enteros escalados, siguiendo las utilidades existentes. Cambiar la cantidad de lotes no multiplica los costos adicionales. La distribución exige exactamente 100 %. Los insumos sin costo impiden confirmar; un producto obtenido sin existencias previas puede recibir su primer costo.
- Después de confirmar se muestra `costSummary` persistido. Los históricos sin desglose muestran «Desglose no registrado». El promedio confirmado se consulta en las líneas del movimiento; para órdenes se usa `/inventory-movements/:id` con `inventoryMovementId`.
- La producción rápida y la finalización no generan claves de idempotencia inventadas ni se repiten automáticamente después de una respuesta incierta. Se conserva el bloqueo existente y se exige consultar el resultado antes de una nueva operación.

## Verificación local

```powershell
node node_modules/vitest/vitest.mjs run
npm run build
```

Las pruebas de `tests/inventory-investment-production.test.ts` simulan el cliente HTTP y el almacenamiento. Cubren valores desconocidos/cero, alcance, alta recuperable, permisos de consulta, traslado, baja y conflictos, distribución, estimados, históricos sin desglose, reemplazo de listas y ausencia de reintentos de producción. No crean equipos ni movimientos reales.

## Antes de las pruebas con el servidor

La implementación se contrastó con los contratos del repositorio local del backend. La versión desplegada y la migración 086 deben comprobarse en el entorno de pruebas antes de registrar operaciones reales; esta verificación local no certifica el despliegue remoto.

1. Verificar que el resumen devuelve `investment` y que listar equipos devuelve `assets` y `pagination`.
2. Con datos de prueba, registrar un equipo sin valor, otro con cero y otro con costo conocido. Editar, trasladar, dar de baja y revisar el historial y la inversión de ambas ubicaciones.
3. Probar un usuario con lectura de equipos y ubicaciones, sin gestión: no debe ver acciones de escritura.
4. Producción rápida: agregar gas estimado y revisar el costo total, la distribución y el promedio proyectado. Confirmar una sola vez y contrastar el desglose guardado.
5. Orden por receta: crear borrador con costos, cambiar lotes, editar costos, planificar, iniciar y completar con valores reales. Confirmar que no se duplicaron los costos y que el resultado queda de solo lectura.
6. Probar dos productos con unidades diferentes y distribución 70/30; revisar ambos costos por separado. Probar un insumo sin valorar y un resultado sin existencias previas.
7. Revisar un histórico sin desglose y los diseños en escritorio, tablet y móvil. No se incluyeron controles de demostración del PDF.
