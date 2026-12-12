# Equipos de impresión

La sección está en Configuración → Operación → Equipos de impresión
(`section=printing-equipment`). Reutiliza los formularios, botones, tarjetas,
diálogos y colores de la aplicación.

## Configuración requerida

- `VITE_API_BASE_URL`: URL de la API de esta instalación. El formulario deriva
  su origen HTTPS mediante `URL.origin`, conservando el puerto cuando existe.
  Nunca usa el dominio de la página ni un dominio fijado por negocio.
- `VITE_PRINT_AGENT_DOWNLOAD_URL`: debe contener una URL HTTPS real del
  instalador Windows. La instalación actual tiene publicada la versión 0.1.0
  en CloudFront y su URL está configurada para desarrollo y como respaldo del
  workflow. En otras instalaciones sin URL se muestran instrucciones sin un
  enlace de descarga. Las variables Vite requieren reiniciar el servidor
  de desarrollo o reconstruir el frontend tras cambiarlas.

Una API HTTP, una URL inválida o credenciales incrustadas no habilitan la
generación del código: no se puede ofrecer una dirección HTTPS segura al agente.

## Publicar el instalador Windows

El ejecutable se publica directamente en el bucket S3 del frontend y se entrega
por su distribucion CloudFront. No se incluye el instalador en Git, `public/`
ni en el bundle de Vite, y no es necesario cambiar el backend.

Desde la raiz de `sazora-web`, con AWS CLI autenticado:

```powershell
.\scripts\publicar-instalador-agente.ps1 `
  -InstallerPath "..\Instalador de agente de impresión\Sazora-Print-Agent-0.1.0-Setup.exe"
