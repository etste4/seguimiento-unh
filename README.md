# Seguimiento UNH

La página principal es `seguimiento-archivistico.html`, con el rediseño, canvas de constelaciones y tema claro/oscuro. Consulta exclusivamente el CSV institucional definido en `config.js`; no contiene generador de ejemplos ni datos de respaldo incrustados. El panel anterior permanece intacto en `Seguimiento_UNH.html`, conectado a la misma fuente.

Dashboard estático conectado exclusivamente al CSV público de Google Sheets configurado en `config.js`. Conserva el diseño, los indicadores, el anillo, el ranking, los filtros, la búsqueda, el ordenamiento y los temas claro y oscuro del panel original. No tiene backend, formularios de edición, credenciales ni una copia de los registros como respaldo.

## Archivos

| Archivo | Función |
| --- | --- |
| `seguimiento-archivistico.html` | Página principal proporcionada, con canvas y estilos integrados. |
| `archivistico.js` | Adaptación A:F y vistas del rediseño: indicadores, buscadores, mapa, mosaico, pendientes y fichas. |
| `csv-sync.js` | Consulta, comparación de contenido, sondeo, reintentos y recuperación del rediseño. |
| `Seguimiento_UNH.html` | Panel anterior conectado al CSV, con mensajes de consulta/validación. |
| `index.html` | Entrada de GitHub Pages; redirige a `seguimiento-archivistico.html`. |
| `styles.css` | Estilos originales extraídos y estilos del estado de consulta. |
| `config.js` | URL pública del CSV, intervalo de 60 segundos, timeout de 20 segundos y esperas entre reintentos. |
| `data.js` | Lector CSV, validación, agrupación, indicadores y filtros. |
| `dashboard.js` | Consulta con `fetch`, actualización y renderizado del panel. |
| `tests/data.test.cjs` | Pruebas del procesamiento sin dependencias adicionales. |
| `tests/browser.test.cjs` | Pruebas de integración en navegador y consulta real opcional. |
| `tests/appearance.test.cjs` | Tema, persistencia, contraste, canvas y presentación móvil del rediseño. |
| `tests/archivistico.test.cjs` | Integración del rediseño, ciclos automáticos, fallos, conservación de filtros y CSV institucional opcional. |
| `.nojekyll` | Publicación de archivos estáticos sin procesamiento de Jekyll. |
| `.gitignore` | Excluye dependencias locales y resultados de pruebas. |

## Ejecutar localmente

En una terminal situada en la carpeta del proyecto:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Abre <http://localhost:8000/> o <http://localhost:8000/Seguimiento_UNH.html>. Detén el servidor con `Ctrl+C`. Python sirve archivos únicamente durante el desarrollo; en producción solo se necesitan HTML, CSS y JavaScript. Utiliza HTTP local para reproducir el comportamiento del sitio publicado.

## Fuente y consultas

La variable pública `UNH_CONFIG.CSV_URL` identifica la fuente de producción. Se esperan seis columnas en este orden: N°, SIGLAS DEPENDENCIA, DEPENDENCIA, SIGLAS SECCIÓN, SECCIÓN y Estado. También se acepta la cabecera real publicada, que usa `SIGLAS DEPENDENCIAS` y no lleva tildes en `SECCION`.

Se consulta al abrir el panel, automáticamente cada 60 segundos y al pulsar **Actualizar datos**. Cada petición utiliza `cache: 'no-store'` y un parámetro único para evitar respuestas almacenadas por el navegador. Cada intento tiene un timeout de 20 segundos, incluidas las redirecciones y la lectura del cuerpo. Un único temporizador programa la siguiente consulta automática 60 segundos después de terminar el ciclo anterior; las consultas manuales o de recuperación sustituyen el ciclo pendiente para evitar consultas duplicadas.

Se comparan las seis columnas de todos los registros, en su orden original y antes de inferir siglas. Se conservan duplicados, mayúsculas y tildes; se recortan espacios exteriores y se ignoran filas vacías y diferencias de formato CSV, como BOM, comillas equivalentes y saltos CRLF/LF/CR. Altas, bajas, cambios de valores y reordenamientos se detectan como diferencias. Una respuesta inválida nunca sustituye la referencia de comparación.

La primera respuesta válida establece la referencia. Si cambia el contenido, la respuesta sustituye el conjunto completo y se conservan los filtros válidos. Si no cambia, se actualizan la hora de consulta y el mensaje sin reconstruir KPIs, anillo, ranking, filtros ni tabla. Solo pueden actualizarse los avisos de validación si cambiaron los números de línea por insertar filas vacías.

Se muestran dos fechas, en la zona horaria del navegador:

- **Última consulta exitosa:** se actualiza tras cada respuesta descargada y validada, incluso si es idéntica.
- **Último cambio detectado en los datos publicados:** solo se actualiza si las seis columnas difieren de la referencia anterior. La primera carga no acredita una modificación; se muestra «no detectado en esta sesión» hasta observar una diferencia. Los errores no modifican ninguna de las dos fechas.

