# MyM Campo

Aplicación web progresiva para capturar actividades de campo, trabajar temporalmente sin conexión y sincronizar registros con un espacio compartido.

## Arquitectura

La aplicación conserva su interfaz estática y el almacenamiento local IndexedDB, y usa **Supabase Auth + PostgreSQL** como servicio central. Encaja con esta PWA sin backend propio: proporciona inicio de sesión por correo o usuario, una base consultable y políticas RLS aplicadas en el servidor. La interfaz nunca recibe una clave `service_role`; las reglas de la base limitan qué cuentas pueden leer, agregar o revisar datos.

El perfil **Coordinador** puede capturar Clima, EPP, Vuelos, Malezas y Calidad en todas las zonas, consultar y exportar las capturas sincronizadas de todas las cuentas y consultar y capturar sus propias visitas semanales. No puede administrar usuarios, planes ni revisar, editar o eliminar capturas ajenas; Seguimiento de lotes es exclusivo del administrador.

En **Calidad** se registra la fecha de la visita y se puede ingresar un lote para completar su finca y zona desde el catálogo autorizado. Al seleccionar Aguilón, Arranque o PC y PM se muestran sus campos, observaciones generales y la opción de adjuntar varias imágenes; al editar una captura se conservan las imágenes anteriores si no se seleccionan otras.

Las capturas nuevas se guardan primero en el dispositivo y se envían cuando vuelve la conexión. Cada perfil solo puede abrir sus formularios asignados, y PostgreSQL valida el mismo permiso al recibir capturas: Aplicaciones aéreas usa Clima, EPP y Vuelos; Terrestre usa Variación Aguilón y Calibraciones; Supervisor usa Malezas y Calidad; Coordinador combina Aéreas y Supervisión; Administrador puede usar todos. Administradores, Coordinadores y usuarios de Aplicaciones aéreas tienen acceso a todas las zonas; Terrestre y Supervisor necesitan zonas asignadas. Las zonas disponibles se derivan de las fincas y lotes registrados en `field_lots`. Administradores y Coordinadores pueden consultar capturas ajenas; solo administradores pueden revisarlas. Los supervisores conservan la información de visitas compartida para la programación semanal. Las solicitudes públicas quedan pendientes; las cuentas creadas por administradores reciben inmediatamente el perfil y las zonas elegidas. En Malezas, la finca se selecciona del catálogo autorizado y la zona se completa cuando la relación finca-zona es única; la ubicación GPS se solicita automáticamente y puede editarse o reintentarse. La labor se completa desde el campo `ESTADO` del plan de visita del lote y se conserva en cada detalle guardado. La fecha principal se copia a los detalles nuevos y su catorcena se actualiza al cambiarla, mientras no se modifique manualmente la fecha del lote. La catorcena se calcula para los calendarios de los periodos 30 y 31, del 20/10/2025 al 17/10/2027. El mapa de lotes muestreados colorea cada polígono según el % CONTROL del muestreo más reciente y muestra ese valor al seleccionar el lote.

El menú del espacio de trabajo agrupa las pantallas por actividad y conserva en este dispositivo, para cada cuenta, la última pantalla y los grupos abiertos o cerrados. En teléfonos, el botón **Menú** abre la barra sobre el contenido; se cierra al elegir una pantalla, tocar fuera o pulsar **Cerrar menú**. Si falla la carga de usuarios o zonas, **Reintentar** vuelve a consultarlas; no se permite guardar una asignación restringida mientras no se hayan cargado las zonas.

En **Usuarios**, un administrador activo puede eliminar otra cuenta previa confirmación. Se elimina el acceso de Supabase Auth y se conserva un perfil histórico suspendido para mantener capturas, revisiones y programación; su nombre de usuario y correo permanecen reservados. No se puede eliminar la propia cuenta ni el último administrador activo. Los datos no sincronizados de otros dispositivos no se trasladan al servidor al eliminar la cuenta.

