# Seguimiento UNH

Dashboard estático conectado exclusivamente al CSV público de Google Sheets configurado en `config.js`. Conserva el diseño, los indicadores, el anillo, el ranking, los filtros, la búsqueda, el ordenamiento y los temas claro y oscuro del panel original. No tiene backend, formularios de edición, credenciales ni una copia de los registros como respaldo.

## Archivos

| Archivo | Función |
| --- | --- |
| `Seguimiento_UNH.html` | Panel original actualizado y mensajes de consulta/validación. |
| `index.html` | Entrada de GitHub Pages; redirige al panel. |
| `styles.css` | Estilos originales extraídos y estilos del estado de consulta. |
| `config.js` | URL pública del CSV, intervalo de 60 segundos y timeout de 20 segundos. |
| `data.js` | Lector CSV, validación, agrupación, indicadores y filtros. |
| `dashboard.js` | Consulta con `fetch`, actualización y renderizado del panel. |
| `tests/data.test.cjs` | Pruebas del procesamiento sin dependencias adicionales. |
| `tests/browser.test.cjs` | Pruebas de integración en navegador y consulta real opcional. |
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

Se consulta al abrir el panel, cada 60 segundos y al pulsar **Actualizar datos**. Cada petición utiliza `cache: 'no-store'` y un parámetro único para evitar respuestas almacenadas por el navegador. Las peticiones tienen un timeout de 20 segundos y no se solapan. Cada respuesta válida sustituye el conjunto de datos completo; no se añaden filas al conjunto anterior. Los listeners y el temporizador se registran una sola vez.

La fecha y hora corresponden a la **última consulta y validación exitosas**, en la zona horaria del navegador. Google puede almacenar temporalmente el CSV publicado y tardar en reflejar una edición. Evitar el caché del navegador no elimina esa demora: una consulta exitosa no acredita que Google ya haya publicado la última edición de la hoja.

Los datos anteriores permanecen solo en memoria durante esa sesión. No se guardan registros en `localStorage`, IndexedDB ni archivos. Al cerrar o recargar el panel debe realizarse una nueva consulta.

### Mensajes y validación

- **Error de conexión:** fallo de red/CORS, timeout o respuesta HTTP fallida. Se conserva el último conjunto cargado y su fecha; el aviso indica que su vigencia no está confirmada.
- **Error de CSV:** estructura o cabeceras incorrectas, comillas inválidas, filas con un número de campos distinto de seis o codificación UTF-8 inválida. Se rechaza la respuesta completa y se conserva el último conjunto válido.
- **Respuesta sin datos ni cabeceras:** se informa por separado y se conserva el último conjunto válido, si existe.
- **Hoja válida sin registros:** cabeceras correctas con filas vacías o sin filas. Se acepta como resultado actual, se actualiza la fecha y se muestran cero registros; se retiran los datos anteriores.
- **Estados desconocidos:** no invalidan toda la consulta. Se conservan como **Sin estado válido**, con un aviso que identifica la línea y el N°. Se incluyen en el total, el anillo y el ranking, y disponen de una tarjeta para filtrarlos. Nunca se convierten en `EN PROCESO`. Se recortan espacios exteriores y se aceptan variantes de mayúsculas/minúsculas de los tres estados permitidos.
- **N° repetidos:** se reportan, sin eliminar filas. También se avisa de correlativos vacíos o no enteros. Los ceros iniciales no evitan la detección de duplicados.
- Se ignoran las filas completamente vacías. El lector acepta BOM, comas entre comillas, comillas escapadas, campos multilínea y saltos CRLF/LF/CR. Los textos de la hoja se escapan antes de insertarlos en HTML.

### Dependencias y categorías

La clave de agrupación combina **sigla y nombre de dependencia**. Si falta una sigla, solo se infiere cuando ese nombre tiene una única sigla candidata en la respuesta actual. Si hay varias candidatas, el registro se conserva en un grupo sin sigla y se genera un aviso. Un nombre vacío produce un grupo independiente por fila. Dos dependencias con la misma sigla y el mismo nombre no pueden distinguirse con estas seis columnas; para ese caso sería necesario un identificador adicional en la fuente.

La categorización temporal mantiene las reglas originales: las siglas de gobierno (`ASUN`, `COUN`, `THU`, `DEUN`, `COEL`) permanecen sin categoría y aparecen en **Todas**; la lista original de administración conserva su categoría; los nombres que comienzan por `FACULTAD` se clasifican como **Facultades**, y el resto como **Académico e investigación**. Las listas se encuentran en `data.js`.