Estas fechas se refieren exclusivamente a consultas y detecciones del **CSV publicado**. No indican cuándo se editó Google Sheets. Google puede almacenar temporalmente la publicación y tardar en reflejar una edición; evitar el caché del navegador no elimina esa demora ni acredita que ya se haya publicado la última edición.

### Reintentos y recuperación

Ante errores de red, timeout o HTTP 408, 429, 500, 502, 503 y 504, se realizan como máximo dos reintentos por ciclo, con esperas de 5 y 10 segundos (`RETRY_DELAYS_MS`). El bloqueo de consulta se mantiene durante las descargas y las esperas, por pestaña. Tras agotar los intentos se retoma el ciclo automático normal; no se crea una cadena ilimitada de reintentos inmediatos. HTTP permanentes, CSV inválido y respuestas vacías sin cabeceras no tienen reintentos dentro del ciclo.

Si el servidor proporciona `Retry-After` accesible desde el navegador, se respeta su espera, tanto en segundos como en formato fecha. Si requiere más de 60 segundos, se aplaza el siguiente ciclo y las acciones manuales/de recuperación también respetan esa espera.

Las pestañas ocultas posponen las consultas automáticas. Al volver a ser visible la página, regresar desde el historial o recuperar la conexión, se consulta si la última respuesta válida tiene al menos 60 segundos, no existe todavía o hubo un fallo pendiente de recuperación. Los eventos comparten el mismo bloqueo y temporizador. Si la última consulta es reciente y válida, no se inicia otra descarga. Mientras el navegador indica que está sin conexión, se conservan los datos y no se lanzan descargas.

Los datos anteriores permanecen solo en memoria durante esa sesión. No se guardan registros en `localStorage`, IndexedDB ni archivos. Al cerrar o recargar el panel debe realizarse una nueva consulta.

### Mensajes y validación

En el rediseño, el header conserva el indicador de consulta y la actualización manual. **Ver detalles de los datos**, cerrado inicialmente al pie, contiene el resultado de la consulta, cantidad de registros, ambas fechas y avisos de validación. Los errores se muestran en un aviso visible sobre la cabecera principal, también en móvil y durante los reintentos. La barra compacta del panel anterior conserva sus mensajes y detalles originales.

- **Primera carga:** «Datos cargados correctamente».
- **CSV idéntico:** «Sin cambios detectados en los datos publicados».
- **CSV diferente:** «Datos actualizados correctamente».
- **Error con una carga anterior:** «No se pudo actualizar. Mostrando datos de la última consulta exitosa». Si nunca hubo una carga válida, se indica «Todavía no hay datos cargados», sin presentar datos inexistentes como anteriores. El detalle distingue el tipo de error, el reintento y su espera, o la próxima oportunidad de consulta.
- **Error de conexión:** fallo de red/CORS, timeout o respuesta HTTP fallida. Se conserva el último conjunto cargado y ambas fechas.
- **Error de CSV:** estructura o cabeceras incorrectas, comillas inválidas, filas con un número de campos distinto de seis o codificación UTF-8 inválida. Se rechaza la respuesta completa y se conserva el último conjunto válido.
- **Respuesta sin datos ni cabeceras:** se informa por separado y se conserva el último conjunto válido, si existe.
- **Hoja válida sin registros:** cabeceras correctas con filas vacías o sin filas. Se acepta como resultado actual, se actualiza la fecha y se muestran cero registros; se retiran los datos anteriores.
- **Estados desconocidos:** no invalidan toda la consulta. Se conservan como **Sin estado válido**, con un aviso que identifica la línea y el N°. Se incluyen en totales, porcentajes, anillo y pendientes, con una representación separada de los tres estados válidos. Nunca se convierten en `EN PROCESO`. Se recortan espacios exteriores y se aceptan variantes de mayúsculas/minúsculas de los tres estados permitidos.
- **N° repetidos:** se reportan, sin eliminar filas. También se avisa de correlativos vacíos o no enteros. Los ceros iniciales no evitan la detección de duplicados.
- Se ignoran las filas completamente vacías. El lector acepta BOM, comas entre comillas, comillas escapadas, campos multilínea y saltos CRLF/LF/CR. Los textos de la hoja se escapan antes de insertarlos en HTML.

### Dependencias y categorías

La clave de agrupación combina **sigla y nombre de dependencia**. Si falta una sigla, solo se infiere cuando ese nombre tiene una única sigla candidata en la respuesta actual. Si hay varias candidatas, el registro se conserva en un grupo sin sigla y se genera un aviso. Un nombre vacío produce un grupo independiente por fila. Dos dependencias con la misma sigla y el mismo nombre no pueden distinguirse con estas seis columnas; para ese caso sería necesario un identificador adicional en la fuente.

La categorización temporal mantiene las reglas originales: las siglas de gobierno (`ASUN`, `COUN`, `THU`, `DEUN`, `COEL`) permanecen sin categoría; el rediseño las presenta como **Sin categoría**, sin asignarlas a otra categoría. La lista original de administración conserva su categoría; los nombres que comienzan por `FACULTAD` se clasifican como **Facultades**, y el resto como **Académico e investigación**. Las listas se encuentran en `data.js`.