En **Administración → Exportar Excel**, un administrador o coordinador activo puede seleccionar módulos y filtrar capturas sincronizadas por fechas, finca, zona, labor y usuario. Las listas desplegables se llenan con valores de las capturas sincronizadas de todos los módulos; si falla la carga, se puede reintentar. El archivo `.xlsx` incluye una hoja por módulo, datos de revisión y detalles separados para cada lectura de clima o lote de Malezas. Los filtros se aplican por detalle cuando corresponde; los registros sin el dato filtrado no se incluyen. Las fechas y horas de creación y revisión se muestran en UTC; las fechas y horas de captura se conservan tal como fueron ingresadas. Las imágenes no se incluyen: se exportan sus nombres, tipos y tamaños. Las capturas pendientes de sincronización no forman parte del archivo. La función de Supabase comprueba el perfil activo en cada página de la consulta.

Si se selecciona Malezas, el archivo también incluye **Visita Malezas**, con el formato de evaluación por lote y porcentajes de Excel. La fecha de corte o siembra y los días de evaluación se incluyen únicamente cuando la captura está vinculada a un ciclo; si no existe ese vínculo quedan vacíos. El periodo se calcula solo para los calendarios disponibles. La hoja Malezas conserva los datos y metadatos completos de la exportación anterior.

En **Registros → Variación por vuelo**, la gráfica suma las hectáreas por dron y permite filtrar por fechas y labor; al seleccionar un dron muestra sus vuelos y el detalle de cada captura. Administradores y Coordinadores pueden filtrar por usuario; los demás solo consultan sus propios vuelos. Con conexión se consultan los registros sincronizados y se incluyen las capturas pendientes de este dispositivo; sin conexión se indican los datos disponibles localmente. Los datos sin hectáreas válidas no se suman y se informa su cantidad.

La privacidad entre cuentas se exige también mediante las políticas de Supabase: los supervisores no pueden consultar ni revisar capturas ajenas, pero conservan la información de visitas compartida para la programación semanal. El almacenamiento sin conexión del navegador no cifra los datos por cuenta: no compartas un dispositivo con personas que no deban poder inspeccionar su almacenamiento local.

En **Registros**, las capturas EPP incluyen **Generar PDF**. La opción abre la vista de impresión del navegador para imprimir o guardar el reporte como PDF; incluye los conteos de asistencia y cumplimiento por función, los datos de la captura y el estado de sincronización/revisión.

En la captura de EPP solo se muestran los datos de entrada manual. La asistencia total y la estimación de cumplimiento se calculan y guardan internamente; la estimación es el menor conteo de los elementos de cada función y no identifica si corresponden a las mismas personas.

Las capturas de Malezas también incluyen **Generar PDF**. El reporte por captura muestra un mapa de los lotes con geometría disponible, coloreados por % CONTROL, además de control, cobertura y las imágenes de cada lote. El % COBERTURA se calcula automáticamente como `100 - % CONTROL` y queda vacío cuando no hay un control válido; los mapas requieren los límites protegidos de Supabase, salvo que ya se hayan cargado en la sesión.

En **Registros → PDF acumulado de Malezas**, las cuentas con acceso al módulo pueden filtrar por fechas, finca y lote y generar un informe con mapa, resumen por lote y detalle de visitas; las fotografías son opcionales. El mapa muestra los lotes de los resultados con geometría autorizada y el color del control de su visita más reciente incluida; enumera los lotes sin geometría. Requiere conexión para descargar límites o una copia guardada previamente para la misma cuenta y permisos. Se consultan las capturas compartidas autorizadas y se incluyen las capturas pendientes o en conflicto de este dispositivo, identificadas por su estado. Sin conexión o ante un fallo de conexión se informa y se usan únicamente los datos locales disponibles, que pueden estar desactualizados; otros errores se muestran sin presentar el reporte como actualizado. Las fechas se filtran por detalle; los detalles sin fecha válida quedan fuera cuando se aplica un rango. La impresión permite guardar el informe como PDF y no modifica las capturas.

**La sincronización requiere Supabase configurado.** Crea el proyecto, aplica las migraciones y proporciona su URL y clave pública. La aplicación se publica como archivos estáticos; el servidor local incluido solo sirve esos archivos.

## Configuración

## APK para Android

El APK interno empaqueta los archivos de MyM Campo, por lo que la interfaz, las capturas locales y la cola de sincronización funcionan sin conexión y no necesitan abrir GitHub Pages. Se requiere conexión para iniciar sesión por primera vez y para sincronizar capturas pendientes con Supabase.

