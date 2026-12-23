# Le Mokaï · Pantalla del salón

Vista pública horizontal: `/le-mokai/tv`. No requiere iniciar sesión. En desarrollo: `http://localhost:5173/le-mokai/tv`; después de publicar: `https://lemokaicoffe.com.co/le-mokai/tv`.

Reutiliza las fotografías, nombres y precios del menú público, sin cambiar el catálogo ni escribir en la base de datos. Muestra hasta cinco productos por pantalla y pasa al siguiente grupo cada 14 segundos. Consulta nuevamente el menú cada 60 segundos. Si pierde conexión, conserva la última carta y muestra un aviso de precios pendientes de actualizar; vuelve a intentar automáticamente.

## Imágenes nuevas

| Uso                                            | Dimensiones                     | Proporción      |
| ---------------------------------------------- | ------------------------------- | --------------- |
| Pieza completa para TV 4K, archivo maestro     | 3840 × 2160 px                  | 16:9 horizontal |
| Pieza completa para TV Full HD                 | 1920 × 1080 px                  | 16:9 horizontal |
| Fotografía individual reutilizable de producto | 1600 × 1600 px o 2000 × 2000 px | 1:1             |

Las pulgadas determinan el tamaño físico, no la resolución. Confirmar la resolución del modelo del televisor antes de entregar las piezas finales. La vista actual se adapta al espacio disponible y muestra las imágenes completas con `object-fit: contain`; las imágenes verticales existentes también sirven.

Para piezas completas, dejar una zona segura del 5 % por lado: 192 px horizontales y 108 px verticales en 4K; 96 px horizontales y 54 px verticales en Full HD. Mantener textos y logos dentro de ese margen. Usar RGB/sRGB y JPEG de alta calidad; PNG cuando haga falta transparencia. Intentar mantener cada pieza optimizada alrededor de 500 KB a 1,5 MB, comprobando su calidad visual.

No incrustar los precios en las fotos de producto: la página los muestra desde el menú público. Mantener completos el producto y cualquier texto o logo que ya forme parte de la fotografía. Las futuras piezas promocionales 16:9 requerirán incorporar su selección/carga al reproductor; esta primera versión reproduce únicamente el catálogo existente.

## Identidad

Se consultó el manual suministrado: verdes `#2F473B` y `#1E332A`, crema `#EAE4DF`, logo horizontal original sin deformarlo. El color arena usa RGB 194/155/122 (`#C29B7A`); el código hexadecimal impreso junto a esa muestra en el manual no coincide con su RGB.

El manual especifica Arboria. No se suministró un archivo de fuente web con licencia, por lo que la pantalla usa Arboria si está instalada y Figtree/Arial como respaldo. El logotipo mantiene su tipografía original porque se usa el archivo gráfico de marca.

## Uso en el televisor

Conectar el TV a Internet y abrir la dirección publicada desde su navegador. El botón de pantalla completa aparece al inicio y vuelve a aparecer al enfocarlo con el mando/teclado o al pasar el puntero. Si el navegador no admite esa función, usar su modo de pantalla completa. No hace falta cable de vídeo cuando el navegador del TV puede ejecutar la página.

Verificar la reproducción en el modelo real de Smart TV: navegadores antiguos pueden no admitir el JavaScript moderno del sitio. Desactivar el apagado automático o protector de pantalla desde los ajustes del TV si interrumpe la reproducción; la página no cambia esos ajustes. La publicación y la prueba física en el televisor son pasos pendientes.
