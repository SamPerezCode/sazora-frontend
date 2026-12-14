# Informe de ventas por categoría y producto

En Dashboard e informes → Ventas se conserva el diseño y los controles compartidos. Categoría y Producto usan las opciones históricas del informe, incluidos productos inactivos. Producto permite buscar sin distinguir acentos o mayúsculas. Los resultados cambian al aplicar los filtros; el Excel utiliza los filtros aplicados.

Los listados se alternan entre «Ventas por producto» (selección inicial) e «Historial de ventas». Al ordenar o paginar se mantiene el informe montado, con un aviso de actualización y los listados temporalmente bloqueados. La selección de listado se conserva. Cambiar filtros, sede o sesión oculta los resultados del alcance anterior.

## Contrato consumido

- `GET /api/sales-reports/history`: sesión personal y permiso `sales.reports.read`; fuente `SALES`, fecha `soldAt`, categorías guardadas al vender.
- `GET /api/sales-reports/history/export`: mismos filtros, sin limitar el archivo a las páginas visibles. Maneja el límite de exportación y rechaza respuestas JSON como archivo.
- Productos, historial y líneas del detalle tienen paginación independiente mediante `Pagination`. El orden por unidades o importe se solicita al servidor.
- Las opciones se consultan para el periodo, sede, modalidad, canal y empleado editados. Solo se filtran y deduplican metadatos de opciones en el navegador; los resultados financieros vienen del backend.
- Un producto puede tener varias filas por sus categorías históricas. El detalle de una fila sin categoría incluye todas las categorías de ese producto y lo indica expresamente.
- Abrir pedido utiliza el modal existente `HistoryOrderDetail` en modo de lectura y requiere `orders.read`.
- Los importes mantienen sus strings originales; el redondeo a centavos es exclusivamente visual. Los costos desconocidos siguen siendo `null` y muestran «Sin datos de costo».

## Comprobación manual

1. Consultar un periodo con ventas. Probar solo categoría, solo producto y ambos filtros.
2. Escribir en el buscador de Producto. Cambiar de categoría: un producto compatible se conserva y uno incompatible se limpia.
3. Aplicar filtros y revisar resumen, devoluciones, rentabilidad, ranking, productos e historial.
4. Cambiar la página y cantidad por página de productos e historial por separado. Abrir un producto, paginar sus líneas y abrir un pedido; cerrar los modales conserva el informe.
5. Descargar Excel y comprobar que incluye todos los resultados filtrados, no únicamente la página visible.
6. Comprobar un periodo vacío y un producto con costos desconocidos. Con un usuario limitado a una sede, verificar que no pueda seleccionar otras ubicaciones.

## Validación local

Suite Vitest, TypeScript, ESLint de archivos modificados y compilación de producción. Revisión en Chrome con datos simulados en escritorio, tablet y móvil; sin consultas ni modificaciones comerciales reales.

La comprobación con ventas reales requiere el backend que devuelve `analysis`, `bySourceChannel`, `saleId`, `soldAt` y `effectiveTotal` según el contrato ampliado. Esta integración no despliega el frontend ni el backend.