Para publicar una APK interna, ejecuta **Crear APK interno de MyM Campo** en GitHub Actions con `mode=release`, `publish=true`, un `version_code` mayor que el de la versión anterior y un `version_name`. El repositorio debe tener configurados los secretos `ANDROID_KEYSTORE_BASE64` y `ANDROID_KEYSTORE_PASSWORD` con la misma clave de firma protegida. La publicación crea una versión pública `android-vN` con el archivo `MyM-Campo.apk`; no publica datos de capturas. `mode=validate` compila únicamente una versión de prueba y no la publica. Conserva una copia segura de la clave y su contraseña: sin la misma firma no se podrán instalar futuras versiones sobre la app.

Esta primera versión firmada con la nueva clave no puede instalarse encima de las APK anteriores firmadas con claves desconocidas. Si Android exige desinstalar la anterior, primero respalda o sincroniza cualquier dato que quieras conservar: la desinstalación puede borrar todos los datos locales de esa instalación, no solo la cola. Las versiones posteriores firmadas con la misma clave podrán actualizarse sin desinstalar, sujetas a la confirmación de Android.

En Android, la exportación JSON abre el selector de archivos del sistema para elegir dónde guardarlo. La ubicación solicita permiso nativo y muestra errores si el permiso o el GPS no están disponibles; Malezas permite escribir coordenadas manualmente.

### Actualización de la app

En la web, **Actualización de la app** consulta `version.json` directamente en el servidor y permite preparar y recargar una versión más reciente. Se informa el avance por etapas y se confirma tras cargar la versión nueva; no se borran IndexedDB ni los registros locales. Guarda las capturas en edición antes de recargar. El navegador también puede actualizar el service worker automáticamente. Para cada publicación web futura, incrementa conjuntamente `WEB_VERSION` en `app.js`, `WEB_VERSION` y `CACHE` en `service-worker.js`, `webVersion` en `version.json` y la versión de `app.js` en `index.html` y `SHELL`.

La comprobación web no actualiza la APK nativa. En Android, **Actualización de la app** consulta la última versión pública de GitHub Releases, muestra el avance y verifica el identificador, la versión y el certificado de la APK antes de abrir el instalador del sistema. Android solicita confirmación y puede pedir permiso para instalar desde MyM Campo; al volver a abrir la app se comprueba la versión instalada. La actualización compatible no borra los datos locales. En iOS se utiliza la versión web, no una APK.

Si el actualizador de una APK antigua muestra un error de análisis, descarga la versión firmada desde la página oficial de Releases y ábrela desde el navegador o Descargas; confirma **Actualizar** sin desinstalar. Puede ser necesario autorizar al navegador para instalar aplicaciones. Las APK antiguas firmadas con una clave diferente no se pueden reemplazar así; no las desinstales sin respaldar sus datos.

El resumen acumulado de Malezas abre una vista dentro de la aplicación con **Cerrar** y **Descargar PDF**. Cerrar vuelve al resumen sin cerrar la aplicación. Para guardar el archivo, selecciona **Guardar como PDF** en la ventana de impresión del navegador o de Android y confirma la ubicación. Los mapas satelitales necesitan conexión; si las imágenes no cargan, el reporte muestra un error en lugar de guardar un PDF incompleto.

En cada lote de Malezas, **Capturar punto GPS del lote** guarda la ubicación de esa lectura; también puede escribirse como `latitud, longitud`. Si no se captura un punto por lote, se utiliza la ubicación general del formulario, que puede compartirse entre visitas guardadas juntas. El mapa de visitas y los mapas de los reportes muestran un punto rojo para la ubicación registrada. No se dibujan puntos para ubicaciones ausentes, inválidas o fuera del área compatible con la proyección del maestro (UTM 15 norte).