Los KPIs y el avance de cabecera son globales. El anillo responde a categoría/dependencia; el ranking responde a categoría; la tabla combina estado, categoría, dependencia, búsqueda y ordenamiento, como en el panel original. El porcentaje SI usa todas las filas del ámbito correspondiente, incluidos los estados desconocidos, y se redondea al entero más próximo.

Al actualizar, se conservan los filtros cuyos valores siguen existiendo. Si desaparecen, se restablecen y se informa en pantalla. La búsqueda y el ordenamiento permanecen seleccionados. Todas las divisiones protegen el caso de cero registros.

## Pruebas automatizadas

Node.js solo se utiliza para estas pruebas de desarrollo; no interviene en el funcionamiento ni en la publicación del dashboard.

Con Node.js 18 o posterior, las 14 pruebas del procesamiento no requieren instalar paquetes:

```powershell
node --test tests/data.test.cjs
```

Para las pruebas de navegador, utiliza Node.js 22 o posterior e instala Playwright únicamente en desarrollo. En PowerShell se utiliza `npm.cmd` para evitar restricciones de ejecución de `npm.ps1`:

```powershell
npm.cmd install --no-save --package-lock=false playwright
node --test tests/browser.test.cjs
```

Las pruebas detectan Chrome o Edge en sus rutas habituales de Windows. Si no hay un navegador instalado, ejecuta `npx.cmd playwright install chromium`. En macOS/Linux utiliza `npm` y `npx`, sin `.cmd`. También puedes indicar un ejecutable mediante la variable de entorno `UNH_BROWSER_PATH`.

Se ejecutan seis escenarios de navegador con respuestas simuladas y un séptimo opcional con Google Sheets real. Cubren carga inicial, indicadores, filtros combinados, ordenamiento, temas, móvil, refresco manual y cada 60 segundos, ausencia de caché del navegador, peticiones concurrentes, conservación de filtros y datos, recuperación tras errores, timeout, hoja vacía, UTF-8 inválido, estados desconocidos, duplicados y escape de HTML. Las respuestas simuladas son pequeñas y solo se utilizan en pruebas.

Para incluir la consulta real desde el navegador:

```powershell
$env:UNH_LIVE_TEST = '1'
node --test tests/data.test.cjs tests/browser.test.cjs
```

La prueba real verifica CORS y la coherencia de los indicadores; guarda capturas de escritorio y móvil en `test-results/`, excluido de Git. Necesita conexión a Internet y puede fallar si Google Sheets no está disponible. No modifica la hoja. En la verificación del 18/12/2026 se recibieron **177 registros: 151 SI, 8 EN PROCESO y 18 NO**, agrupados en **46 dependencias**, con **85 %** de avance. Estas cifras documentan esa consulta; no se utilizan como fuente ni expectativa fija del programa.

## Antes de publicar en GitHub Pages

1. Abre el sitio por HTTP local y compara los indicadores con el **CSV publicado**, que puede llevar demora respecto del editor de Sheets. Comprueba fecha de consulta e indicador de carga.
2. Combina filtros de estado, categoría y dependencia, usa el buscador, cambia el orden de las columnas y prueba ambos temas y una pantalla móvil.
3. Con filtros seleccionados, pulsa **Actualizar datos** varias veces y espera al menos 60 segundos. Verifica que se conserven y que no aumente el número de registros por duplicación.
4. En las herramientas del navegador, desconecta la red y actualiza. Deben conservarse los datos y la fecha anteriores, con un aviso explícito. Reconecta y vuelve a actualizar para comprobar la recuperación.
5. Ejecuta las pruebas automatizadas para los casos de CSV inválido, filas vacías, estados desconocidos, duplicados y cambios en el número de filas, sin modificar la hoja original.
6. Publica los archivos de la raíz del proyecto, incluidos `index.html`, `Seguimiento_UNH.html`, `styles.css`, `config.js`, `data.js`, `dashboard.js` y `.nojekyll`. No publiques `node_modules` ni `test-results`. Los archivos de pruebas no son necesarios para servir el panel.
7. En el repositorio de GitHub, habilita Pages para la rama y carpeta donde estén los archivos. Abre la URL publicada, confirma que los recursos relativos cargan bajo la ruta del repositorio y repite la consulta, un filtro y la actualización manual. No hay paso de compilación ni configuración de secretos.
