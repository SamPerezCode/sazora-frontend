# Páginas públicas de Le Mokai

Recorrido incorporado a partir de las guías visuales suministradas:

1. `/le-mokai`: bienvenida, carrusel de productos, «Ver el menú»,
   «Hacer pedido», Maps, WhatsApp e Instagram.
2. `/le-mokai/menu`: carta de consulta, búsqueda y categorías. No incluye
   carrito ni envía solicitudes. «Hacer pedido» abre el flujo existente.
3. `/menu/mokai-panaderia-cafe`: menú de pedidos existente, con footer
   compartido y sin botón para volver a la carta.

El alias `/le-mokai` consulta el slug ya utilizado por el catálogo real:
`mokai-panaderia-cafe`. Para otros negocios, las rutas de bienvenida y carta
son `/negocios/:businessSlug` y `/negocios/:businessSlug/menu`.
Los enlaces existentes de pedidos y seguimiento permanecen disponibles.
Configuración → Menú público incluye acceso a ambas páginas nuevas. El enlace
para compartir usa el dominio público `https://lemokaicoffe.com.co`, incluso
cuando se abre Configuración desde localhost.

## Datos y presentación

Las tres vistas consultan el mismo GET público del menú. Las páginas nuevas
reutilizan el catálogo publicado, moneda, precios, fotos, logo, contactos y
ubicaciones; no crean otro catálogo en el frontend. La carta es estática en
su interacción, pero sus datos proceden del servidor.

El carrusel recorre todos los productos publicados que tienen imagen válida
y descarta las fotos que no cargan. Tiene botones anterior, siguiente y
reproducir/pausar. Avanza automáticamente cada seis segundos, salvo cuando
el usuario ha solicitado reducir el movimiento. No avanza con la pestaña
oculta. Si no hay fotos disponibles, no muestra carrusel.
No se copiaron los productos de demostración del PDF.

Se reutiliza el enlace de Maps existente para La Castellana. WhatsApp utiliza
`business.phone`, igual que el flujo de seguimiento de pedidos. Los contactos
ausentes no generan botones vacíos. El footer muestra marca y contacto, sin
el listado de puntos de venta. Los datos de contacto se distribuyen en dos
grupos y la marca ocupa la fila superior en móvil.

Las páginas usan el acceso público actual; el backend continúa determinando
si el menú está publicado y si acepta pedidos. No se añadieron endpoints,
pagos ni disparadores de impresión.

## Prueba manual

- Abre `/le-mokai` sin iniciar sesión. Revisa logo, fotos, Maps y WhatsApp.
- Entra por «Ver el menú», busca un producto y recorre las categorías.
- Pulsa «Hacer pedido»: debe abrir el menú actual con sus reglas de sede,
  disponibilidad, carrito y confirmación.
- En la carta, usa «Volver al inicio» para regresar a la bienvenida.
- Comprueba el footer al final de las tres vistas en escritorio, tablet y móvil.

`tests/public-site.test.tsx` cubre rutas, carga pública, enlaces reales,
consulta sin mutaciones, búsqueda, carrusel y ausencia de contactos/pedidos.
Las comprobaciones visuales no envían solicitudes de pedido reales.