1. Crea un proyecto Supabase en la organización que administrará los datos.
2. En **SQL Editor**, ejecuta en orden `supabase/migrations/20261106000000_multiuser_sync.sql`, `supabase/migrations/20261106010000_role_zone_access.sql`, `supabase/migrations/20261106020000_username_only_users.sql`, `supabase/migrations/20261106030000_dynamic_zones_from_field_lots.sql`, `supabase/migrations/20261106040000_field_lot_boundaries.sql`, `supabase/migrations/20261116000000_record_management.sql`, `supabase/migrations/20261116010000_lot_visit_followup.sql`, `supabase/migrations/20261119000000_weekly_visit_capture.sql` y `supabase/migrations/20261119010000_weekly_visit_batch_capture.sql`. La segunda migración crea el catálogo protegido de lotes y fincas; las zonas se derivan de los valores únicos de `field_lots.zone`. La tercera habilita perfiles sin correo, la cuarta actualiza instalaciones existentes, la quinta crea la tabla protegida de límites para el mapa, la sexta agrega operaciones seguras para editar y eliminar capturas, la séptima crea el plan vigente de visitas por lote, la octava vincula capturas a una visita y la novena las guarda en grupo como una sola operación atómica. `20261116020000_lot_weekly_visit_programs.sql` es una migración heredada de la agenda manual anterior y ya no es necesaria: la agenda actual se calcula desde los planes y las capturas de Malezas.
   Después, ejecuta en orden `20261120000000_service_role_field_lots.sql`, `20261120010000_deferred_username_account_validation.sql`, `20261120020000_flight_record_privacy.sql`, `20261120030000_climate_record_privacy.sql`, `20261120040000_admin_excel_export.sql`, `20261120050000_supervisor_capture_privacy.sql` y `20261120060000_preserve_deleted_user_history.sql`. Antes de la última también es necesario aplicar `20261116020000_lot_weekly_visit_programs.sql`, pues conserva las referencias históricas de esos programas. Las últimas migraciones protegen las capturas por cuenta, habilitan la exportación exclusiva para administradores, reservan la carga de planes al administrador y conservan el historial al eliminar una cuenta.
   Por último, aplica `20261121000000_lot_visit_cycle_rules.sql`, `20261121010000_field_record_delta_sync.sql`, `20261123000000_coordinador_access.sql` y `20261123010000_coordinador_weekly_visits.sql`, en ese orden, antes de publicar la versión correspondiente de la aplicación.
3. En **Authentication → URL Configuration**, configura la URL HTTPS donde publicarás MyM Campo y las URL de redirección permitidas. Configura SMTP/verificación de correo para la política de acceso de tu organización.
4. Copia la **Project URL** y la **publishable/anon key** del proyecto en `config.js` (`supabaseUrl` y `supabaseAnonKey`). Esa clave es pública y se entrega al navegador; **nunca** pongas en `config.js` la clave `service_role`, una contraseña ni otra credencial privada. No publiques los datos hasta confirmar que la migración y RLS están aplicados.
5. Publica los archivos estáticos detrás de HTTPS. Para desarrollo local, ejecuta `node server.mjs` desde la carpeta del proyecto y abre `http://localhost:8000`. Puedes usar `PORT` para cambiar el puerto. El servidor incluido solo sirve archivos estáticos y escucha en `127.0.0.1`; no es un servidor de sincronización.
6. Crea la primera cuenta desde **Solicitar acceso** y verifica el correo si está habilitada la confirmación. En el SQL Editor del proyecto, activa de forma explícita esa cuenta como administradora, sustituyendo el correo:

   ```sql
   update public.profiles
   set role = 'admin', status = 'active'
   where email = lower('administrador@ejemplo.com');
   ```

   Comprueba que se modificó exactamente una fila. Cierra sesión y vuelve a entrar o pulsa **Comprobar acceso**.
7. Configura y despliega las funciones de invitación y creación de usuarios desde una instalación de Supabase CLI enlazada al proyecto. Establece `INVITE_REDIRECT_URL` como un secreto con la URL HTTPS raíz de la aplicación (por ejemplo, `https://mi-dominio.example/`) y agrega esa URL en **Authentication → URL Configuration → Redirect URLs**. Los secretos `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` los proporciona el entorno de Supabase Edge Functions; la clave `service_role` solo se usa en el servidor y nunca se copia a este repositorio ni a `config.js`.

   ```sh
   supabase secrets set INVITE_REDIRECT_URL=https://mi-dominio.example/
   supabase functions deploy invite-user
   supabase functions deploy create-user
   supabase functions deploy delete-user
   ```

   Las tres funciones validan el token del solicitante y vuelven a comprobar en `profiles` que sea administrador activo antes de usar Auth Admin. El correo de invitación lo entrega el servicio de correo de Supabase: configura SMTP propio para uso operativo y revisa la plantilla de invitación. El enlace vuelve a MyM Campo, donde la persona establece su contraseña; no se envía ni se genera una contraseña temporal. La creación sin correo usa un alias interno solo para Auth, protegido por metadata de servidor; el perfil de MyM Campo conserva `email = null`.