Los KPIs y el avance de cabecera son globales. En el rediseño, el mapa filtra por categoría, el mosaico resalta intervalos de avance, los pendientes combinan estado, categoría y búsqueda; la tabla combina estado, dependencia, búsqueda y ordenamiento. Las fichas utilizan la identidad de dependencia del lector compartido. El porcentaje SI usa todas las filas del ámbito correspondiente, incluidos los estados desconocidos, y se redondea al entero más próximo. El panel anterior conserva sus filtros de anillo y ranking.

Al actualizar, se conservan los filtros cuyos valores siguen existiendo; si desaparecen, se restablecen. La búsqueda y el ordenamiento permanecen seleccionados. Todas las divisiones protegen el caso de cero registros.

## Pruebas automatizadas

Node.js solo se utiliza para estas pruebas de desarrollo; no interviene en el funcionamiento ni en la publicación del dashboard.

Con Node.js 18 o posterior, las pruebas del procesamiento no requieren instalar paquetes:

```powershell
node --test tests/data.test.cjs
```

Para las pruebas de navegador, utiliza Node.js 22 o posterior e instala Playwright únicamente en desarrollo. En PowerShell se utiliza `npm.cmd` para evitar restricciones de ejecución de `npm.ps1`:

```powershell
npm.cmd install --no-save --package-lock=false playwright
node --test tests/browser.test.cjs
node --test tests/appearance.test.cjs tests/archivistico.test.cjs
```

Las pruebas detectan Chrome o Edge en sus rutas habituales de Windows. Si no hay un navegador instalado, ejecuta `npx.cmd playwright install chromium`. En macOS/Linux utiliza `npm` y `npx`, sin `.cmd`. También puedes indicar un ejecutable mediante la variable de entorno `UNH_BROWSER_PATH`.

Las pruebas de navegador cubren carga inicial, indicadores, filtros combinados, ordenamiento, temas, móvil, refresco manual y cada 60 segundos, ausencia de caché del navegador, concurrencia, conservación de filtros y datos, timeout, hoja vacía, UTF-8 inválido, estados desconocidos, duplicados y escape de HTML. También verifican los tres mensajes de éxito, la comparación de contenido y orden, ambas fechas, identidad de los nodos cuando no hay cambios, reintentos a 5/10 segundos, límite de intentos, `Retry-After`, errores permanentes sin reintentos, regreso a pestañas inactivas y reconexión sin consultas duplicadas. Las respuestas simuladas son pequeñas y solo se utilizan en pruebas. Existe una prueba opcional con Google Sheets real.

Para incluir la consulta real desde el navegador:

```powershell
$env:UNH_LIVE_TEST = '1'
node --test tests/data.test.cjs tests/browser.test.cjs tests/appearance.test.cjs tests/archivistico.test.cjs
```

La prueba real verifica CORS y compara cada registro A:F, las agrupaciones e indicadores con la respuesta descargada; guarda capturas de escritorio y móvil en `test-results/`, excluido de Git. Necesita conexión a Internet y puede fallar si Google Sheets no está disponible. No modifica la hoja. En la verificación del rediseño del 18/12/2026 se recibieron **177 registros: 151 SI, 9 EN PROCESO y 17 NO**, agrupados en **46 dependencias**, con **85 %** de avance. DEUN tenía una sección EN PROCESO; URH, cinco secciones (una EN PROCESO y cuatro NO); las nueve facultades, 95 secciones (88 SI, tres EN PROCESO y cuatro NO). Estas cifras documentan esa consulta; no se utilizan como fuente ni expectativa fija del programa.

## Antes de publicar en GitHub Pages

1. Abre el sitio por HTTP local y compara los indicadores con el **CSV publicado**, que puede llevar demora respecto del editor de Sheets. Comprueba fecha de consulta e indicador de carga.
2. Combina filtros de estado, categoría y dependencia, usa el buscador, cambia el orden de las columnas y prueba ambos temas y una pantalla móvil.
3. Con filtros seleccionados, pulsa **Actualizar datos** varias veces y espera al menos 60 segundos. Verifica que se conserven y que no aumente el número de registros por duplicación.
4. En las herramientas del navegador, desconecta la red y actualiza. Deben conservarse los datos y la fecha anteriores, con un aviso explícito. Reconecta y vuelve a actualizar para comprobar la recuperación.
5. Ejecuta las pruebas automatizadas para los casos de CSV inválido, filas vacías, estados desconocidos, duplicados y cambios en el número de filas, sin modificar la hoja original.
6. Publica los archivos de la raíz del proyecto, incluidos `index.html`, `seguimiento-archivistico.html`, `archivistico.js`, `csv-sync.js`, `Seguimiento_UNH.html`, `styles.css`, `config.js`, `data.js`, `dashboard.js` y `.nojekyll`. No publiques `node_modules` ni `test-results`. Los archivos de pruebas no son necesarios para servir el panel.
7. En el repositorio de GitHub, habilita Pages para la rama y carpeta donde estén los archivos. Abre la URL publicada, confirma que los recursos relativos cargan bajo la ruta del repositorio y repite la consulta, un filtro y la actualización manual. No hay paso de compilación ni configuración de secretos.
