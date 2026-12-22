# Vista previa de Le Mokaï al compartir enlaces

El despliegue exclusivo de Le Mokaï declara el nombre, descripción e imagen de Open Graph y Twitter directamente en index.html, sin depender de React ni de llamadas a la API. El HTML compartido identifica el menú principal: https://lemokaicoffe.com.co/menu/mokai-panaderia-cafe.

La imagen pública /brand/le-mokai-isotipo-v1.png es una copia sin modificaciones del PNG de 1080 × 1080 entregado por el negocio. Se usa también como favicon en ambos temas. Al reemplazarla, publicar un nombre de archivo nuevo y actualizar todos los metadatos y atributos del favicon para evitar reutilizar la imagen anterior de caché.

Validación: compilar, revisar el HTML de la URL pública sin ejecutar JavaScript y comprobar que la imagen devuelve HTTP 200 con Content-Type image/png y coincide con el archivo original. No basta con cambiar document.title en React. Las vistas previas existentes de WhatsApp pueden conservar una copia anterior; el despliegue no permite invalidar la caché de WhatsApp.