8. Entra con la cuenta administradora y usa **Usuarios** para invitar por correo o crear una cuenta sin correo. Para cuentas sin correo, define una contraseña inicial y entrégala directamente a la persona; iniciará sesión con su usuario y esa contraseña. La función usa un alias interno no enrutable para Supabase Auth, pero el perfil de MyM Campo queda sin correo. En ambos flujos, Administrador, Coordinador y Aplicaciones aéreas reciben acceso a todas las zonas; Terrestre y Supervisor solo a las zonas asignadas. Las cuentas existentes con esos dos últimos perfiles empiezan sin zonas asignadas y no verán formularios de captura hasta recibir una zona. Después de cambiar permisos, pide a la persona que recargue la aplicación para actualizar su perfil y la lista local de lotes. Si una invitación falla después de crear la cuenta, revisa su perfil en la lista de Usuarios y asígnale perfil y zonas.
9. Cada formulario sigue limitado por perfil tanto en la interfaz como en la política de inserción de PostgreSQL. El catálogo de lotes ya no se descarga como un archivo público: se lee desde `field_lots`, protegida por RLS; la política RLS y la revisión de capturas también respetan las zonas asignadas. Para el trabajo sin conexión, la aplicación guarda localmente solo la lista autorizada de la cuenta actual.
10. Prueba con dos cuentas y dos dispositivos antes del uso operativo: confirma que un usuario no puede abrir ni enviar formularios de otro perfil, que los perfiles restringidos solo ven/capturan lotes de zonas asignadas, que las asignaciones se respetan al leer o revisar capturas del equipo, que el seguimiento cuenta solo capturas de Malezas desde la fecha del ciclo y que no muestra “Cumplido” antes de completar las visitas requeridas. Verifica que la agenda agrupe por finca las visitas cuyas fechas originales estén a cinco días o menos, asigne la fecha más antigua, incluya pendientes vencidas, excluya realizadas y conserve filtros y orden al consultar. Comprueba también la pantalla independiente de programación semanal y los permisos por zona, además de confirmar que un usuario no administrador no pueda invitar, crear cuentas o cambiar zonas llamando directamente a las funciones. Los registros locales antiguos que incluyan lotes ajenos o no presentes en el catálogo quedan en el dispositivo y no se sincronizan hasta corregir la asignación o el código.

Las políticas de seguridad se aplican en PostgreSQL aunque un cliente modifique la interfaz. Mantén activado RLS; no concedas privilegios `service_role` a usuarios ni los incrustes en el frontend. La función de revisión no permite que una persona revise sus propias capturas.

## Vuelos

Clima y Vuelos conservan un borrador de trabajo local por cuenta. Los cambios se guardan automáticamente; **Guardar contexto** permite guardarlo explícitamente y **Nuevo contexto** descarta el borrador actual. Al volver al módulo, se recuperan los campos y las lecturas parciales; estos borradores permanecen en el dispositivo y no se sincronizan como capturas hasta completar y guardar el formulario.

En Vuelos, cada envío crea un registro independiente con su propia hora asignada al presionar **Guardar vuelo**. La labor elegida se guarda en cada vuelo; al cambiar la labor del contexto, solo se aplica a los vuelos nuevos y los guardados conservan su labor. Después de guardar, se mantienen fecha, finca, lote, zona, responsable y labor para agregar vuelos a la misma jornada; cada vuelo conserva su dron, hectáreas, litros, observaciones y hora. El identificador de contexto relaciona los vuelos con la actividad. Los cambios masivos pendientes generados por versiones anteriores siguen en la cola y no se descartan.

El formulario muestra el **volumen de aplicación** definido para la labor, el **volumen real** (`litros aplicados / hectáreas aplicadas`) y la variación porcentual `((volumen real / volumen de aplicación) - 1) × 100`. Los tres valores se actualizan automáticamente al cambiar la labor, los litros o el área. La tabla de volúmenes está incluida en `app.js`, por lo que el cálculo funciona sin conexión y los resultados se guardan en la captura local. Si faltan datos o el área es cero, el volumen real y la variación se muestran como `—`.