```

El script solo publica cuando se ejecuta explicitamente. No ejecuta el instalador.
Utiliza el bucket y la distribucion del despliegue actual; admite `-Bucket`,
`-DistributionId`, `-Region`, `-AwsProfile` y `-Version` para otras instalaciones.
El nombre del instalador debe coincidir con la version indicada.

Antes de subir, comprueba que no exista otro contenido en la misma version.
Requiere permisos para consultar CloudFront, listar/leer/escribir ese prefijo
de S3 y crear/consultar invalidaciones. No hace publico el bucket ni cambia ACL.
Publica bajo `downloads/print-agent/<version>/`, con SHA256 en los metadatos,
tipo `application/octet-stream` y `Content-Disposition: attachment`.

Al terminar imprime la URL HTTPS real de CloudFront. Configura ese valor en:

1. GitHub: Settings → Secrets and variables → Actions → Variables,
   variable de repositorio `VITE_PRINT_AGENT_DOWNLOAD_URL`.
2. `.env.local`, con el mismo nombre, si tambien se quiere probar localmente.

El workflow `deploy-frontend.yml` pasa la variable al build. El despliegue actual
incluye como valor de respaldo la URL real del instalador 0.1.0 ya publicado;
una variable de repositorio definida tiene prioridad sobre ese valor.
Reconstruye y
despliega el frontend; para desarrollo, reinicia Vite. El boton conserva el
diseno existente y descarga sin abrir otra pestana. La cabecera del servidor
fuerza la descarga incluso si el archivo y la pagina tienen origenes diferentes.

El despliegue actual usa `s3 sync` sin `--delete`, por lo que conserva el prefijo
de instaladores. Si se cambia esa politica, debe protegerse `downloads/` antes
de activar borrado de objetos ajenos a `dist/`.

Para verificar, pulsa Descargar agente para Windows y comprueba nombre y tamano
del archivo. No hace falta abrirlo, emparejar un equipo ni activar la impresion.

## Contratos de conexion y equipos

- `POST /api/print-agent-pairings`, cuerpo `{ locationId, name }`.
  Permiso `print.agents.manage`. El resultado contiene `pairingId`,
  `enrollmentCode`, `expiresAt` y `expiresInSeconds`.
- `GET /api/print-configuration?locationId=...`.
  Permiso `print.settings.manage`. El contrato actual sí devuelve `agents`
  con nombre, sede, instalación, fecha de registro, retirada de acceso y última
  comunicación. No devuelve evidencia del estado del modo automático ni un
  indicador de conexión actual, por lo que la interfaz no los supone.
- `POST /api/print-agents/:agentId/revoke`, cuerpo `{ locationId }`.
  Permiso `print.agents.manage`. Se exige confirmación con el nombre del equipo
  y la sede. Un resultado incierto bloquea otro envío desde esa confirmación;
  se indica cerrar y actualizar el listado antes de continuar.

Las rutas se pasan al cliente existente sin duplicar su prefijo `/api`.
Se utiliza exclusivamente la sesión personal; no se manejan credenciales
del agente. No se llaman rutas de creación de trabajos ni disparadores.

Las sedes se obtienen de los accesos de la sesión. Para acceso global, el
contrato actual de ADMIN devuelve `locations: []`: se reutiliza el catálogo
existente de sedes autorizadas (`getLocations`, permiso `locations.read`).
Solo se ofrecen sedes activas de tipo punto de venta habilitadas para ventas.
Si un acceso global carece de catálogo y de sedes asignadas, se explica el permiso
faltante; no se inventa una sede ni se pide su ID al usuario.

## Código temporal y errores

El código solo se conserva en el estado del formulario en memoria. Se elimina
al cerrar, cambiar de sede, cambiar de sesión/permisos o salir de la sección.
No se escribe en almacenamiento del navegador, URLs, logs o reportes.
Los mensajes de error de generación/copia no interpolan respuestas que puedan
contener el código.

La cuenta regresiva usa `expiresAt - Date.now()`. Se actualiza también al volver
a la ventana. El botón Copiar queda deshabilitado al vencer y la función de
copia comprueba nuevamente la fecha en el momento de copiar. Nunca se recorta
ni se modifica el código recibido.

El formulario y el servicio bloquean envíos simultáneos. Una respuesta perdida
no reintenta el POST. Se pide comprobar el resultado en el agente o con soporte;
para generar otro código se requiere una acción explícita y reconocer esa
comprobación. Generar otro código no revoca computadores anteriores.

## Verificación real sin crear impresiones

1. Confirmar que las rutas descritas están desplegadas y que el usuario tiene
   los permisos correspondientes. No cambiar operaciones comerciales.
2. Abrir Configuración → Equipos de impresión y seleccionar la sede.
3. Pulsar Conectar un computador, indicar un nombre y generar una sola vez.
4. Comprobar la dirección del servidor, el nombre, la copia exacta del código
   y su vencimiento. El equipo aún no se presenta como conectado.
5. Abrir Conexión en el agente Windows y emparejar con esos tres valores.
   Mantener la impresión automática detenida durante esta verificación para
   que no procese trabajos que ya pudieran estar pendientes.
6. Volver a la Web y pulsar Actualizar. Debe aparecer el nombre en la sede.
   La última comunicación puede actualizarse si el agente envía su heartbeat;
   no equivale a confirmar que la impresión automática está activa.
7. Cerrar y volver a abrir el formulario: el código anterior no debe recuperarse.
8. Para probar retirada de acceso, utilizar un equipo de pruebas, revisar el
   nombre y confirmar explícitamente. No retirar el equipo operativo de caja.

La activación operativa en Inicio del agente es un paso posterior, cuando se
quiera que procese la cola. Emparejar, actualizar o generar un código desde
esta pantalla no crea trabajos nuevos ni impresiones de prueba.

## Pruebas automatizadas

`tests/printing-equipment.test.ts` utiliza HTTP, sesión y portapapeles simulados.
Cubre generación, validación de nombre, bloqueo de doble envío, respuesta
perdida, permisos separados, sedes y cambio de sesión, listado, retirada,
origen de la API, descarga opcional, copia exacta, vencimiento con salto de reloj,
errores sin códigos y presentación de la guía/equipos sin estados inventados.

No hace falta ampliar `print-configuration` para el listado actual. Si se
requiere mostrar conexión actual o modo automático, falta un contrato del
backend que aporte esos estados, sus fechas y reglas de vigencia; no deben
inferirse únicamente de `lastSeenAt`.