| Labor | Litros/ha |
| --- | ---: |
| Madurante | 14 |
| Premadurante | 20 |
| Descecante | 20 |
| Bioestimulante | 14 |
| Agro K | 10 |
| Kelatex | 10 |
| Ensayo_20 | 20 |
| Ensayo_14 | 14 |
| Madurante_20 | 20 |
| Madurante_25 | 25 |
| Madurante_30 | 30 |

`Control de malezas` se conserva como opción por compatibilidad, pero no tiene volumen de aplicación configurado, por lo que su variación aparece como `—`. El campo **Dron** ofrece T40-1, T50-1 a T50-4 y T100-1 a T100-4; al editar una captura antigua se conserva su dron si no pertenece a esa lista.

Desde el formulario de Vuelos, **Resumen y PDF acumulado** abre una consulta local con filtros inclusivos por fecha, finca, zona y labor. La tabla siempre muestra T40-1, T50-1 a T50-4 y T100-1 a T100-4; también agrega cualquier otro dron guardado y vuelos sin dron identificado para que los totales incluyan todas las capturas coincidentes. El PDF de impresión aplica los mismos filtros y presenta los criterios seleccionados, vuelos, hectáreas y litros por dron. Capturas sin hectáreas o litros válidos se señalan y sus valores no se suman.

## Gráfica de clima

**Gráfica de clima** muestra cada lectura por fecha y hora, sin agrupar las mediciones de una misma captura. Permite elegir temperatura, humedad, viento, Delta T u otras variables numéricas registradas y filtrar por fechas, finca y zona. Los administradores pueden además filtrar por usuario. Selecciona un punto o una lectura en la lista para ver la ubicación y todos sus valores; la lista permite distinguir puntos superpuestos. Las lecturas sin fecha, hora o valor válido permanecen en la lista, pero no se dibujan; al filtrar por fecha se excluyen las capturas sin fecha válida y se informa su cantidad.

La migración `20261120030000_climate_record_privacy.sql` restringe en Supabase las capturas de clima a su propietario y a administradores activos, también en la función de revisión. La aplicación filtra los datos locales por cuenta y combina las capturas sincronizadas con las pendientes; sin conexión indica que solo muestra las disponibles en el dispositivo. IndexedDB no cifra los datos por cuenta: una persona con acceso al almacenamiento de un dispositivo compartido podría inspeccionar capturas guardadas anteriormente. No compartas dispositivos con información sensible sin protección adicional.

Si falla la conexión de red, las gráficas de clima y vuelos usan las capturas disponibles en el dispositivo y advierten que pueden estar desactualizadas; los errores de permisos no se sustituyen por datos guardados. Las capturas que nunca se hayan sincronizado al dispositivo no están disponibles sin conexión.

## Mapa de lotes muestreados

El botón **Mapa de muestreos** aparece para supervisores y administradores en **Registros**. Muestra los límites UTM 15N; los lotes sin muestreo aparecen en gris y los visitados se colorean por el % CONTROL del muestreo más reciente (menos de 25%, 25 a menos de 50%, 50 a menos de 75% y 75-100%). Al seleccionar un lote se consultan su último porcentaje, fecha, número de visitas y responsables; los muestreos sin porcentaje se identifican aparte. El fondo satelital de Esri World Imagery requiere internet y envía al proveedor la extensión geográfica mostrada, no los datos de las capturas. Las geometrías no se publican en GitHub Pages: la aplicación las consulta desde `field_lot_boundaries`, cuyas políticas RLS aplican las zonas autorizadas.

Al abrir el mapa con conexión se guarda una copia de sus límites autorizados. La copia se identifica por cuenta, perfil y zonas, e indica su fecha cuando se utiliza. Sin conexión se pueden consultar los límites guardados, pero no se descarga la imagen satelital y no se genera el PDF con mapa hasta recuperar conexión.

## Gestión de capturas

El apartado **Administrar capturas** permite abrir una captura con su formulario original para corregirla o eliminarla permanentemente tras confirmar. Cada usuario gestiona sus propias capturas; un administrador puede gestionar todas y revisar las ajenas. Editar una captura sincronizada requiere conexión y la devuelve a revisión pendiente. Las capturas que siguen en cola pueden editarse sin conexión; si se eliminan sin conexión, la eliminación se completa en Supabase al reconectar. Los adjuntos existentes se conservan cuando no se selecciona un archivo nuevo.

## Seguimiento de lotes

La pantalla **Seguimiento de lotes** está disponible solo para administradores, quienes pueden crear, editar o importar los planes. Los supervisores conservan **Visitas semanales** y los datos de planificación necesarios para esa pantalla, limitados a sus zonas autorizadas. Se guarda un plan vigente por lote con fecha de siembra/corte, finca, estado, responsable, una `VISITA 0` opcional y fechas `VISITA 1`, `VISITA 2`, etc. El máximo es cinco visitas en total, incluida la visita 0. Se puede ingresar manualmente o importar la primera hoja de un archivo `.xlsx`; las fechas seriales de Excel se convierten a fechas ISO. Al importar un lote existente, se pide confirmación y se reemplaza su plan vigente. Si el archivo no incluye la columna `VISITA 0`, se conserva la fecha existente del mismo ciclo; si incluye la columna vacía, se elimina.

Con la migración `20261201000000_delete_lot_followup.sql`, un administrador puede eliminar un lote del seguimiento tras confirmar: se borran el plan y sus visitas compartidas, pero se conserva el catálogo de lotes y los detalles de otros lotes en capturas compartidas. Las copias locales se actualizan al sincronizar; las capturas todavía pendientes en otros dispositivos no se borran remotamente y deben revisarse.

En cada detalle de Malezas se pueden agregar tipos y su porcentaje de la cobertura total. La suma no puede superar el 100%; la aplicación también muestra su equivalencia sobre el lote y la incluye en los reportes. La migración `20261201010000_preserve_weed_composition.sql` conserva esos tipos cuando una versión anterior edita un detalle sin conocer el nuevo campo.

El seguimiento cuenta cada captura guardada de Malezas que incluya el lote y cuya fecha sea igual o posterior a la fecha del ciclo. Una captura que contenga varias líneas del mismo lote cuenta una sola vez. Las visitas pendientes y atrasadas se comparan con las fechas programadas; **Cumplido** solo aparece cuando el total registrado alcanza la cantidad programada (y existe por lo menos una visita requerida). Un nuevo ciclo reemplaza el plan actual; no se conserva historial de ciclos.

La consulta de seguimiento y visitas descargada con conexión queda disponible en ese dispositivo para la misma cuenta, perfil y zonas; se muestra la fecha de consulta. La copia no incluye cambios posteriores hechos en otros dispositivos. Los permisos revocados mientras el dispositivo está desconectado no se pueden comprobar hasta reconectar. Las copias locales no están cifradas.

**Visitas semanales** está en su propia pantalla de la navegación principal y móvil, separada de **Seguimiento de lotes**. Se genera automáticamente a partir de hasta cinco visitas programadas; agrupa por finca las visitas pendientes cuyas fechas originales están dentro de un intervalo máximo de cinco días y asigna la fecha original más antigua del grupo (si cae domingo, el lunes siguiente), sin modificar las fechas del plan. Muestra las visitas vencidas hasta que se registren como realizadas y conserva los filtros de semana, finca, día programado y responsable; no permite programar domingos. Los grupos muestran finca, lote, fecha original, responsable y fecha asignada. Para mantener la programación compartida, los supervisores autorizados siguen recibiendo el identificador de captura, lote, fecha y número de las visitas realizadas por otros usuarios en sus zonas, pero no pueden consultar el contenido de esas capturas.

Cada grupo de finca y fecha asignada permite abrir **Capturar visitas del día** con todos sus lotes pendientes. El formulario muestra para cada uno el número de visita y su fecha original, y permite completar sus datos de Malezas antes de guardar. **Quitar lote de esta captura** excluye temporalmente un lote que no se muestreó; puede volver a incluirse antes de guardar y, si se deja excluido, seguirá pendiente en la programación. Es necesario incluir al menos un lote. Al revisar un grupo ya guardado con conflicto no se permite quitar lotes para evitar perder datos pendientes. Si el seguimiento ya se descargó en el dispositivo, el grupo puede guardarse sin conexión: permanece en **Pendientes** y se envía al recuperar conexión. Hasta que se confirme, el seguimiento lo identifica como pendiente y no como cumplido. El grupo se guarda en el servidor de forma atómica y los reintentos conservan los mismos identificadores.

La migración `20261121000000_lot_visit_cycle_rules.sql` exige un plan con fecha de inicio del ciclo y valida un máximo de cinco visitas por lote y ciclo y una por lote y fecha real, incluidas visitas no programadas y ediciones. La validación también se ejecuta en el servidor; los conflictos históricos no se eliminan. Si otro dispositivo registró una visita incompatible o cambió el plan, el grupo permanece en **Pendientes** con el motivo. Se puede consultar, descargar y, cuando el plan no cambió, editar o reintentar; si el plan cambió, revisa los datos descargados con el administrador. El borrador grupal, incluidas las imágenes, se conserva en IndexedDB local. Las capturas históricas sin número siguen asignándose cronológicamente a los espacios disponibles.

Después de aplicar la quinta migración, importa el ZIP del maestro desde un equipo administrativo. El importador lee solo los componentes del shapefile que necesita, valida que la proyección sea EPSG:32615 y por defecto hace una lectura de prueba sin enviar datos. Respeta la codificación declarada en `.cpg`; si ese archivo falta, intenta UTF-8 y luego Windows-1252, solo decodifica los campos necesarios y normaliza zonas numéricas para que coincidan con los permisos. Para importar, define `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` solo en la terminal local; esta última puede ser la clave heredada `service_role` o una clave secreta nueva `sb_secret_`. El importador envía las claves `sb_secret_` solo en `apikey`, y agrega `Authorization: Bearer` únicamente para claves heredadas, que son JWT. Ejecuta:

```powershell
$env:SUPABASE_URL = 'https://<proyecto>.supabase.co'
$env:SUPABASE_SERVICE_ROLE_KEY = '<clave service_role>'
python scripts\import_lot_boundaries.py 'C:\ruta\al\MAESTRO DE LOTES.zip' --upload
Remove-Item Env:\SUPABASE_SERVICE_ROLE_KEY
```

La clave `service_role` no debe guardarse en archivos, `config.js` ni en GitHub. El importador envía polígonos en lotes; sin `--upload`, solo valida el archivo y muestra cuántos lotes importaría.

## Conservación e importación de datos locales

Las capturas y cuentas existentes en IndexedDB no se borran ni se suben automáticamente. Antes de actualizar un dispositivo con datos importantes, exporta **Registros → Exportar JSON** y conserva el archivo en un lugar protegido; puede incluir observaciones, coordenadas e imágenes. Las contraseñas locales se guardaban como hashes y no se pueden convertir en credenciales de Supabase: cada persona deberá solicitar una nueva cuenta con el mismo usuario para relacionar sus capturas.

Una vez configurado el proyecto, inicia sesión con una cuenta cuyo usuario coincida con el de las capturas antiguas y usa **Pendientes → Importar registros locales de esta cuenta**. La importación solo envía registros cuyo `ownerUsername` coincide con el usuario autenticado; no cambia ni elimina el original local. Los identificadores existentes hacen que los reintentos sean idempotentes. Las nuevas capturas se sincronizan automáticamente; si falla la red o Supabase, permanecen en la cola local y el error se informa.

Las visitas de Malezas ya no ofrecen carga de imágenes. Las imágenes guardadas anteriormente se conservan al editar una visita o recuperar un borrador y siguen disponibles en los reportes.

La descarga compartida actualiza la copia local y su cursor en una misma transacción y no reemplaza registros pendientes de sincronización o eliminación. En cada consulta recibe los identificadores visibles y únicamente los registros nuevos o modificados; una descarga completa recupera copias incompletas o un cursor reiniciado. PostgreSQL compara instantáneas de transacciones para no omitir escrituras que se confirman fuera de orden, sin bloquear globalmente las capturas.

Al restaurar una copia de seguridad o sustituir la base por una copia anterior, antes de permitir la sincronización un administrador debe ejecutar `update public.field_record_sync_epoch set epoch = gen_random_uuid();` para que los dispositivos soliciten una descarga completa. Las capturas pendientes locales se conservan.

## Validación local

- `node --check app.js`
- `node --check server.mjs`
- `node --test`
- `python -m unittest discover -s tests -p test_*.py`
- Con un proyecto configurado y las ocho migraciones aplicadas, completar las pruebas manuales de acceso por perfil y zona descritas arriba. Sin URL/clave válidas, catálogos y políticas aplicados, la autenticación, captura y lista de lotes remotas no están disponibles.
