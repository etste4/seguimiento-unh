// Solo desarrollo: Playwright y un navegador. No se carga desde el sitio publicado.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.UNH_PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '..');
const HEADER = 'N°,SIGLAS DEPENDENCIAS,DEPENDENCIA,SIGLAS SECCION,SECCION,Estado';
const sample = [HEADER,
  '1,OTI,OFICINA DE TECNOLOGÍA,S1,Gestión académica,SI',
  '2,OTI,OFICINA DE TECNOLOGÍA,S2,Gestión técnica,NO',
  '10,FCA,FACULTAD DE CIENCIAS,S3,Investigación,EN PROCESO',
  '3,ASUN,ASAMBLEA,S4,Asamblea,SI'
].join('\n');
const sampleNext = sample + '\n11,OTI,OFICINA DE TECNOLOGÍA,S5,Gestión adicional,SI';
let browser, server, base;

before(async () => {
  server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (error, data) => {
      if (error) { res.writeHead(404).end(); return; }
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'text/plain';
      res.writeHead(200, { 'Content-Type': `${mime}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(data);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const installed = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(file => fs.existsSync(file));
  const executablePath = process.env.UNH_BROWSER_PATH || installed;
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function setup({ body = sample, status = 200, timeout = 20000, hold = false, retryDelays } = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const network = { body, status, requests: [], hold, waiting: [], abort: false, headers: {}, active: new Set(), maxActive: 0 };
  page.on('request', request => {
    if (!request.url().startsWith('https://docs.google.com/')) return;
    network.active.add(request);
    network.maxActive = Math.max(network.maxActive, network.active.size);
  });
  page.on('requestfinished', request => network.active.delete(request));
  page.on('requestfailed', request => network.active.delete(request));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('**/config.js', async route => {
    let text = fs.readFileSync(path.join(root, 'config.js'), 'utf8').replace('TIMEOUT_MS: 20_000', `TIMEOUT_MS: ${timeout}`);
    if (retryDelays !== undefined) text = text.replace(/RETRY_DELAYS_MS: Object.freeze\(\[[^\]]*\]\)/, `RETRY_DELAYS_MS: Object.freeze(${JSON.stringify(retryDelays)})`);
    await route.fulfill({ contentType: 'text/javascript', body: text });
  });
  await page.route('https://docs.google.com/**', async route => {
    network.requests.push({ url: route.request().url(), headers: route.request().headers() });
    if (network.hold) await new Promise(resolve => network.waiting.push(resolve));
    if (network.abort) await route.abort('internetdisconnected');
    else await route.fulfill({ status: network.status, contentType: 'text/csv; charset=utf-8', body: network.body, headers: { 'Access-Control-Expose-Headers': 'Retry-After', ...network.headers } });
  });
  // Captura la configuración de fetch sin sustituir su ejecución real en el navegador.
  await page.addInitScript(() => {
    window.__fetchOptions = [];
    const nativeFetch = window.fetch;
    window.fetch = (url, options) => {
      window.__fetchOptions.push({ cache: options.cache, credentials: options.credentials });
      return nativeFetch(url, options);
    };
  });
  await page.clock.install();
  await page.goto(base + '/Seguimiento_UNH.html');
  return { context, page, network, errors };
}

const settled = page => page.waitForFunction(() => document.getElementById('refresh').disabled === false);
async function update(page, network, body = network.body, status = 200) {
  network.body = body; network.status = status;
  await page.locator('#refresh').click();
  await settled(page);
}

test('navegador: indicadores, filtros combinados, ranking, anillo, búsqueda, orden y tema', async () => {
  const { context, page, errors } = await setup();
  try {
    await settled(page);
    assert.equal(await page.locator('#hN').textContent(), '4');
    assert.equal(await page.locator('#hD').textContent(), '3');
    assert.equal(await page.locator('#hP').textContent(), '50');
    assert.equal(await page.locator('#kpis [data-k="WIP"] .v').textContent(), '1');
    assert.equal(await page.locator('#donut circle[data-k]').count(), 3);
    assert.equal(await page.locator('#rank .row').count(), 3);
    assert.equal(await page.locator('#rank .row').first().locator('.pc').textContent(), '0%');

    await page.locator('#cats [data-c="Administración"]').click();
    assert.equal(await page.locator('#cnt').textContent(), '2 de 4 secciones');
    assert.equal(await page.locator('#sel option').count(), 2);
    await page.locator('#rank .row').click();
    assert.notEqual(await page.locator('#sel').inputValue(), '');
    await page.locator('#kpis [data-k="SI"]').click();
    await page.locator('#q').fill('gestion');
    assert.equal(await page.locator('#cnt').textContent(), '1 de 4 secciones');
    assert.equal(await page.locator('#dC').textContent(), '2');

    await page.locator('#clr').click();
    await page.locator('th[data-k="n"]').click();
    assert.deepEqual(await page.locator('#tb tr td:first-child').allTextContents(), ['10', '3', '2', '1']);
    await page.locator('th[data-k="n"]').press('Enter');
    assert.deepEqual(await page.locator('#tb tr td:first-child').allTextContents(), ['1', '2', '3', '10']);
    await page.locator('#legend [data-k="NO"]').click();
    assert.equal(await page.locator('#cnt').textContent(), '1 de 4 secciones');
    await page.locator('#donut [data-k="SI"]').dispatchEvent('click');
    assert.equal(await page.locator('#cnt').textContent(), '2 de 4 secciones');
    await page.locator('#theme').click();
    const theme = await page.locator('html').getAttribute('data-theme');
    await page.locator('#theme').click();
    assert.notEqual(await page.locator('html').getAttribute('data-theme'), theme);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: consulta inicial/manual/60s, caché, concurrencia, filtros y eventos sin duplicación', async () => {
  const { context, page, network, errors } = await setup({ hold: true, timeout: 120000 });
  try {
    await page.waitForFunction(() => document.getElementById('refresh').disabled);
    assert.equal(await page.locator('#loading').isVisible(), true);
    assert.equal(await page.locator('#hN').textContent(), '—');
    await page.clock.fastForward(60000);
    assert.equal(network.requests.length, 1, 'el intervalo no solapa una petición en curso');
    network.hold = false;
    network.waiting.splice(0).forEach(resolve => resolve());
    await settled(page);
    const dep = (await page.locator('#sel option').allTextContents()).findIndex(text => text.includes('OTI'));
    await page.locator('#cats [data-c="Administración"]').click();
    await page.locator('#sel').selectOption({ index: dep });
    const selected = await page.locator('#sel').inputValue();
    await page.locator('#q').fill('gestion');
    await page.locator('#kpis [data-k="SI"]').click();
    await page.locator('th[data-k="n"]').click();
    await update(page, network, sampleNext);
    assert.equal(await page.locator('#hN').textContent(), '5');
    assert.equal(await page.locator('#hP').textContent(), '60');
    assert.equal(await page.locator('#sel').inputValue(), selected);
    assert.equal(await page.locator('#q').inputValue(), 'gestion');
    assert.equal(await page.locator('#kpis [data-k="SI"]').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await page.locator('#tb tr td:first-child').allTextContents(), ['11', '1']);
    for (let i = 0; i < 3; i++) await update(page, network);
    assert.equal(await page.locator('#hN').textContent(), '5');
    assert.equal(await page.locator('#tb tr').count(), 2);
    await page.locator('#kpis [data-k="SI"]').click();
    assert.equal(await page.locator('#kpis [data-k="SI"]').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#cnt').textContent(), '3 de 5 secciones');
    const before = network.requests.length;
    network.body = sample;
    await page.clock.fastForward(60000);
    await page.waitForFunction(() => document.getElementById('hN').textContent === '4');
    assert.equal(network.requests.length, before + 1, 'un solo temporizador activo');
    assert.equal(await page.locator('#cnt').textContent(), '2 de 4 secciones');
    assert.equal(new Set(network.requests.map(req => new URL(req.url).searchParams.get('_consulta'))).size, network.requests.length);
    assert.ok((await page.evaluate(() => window.__fetchOptions)).every(options => options.cache === 'no-store' && options.credentials === 'omit'));
    assert.ok(await page.locator('#lastSuccess').getAttribute('datetime'));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: fallos de red/HTTP/CSV/UTF-8/ausencia conservan datos y fecha; hoja vacía los limpia', async () => {
  const { context, page, network, errors } = await setup({ retryDelays: [] });
  try {
    await settled(page);
    const date = await page.locator('#lastSuccess').getAttribute('datetime');
    for (const [body, status, pattern] of [
      ['No disponible', 503, /Error de conexión/],
      ['<html>Acceso restringido</html>', 200, /Error de CSV/],
      [HEADER + '\n1,A,A,S,"sin cerrar,SI', 200, /Error de CSV/],
      [Buffer.from([0xff, 0xfe]), 200, /UTF-8/],
      ['', 200, /Sin datos en la respuesta/]
    ]) {
      await update(page, network, body, status);
      assert.match(await page.locator('#syncDetail').textContent(), pattern);
      assert.equal(await page.locator('#syncMessage').textContent(), 'No se pudo actualizar. Mostrando datos de la última consulta exitosa');
      assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'error');
      assert.equal(await page.locator('#hN').textContent(), '4');
      assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    }
    network.abort = true;
    await update(page, network);
    assert.match(await page.locator('#syncDetail').textContent(), /Error de conexión/);
    assert.equal(await page.locator('#hN').textContent(), '4');
    network.abort = false;
    await page.clock.fastForward(1000);
    await update(page, network, HEADER);
    assert.equal(await page.locator('#hN').textContent(), '0');
    assert.equal(await page.locator('#hP').textContent(), '0');
    assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'empty');
    assert.match(await page.locator('#syncDetail').textContent(), /no hay registros/);
    assert.notEqual(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    assert.equal(await page.locator('#donut [data-k]').count(), 0);
    assert.doesNotMatch(await page.locator('#hM').innerHTML(), /NaN|Infinity/);
    await update(page, network, sample);
    assert.equal(await page.locator('#hN').textContent(), '4');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: timeout y primer acceso sin conexión no presentan ceros como datos reales', async () => {
  const { context, page, network, errors } = await setup({ hold: true, timeout: 2000, retryDelays: [] });
  try {
    await page.waitForFunction(() => document.getElementById('refresh').disabled);
    await page.clock.fastForward(2001);
    await settled(page);
    assert.match(await page.locator('#syncDetail').textContent(), /tiempo de espera/);
    assert.match(await page.locator('#syncMessage').textContent(), /Todavía no hay datos cargados/);
    assert.equal(await page.locator('#hN').textContent(), '—');
    assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), null);
    assert.equal(await page.locator('#loading').isVisible(), false);
    network.hold = false;
    network.waiting.splice(0).forEach(resolve => resolve());
    await update(page, network);
    assert.equal(await page.locator('#hN').textContent(), '4');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: duplicados, estados inválidos, nombres ambiguos y HTML no ejecutable', async () => {
  const body = [HEADER,
    '1,A,OFICINA,S,"<img src=x onerror=window.__injected=1>",PENDIENTE',
    '1,B,OFICINA,T,Texto,SI',
    '2,,OFICINA,U,Texto,NO',
    '3,,,V,Texto,EN PROCESO'
  ].join('\n');
  const { context, page, network, errors } = await setup({ body });
  try {
    await settled(page);
    assert.equal(await page.locator('#hN').textContent(), '4');
    assert.equal(await page.locator('#hD').textContent(), '4');
    assert.equal(await page.locator('#hP').textContent(), '25');
    assert.equal(await page.locator('#kpis [data-k="WIP"] .v').textContent(), '1');
    assert.equal(await page.locator('#kpis [data-k="UNKNOWN"] .v').textContent(), '1');
    await page.locator('#toggleDetails').click();
    assert.equal(await page.locator('#validation').isVisible(), true);
    await page.locator('#validation summary').click();
    assert.match(await page.locator('#validationList').textContent(), /duplicado/);
    assert.match(await page.locator('#validationList').textContent(), /ambiguo/);
    assert.equal(await page.locator('#tb img').count(), 0);
    assert.equal(await page.evaluate(() => window.__injected), undefined);
    await page.locator('#kpis [data-k="UNKNOWN"]').click();
    assert.equal(await page.locator('#cnt').textContent(), '1 de 4 secciones');
    await page.locator('#sel').selectOption({ index: 1 });
    await update(page, network, sample);
    assert.equal(await page.locator('#kpis [data-k="UNKNOWN"]').count(), 0);
    assert.equal(await page.locator('#validation').isVisible(), false);
    assert.equal(await page.locator('#sel').inputValue(), '');
    assert.match(await page.locator('#filterNotice').textContent(), /dependencia, estado/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: entrada index y vista móvil sin desbordamiento de la página', async () => {
  const { context, page, errors } = await setup();
  try {
    await page.goto(base);
    await page.waitForURL('**/seguimiento-archivistico.html');
    await page.locator('#tbody tr').first().waitFor({ state: 'attached' });
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.locator('[data-theme-set="dark"]').click();
    assert.ok(await page.locator('html').getAttribute('data-theme'));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: tres mensajes de éxito, dos fechas y ningún repintado si las seis columnas no cambian', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos cargados correctamente');
    const initial = await page.locator('#lastSuccess').getAttribute('datetime');
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null, 'primera carga es referencia, no edición detectada');
    await page.locator('#cats [data-c="Administración"]').click();
    await page.locator('#rank .row').click();
    const selected = await page.locator('#sel').inputValue();
    await page.locator('#kpis [data-k="SI"]').click();
    await page.locator('#q').fill('gestion');
    await page.locator('th[data-k="n"]').click();
    await page.evaluate(() => {
      window.__nodes = ['#kpis button', '#donut circle', '#legend button', '#cats button', '#rank button', '#sel option', '#tb tr'].map(selector => [selector, document.querySelector(selector)]);
    });
    await page.clock.fastForward(1000);
    await update(page, network, '\uFEFF' + sample.replaceAll('\n', '\r\n') + '\r\n,,,,,\r\n');
    assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
    assert.notEqual(await page.locator('#lastSuccess').getAttribute('datetime'), initial);
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null);
    assert.ok(await page.evaluate(() => window.__nodes.every(([selector, node]) => document.querySelector(selector) === node)));

    await page.clock.fastForward(1000);
    await update(page, network, sampleNext);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos actualizados correctamente');
    const changed = await page.locator('#lastChange').getAttribute('datetime');
    assert.equal(changed, await page.locator('#lastSuccess').getAttribute('datetime'));
    assert.equal(await page.locator('#sel').inputValue(), selected);
    assert.equal(await page.locator('#q').inputValue(), 'gestion');
    assert.deepEqual(await page.locator('#tb tr td:first-child').allTextContents(), ['11', '1']);
    await page.evaluate(() => { window.__lastRow = document.querySelector('#tb tr'); });
    await page.clock.fastForward(1000);
    await update(page, network);
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), changed);
    assert.notEqual(await page.locator('#lastSuccess').getAttribute('datetime'), changed);
    assert.ok(await page.evaluate(() => document.querySelector('#tb tr') === window.__lastRow));

    const latestSuccess = await page.locator('#lastSuccess').getAttribute('datetime');
    await update(page, network, 'CSV INVÁLIDO');
    assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), latestSuccess);
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), changed);
    await update(page, network, sampleNext);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
    assert.ok(await page.evaluate(() => document.querySelector('#tb tr') === window.__lastRow));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: reordenar registros cuenta como cambio aunque los indicadores sean iguales', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    const [head, ...rows] = sample.split('\n');
    await update(page, network, [head, ...rows.reverse()].join('\n'));
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos actualizados correctamente');
    assert.equal(await page.locator('#hN').textContent(), '4');
    assert.equal(await page.locator('#hP').textContent(), '50');
    assert.ok(await page.locator('#lastChange').getAttribute('datetime'));
    await update(page, network, HEADER);
    const emptied = await page.locator('#lastChange').getAttribute('datetime');
    assert.equal(await page.locator('#hN').textContent(), '0');
    await update(page, network, HEADER + '\n,,,,,');
    assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), emptied);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

const retrying = (page, number) => page.waitForFunction(n => document.getElementById('dataStatus').dataset.state === 'retrying' && document.getElementById('syncDetail').textContent.includes(`Reintento ${n} de`), number);

test('navegador: un fallo de red temporal reintenta y conserva los nodos al recibir los mismos datos', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    const date = await page.locator('#lastSuccess').getAttribute('datetime');
    await page.evaluate(() => { window.__rowBeforeNetworkError = document.querySelector('#tb tr'); });
    network.abort = true;
    await page.locator('#refresh').click();
    await retrying(page, 1);
    assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    network.abort = false;
    await page.clock.fastForward(5000);
    await settled(page);
    assert.equal(network.requests.length, 3);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
    assert.ok(await page.evaluate(() => document.querySelector('#tb tr') === window.__rowBeforeNetworkError));
    assert.notEqual(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null);
    assert.equal(network.maxActive, 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: filas vacías actualizan solo las líneas de los avisos sin cambiar datos ni filtros', async () => {
  const row = '1,A,OFICINA,S,SECCION,PENDIENTE';
  const { context, page, network, errors } = await setup({ body: HEADER + '\n' + row });
  try {
    await settled(page);
    await page.locator('#kpis [data-k="UNKNOWN"]').click();
    await page.evaluate(() => { window.__rowBeforeBlank = document.querySelector('#tb tr'); });
    await update(page, network, HEADER + '\n,,,,,\n' + row);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
    assert.match(await page.locator('#validationList').textContent(), /Línea 3/);
    assert.ok(await page.evaluate(() => document.querySelector('#tb tr') === window.__rowBeforeBlank));
    assert.equal(await page.locator('#kpis [data-k="UNKNOWN"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: reintentos a 5 y 10 segundos conservan filtros y fechas, sin consultas simultáneas', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    await page.locator('#cats [data-c="Administración"]').click();
    await page.locator('#rank .row').click();
    const selected = await page.locator('#sel').inputValue();
    await page.locator('#kpis [data-k="SI"]').click();
    await page.locator('#q').fill('gestion');
    const date = await page.locator('#lastSuccess').getAttribute('datetime');
    network.status = 503;
    await page.locator('#refresh').click();
    await retrying(page, 1);
    assert.equal(await page.locator('#syncMessage').textContent(), 'No se pudo actualizar. Mostrando datos de la última consulta exitosa');
    assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    assert.equal(await page.locator('#refresh').isDisabled(), true);
    await page.evaluate(() => {
      document.getElementById('refresh').dispatchEvent(new Event('click'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('pageshow'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(4000);
    assert.equal(network.requests.length, 2);
    await page.clock.fastForward(1000);
    await retrying(page, 2);
    assert.equal(network.requests.length, 3);
    assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    network.status = 200; network.body = sampleNext;
    await page.clock.fastForward(9000);
    assert.equal(network.requests.length, 3);
    await page.clock.fastForward(1000);
    await settled(page);
    assert.equal(network.requests.length, 4);
    assert.equal(network.maxActive, 1);
    assert.equal(await page.locator('#hN').textContent(), '5');
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos actualizados correctamente');
    assert.equal(await page.locator('#sel').inputValue(), selected);
    assert.equal(await page.locator('#q').inputValue(), 'gestion');
    assert.equal(await page.locator('#kpis [data-k="SI"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#cnt').textContent(), '2 de 5 secciones');
    assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), await page.locator('#lastChange').getAttribute('datetime'));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: agota dos reintentos y espera 60 segundos antes de un nuevo ciclo', async () => {
  const { context, page, network, errors } = await setup({ status: 503 });
  try {
    await retrying(page, 1);
    await page.clock.fastForward(5000);
    await retrying(page, 2);
    await page.clock.fastForward(10000);
    await settled(page);
    assert.equal(network.requests.length, 3);
    assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'error');
    assert.equal(await page.locator('#hN').textContent(), '—');
    assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), null);
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null);
    assert.match(await page.locator('#syncMessage').textContent(), /Todavía no hay datos cargados/);
    network.status = 200;
    await page.clock.fastForward(59000);
    assert.equal(network.requests.length, 3);
    await page.clock.fastForward(1000);
    await settled(page);
    assert.equal(network.requests.length, 4);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos cargados correctamente');
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: cada intento dispone de 20 segundos y se recupera tras dos timeouts', async () => {
  const { context, page, network, errors } = await setup({ hold: true });
  try {
    await page.waitForFunction(() => window.__fetchOptions.length === 1);
    await page.clock.fastForward(19000);
    assert.equal(network.requests.length, 1);
    assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'loading');
    await page.clock.fastForward(1000);
    await retrying(page, 1);
    assert.match(await page.locator('#syncDetail').textContent(), /20 segundos/);
    await page.clock.fastForward(5000);
    await page.waitForFunction(() => window.__fetchOptions.length === 2);
    await page.clock.fastForward(19000);
    assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'loading');
    await page.clock.fastForward(1000);
    await retrying(page, 2);
    network.hold = false;
    network.waiting.splice(0).forEach(resolve => resolve());
    await page.clock.fastForward(10000);
    await settled(page);
    assert.equal(network.requests.length, 3);
    assert.equal(await page.locator('#hN').textContent(), '4');
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos cargados correctamente');
    assert.equal(network.maxActive, 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: no reintenta errores permanentes ni respuestas CSV inválidas', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    for (const [body, status] of [['Prohibido', 403], ['No encontrado', 404], ['HTML o CSV inválido', 200], ['', 200]]) {
      const before = network.requests.length;
      await update(page, network, body, status);
      await page.clock.fastForward(15000);
      assert.equal(network.requests.length, before + 1);
      assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'error');
      assert.equal(await page.locator('#hN').textContent(), '4');
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: respeta Retry-After en segundos o fecha antes de reintentar', async () => {
  for (const format of ['seconds', 'date']) {
    const { context, page, network, errors } = await setup();
    try {
      await settled(page);
      network.headers = { 'Retry-After': format === 'seconds' ? '12' : await page.evaluate(() => new Date(Date.now() + 12000).toUTCString()) };
      network.status = 429;
      await page.locator('#refresh').click();
      await retrying(page, 1);
      assert.match(await page.locator('#syncDetail').textContent(), /en 1[12] segundos/, 'Retry-After debe ser accesible por CORS y superar el backoff de 5 s');
      network.status = 200; network.headers = {};
      await page.clock.fastForward(10000);
      assert.equal(network.requests.length, 2);
      await page.clock.fastForward(2000);
      await settled(page);
      assert.equal(network.requests.length, 3);
      assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('navegador: Retry-After largo aplaza también consultas manuales y de recuperación', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    network.status = 503; network.headers = { 'Retry-After': '90' };
    await update(page, network, 'Servicio ocupado', 503);
    assert.match(await page.locator('#syncDetail').textContent(), /servidor solicita esperar hasta/);
    assert.equal(network.requests.length, 2);
    assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'error');
    network.status = 200; network.body = sample; network.headers = {};
    await page.clock.fastForward(10000);
    await page.locator('#refresh').click();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    assert.equal(network.requests.length, 2);
    await page.clock.fastForward(79000);
    assert.equal(network.requests.length, 2);
    await page.clock.fastForward(1000);
    await settled(page);
    assert.equal(network.requests.length, 3);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: volver a una pestaña antigua y reconectar producen una sola consulta y un solo ciclo', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('pageshow'));
      document.dispatchEvent(new Event('visibilitychange'));
      window.__visibility = 'hidden';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__visibility });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(120000);
    assert.equal(network.requests.length, 1, 'una pestaña oculta espera a volver a ser visible');
    network.hold = true;
    await page.evaluate(() => {
      window.__visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      window.dispatchEvent(new Event('online'));
    });
    await page.waitForFunction(() => window.__fetchOptions.length === 2);
    assert.equal(network.requests.length, 2);
    network.hold = false; network.waiting.splice(0).forEach(resolve => resolve());
    await settled(page);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(network.requests.length, 2, 'los datos recién consultados no se vuelven a solicitar');
    await page.clock.fastForward(59000);
    assert.equal(network.requests.length, 2);
    await page.clock.fastForward(1000);
    await settled(page);
    assert.equal(network.requests.length, 3);
    assert.equal(network.maxActive, 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: recupera la conexión después de un fallo sin esperar 60 segundos ni duplicar eventos', async () => {
  const { context, page, network, errors } = await setup({ status: 403 });
  try {
    await settled(page);
    assert.equal(network.requests.length, 1);
    await context.setOffline(true);
    await page.locator('#refresh').click();
    await settled(page);
    assert.equal(network.requests.length, 1, 'sin conexión no se lanzan descargas');
    network.status = 200;
    await context.setOffline(false);
    await settled(page);
    await page.waitForFunction(() => document.getElementById('hN').textContent === '4');
    await page.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('pageshow'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(network.requests.length, 2);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos cargados correctamente');
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('barra compacta: carga, hora, detalles cerrados y controles accesibles sin perder información', async () => {
  const { context, page, network, errors } = await setup({ hold: true });
  try {
    assert.equal(await page.locator('#syncBrief').textContent(), 'Consultando datos');
    assert.equal(await page.locator('#loading').isVisible(), true);
    assert.equal(await page.locator('#lastSuccessTime').textContent(), '—');
    assert.equal(await page.locator('#syncDetails').isVisible(), false);
    assert.equal(await page.locator('#toggleDetails').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#syncWarning').isVisible(), false);
    network.hold = false; network.waiting.splice(0).forEach(resolve => resolve());
    await settled(page);
    assert.equal(await page.locator('#syncBrief').textContent(), 'Datos cargados');
    assert.match(await page.locator('#lastSuccessTime').textContent(), /^\d{2}:\d{2}:\d{2}$/);
    assert.equal(await page.locator('#lastSuccessTime').getAttribute('datetime'), await page.locator('#lastSuccess').getAttribute('datetime'));
    assert.match(await page.locator('#lastSuccessTime').getAttribute('aria-label'), /Última consulta exitosa/);
    assert.equal(await page.locator('#syncDetail').isVisible(), false);
    assert.doesNotMatch(await page.locator('#dataStatus').innerText(), /CSV|Google Sheets|60 segundos|secciones/);
    await page.locator('#toggleDetails').press('Enter');
    assert.equal(await page.locator('#toggleDetails').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#syncDetails').isVisible(), true);
    const details = await page.locator('#syncDetails').innerText();
    assert.match(details, /4 secciones/);
    assert.match(details, /Última consulta exitosa/);
    assert.match(details, /Último cambio detectado/);
    assert.match(details, /60 segundos/);
    assert.match(details, /no indican cuándo se editó Google Sheets/);
    await page.clock.fastForward(1000);
    await update(page, network);
    assert.equal(await page.locator('#syncBrief').textContent(), 'Sin cambios detectados');
    assert.equal(await page.locator('#syncDetails').isVisible(), true, 'la actualización respeta la expansión elegida');
    await update(page, network, sampleNext);
    assert.equal(await page.locator('#syncBrief').textContent(), 'Datos cargados');
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos actualizados correctamente');
    assert.ok(await page.locator('#lastChange').getAttribute('datetime'));
    await page.locator('#toggleDetails').press('Space');
    assert.equal(await page.locator('#syncDetails').isVisible(), false);
    assert.equal(await page.locator('#detailsLabel').textContent(), 'Ver detalles');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('barra compacta: advertencia de datos anteriores visible con detalles cerrados y durante reintentos', async () => {
  const { context, page, network, errors } = await setup();
  try {
    await settled(page);
    const date = await page.locator('#lastSuccessTime').getAttribute('datetime');
    network.status = 503;
    await page.locator('#refresh').click();
    await retrying(page, 1);
    assert.equal(await page.locator('#syncBrief').textContent(), 'Error de actualización');
    assert.equal(await page.locator('#syncWarning').isVisible(), true);
    assert.equal(await page.locator('#syncWarning').textContent(), 'Mostrando datos anteriores');
    assert.equal(await page.locator('#syncDetails').isVisible(), false);
    assert.equal(await page.locator('#lastSuccessTime').getAttribute('datetime'), date);
    await page.locator('#toggleDetails').click();
    assert.match(await page.locator('#syncDetails').innerText(), /HTTP 503/);
    assert.match(await page.locator('#syncDetails').innerText(), /Reintento 1 de 2/);
    await page.locator('#toggleDetails').click();
    network.hold = true; network.status = 200;
    await page.clock.fastForward(5000);
    await page.waitForFunction(() => document.getElementById('dataStatus').dataset.state === 'loading');
    assert.equal(await page.locator('#syncBrief').textContent(), 'Consultando datos');
    assert.equal(await page.locator('#syncWarning').isVisible(), true, 'la advertencia no desaparece durante el reintento');
    network.hold = false; network.waiting.splice(0).forEach(resolve => resolve());
    await settled(page);
    assert.equal(await page.locator('#syncBrief').textContent(), 'Sin cambios detectados');
    assert.equal(await page.locator('#syncWarning').isVisible(), false);
    await update(page, network, '<html>Respuesta incorrecta</html>');
    assert.equal(await page.locator('#syncBrief').textContent(), 'Error de actualización');
    assert.equal(await page.locator('#syncWarning').isVisible(), true);
    assert.equal(await page.locator('#syncDetails').isVisible(), false);
    await page.locator('#toggleDetails').click();
    assert.match(await page.locator('#syncDetails').innerText(), /Error de CSV/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('barra compacta: primer acceso fallido informa que no hay datos sin fingir una carga anterior', async () => {
  const { context, page, errors } = await setup({ status: 403 });
  try {
    await settled(page);
    assert.equal(await page.locator('#syncBrief').textContent(), 'Error de actualización');
    assert.equal(await page.locator('#syncWarning').isVisible(), true);
    assert.equal(await page.locator('#syncWarning').textContent(), 'Todavía no hay datos cargados');
    assert.equal(await page.locator('#lastSuccessTime').textContent(), '—');
    assert.equal(await page.locator('#lastSuccessTime').getAttribute('datetime'), null);
    assert.equal(await page.locator('#syncDetails').isVisible(), false);
    assert.doesNotMatch(await page.locator('.sync-line').innerText(), /Mostrando datos anteriores/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('barra compacta: avisos de validación señalados y accesibles en el panel expandible', async () => {
  const body = HEADER + '\n1,A,OFICINA,S,SECCION,PENDIENTE\n1,A,OFICINA,T,SECCION,SI';
  const { context, page, network, errors } = await setup({ body });
  try {
    await settled(page);
    assert.equal(await page.locator('#validationBadge').isVisible(), true);
    assert.match(await page.locator('#toggleDetails').innerText(), /2 aviso/);
    assert.equal(await page.locator('#dataStatus').getAttribute('data-has-warnings'), 'true');
    assert.equal(await page.locator('#validationList').isVisible(), false);
    await page.locator('#toggleDetails').press('Enter');
    await page.locator('#validation summary').press('Enter');
    assert.equal(await page.locator('#validationList').isVisible(), true);
    assert.match(await page.locator('#validationList').innerText(), /estado no reconocido/);
    assert.match(await page.locator('#validationList').innerText(), /duplicado/);
    await update(page, network, sample);
    assert.equal(await page.locator('#validationBadge').isVisible(), false);
    assert.equal(await page.locator('#validation').isVisible(), false);
    assert.equal(await page.locator('#syncDetails').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('barra compacta: escritorio y móvil sin desbordamientos, con detalles y ambos temas', async () => {
  const { context, page, network, errors } = await setup({ retryDelays: [] });
  try {
    await settled(page);
    await update(page, network);
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((root, value) => { root.dataset.theme = value; }, theme);
      for (const width of [320, 375, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const compactHeight = (await page.locator('#dataStatus').boundingBox()).height;
        assert.ok(compactHeight <= (width <= 600 ? 100 : 80), `barra demasiado alta: ${width}px, ${compactHeight}px`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        for (const selector of ['#syncBrief', '#lastSuccessTime', '#refresh', '#toggleDetails']) {
          const rect = await page.locator(selector).boundingBox();
          assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width, selector + ' fuera de la pantalla');
        }
        if (theme === 'light' && [390, 1280].includes(width)) {
          fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
          await page.locator('#dataStatus').screenshot({ path: path.join(root, 'test-results', `status-compact-${width}.png`) });
        }
        await page.locator('#toggleDetails').click();
        assert.equal(await page.locator('#syncDetails').isVisible(), true);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        await page.locator('#toggleDetails').click();
      }
    }
    await page.setViewportSize({ width: 320, height: 900 });
    await update(page, network, 'Servicio no disponible', 503);
    assert.equal(await page.locator('#syncWarning').isVisible(), true);
    assert.ok((await page.locator('#dataStatus').boundingBox()).height <= 120);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Google Sheets real: CORS, UTF-8, respuesta publicada y coherencia de indicadores', { skip: process.env.UNH_LIVE_TEST !== '1' }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(base + '/Seguimiento_UNH.html');
    await settled(page);
    const status = await page.locator('#syncMessage').textContent();
    assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'success', status);
    const total = Number(await page.locator('#hN').textContent());
    const si = Number(await page.locator('#kpis [data-k="SI"] .v').textContent());
    const wip = Number(await page.locator('#kpis [data-k="WIP"] .v').textContent());
    const no = Number(await page.locator('#kpis [data-k="NO"] .v').textContent());
    assert.ok(total > 0);
    assert.equal(si + wip + no + (await page.locator('#kpis [data-k="UNKNOWN"] .v').count() ? Number(await page.locator('#kpis [data-k="UNKNOWN"] .v').textContent()) : 0), total);
    assert.equal(Number(await page.locator('#hP').textContent()), Math.round(si / total * 100));
    assert.equal(await page.locator('#tb tr').count(), total);
    assert.doesNotMatch(await page.locator('#tb').textContent(), /\uFFFD/);
    console.log(`Google Sheets: ${total} registros, ${si} SI, ${wip} EN PROCESO, ${no} NO, ${await page.locator('#hD').textContent()} dependencias.`);
    assert.equal(await page.locator('#syncMessage').textContent(), 'Datos cargados correctamente');
    assert.equal(await page.locator('#lastChange').getAttribute('datetime'), null);
    await page.evaluate(() => { window.__liveRow = document.querySelector('#tb tr'); });
    await page.locator('#refresh').click();
    await settled(page);
    const result = await page.locator('#dataStatus').getAttribute('data-result');
    assert.ok(['changed', 'unchanged'].includes(result));
    if (result === 'unchanged') {
      assert.equal(await page.locator('#syncMessage').textContent(), 'Sin cambios detectados en los datos publicados');
      assert.ok(await page.evaluate(() => document.querySelector('#tb tr') === window.__liveRow));
    } else {
      assert.equal(await page.locator('#syncMessage').textContent(), 'Datos actualizados correctamente');
      assert.ok(await page.locator('#lastChange').getAttribute('datetime'));
    }
    console.log(`Segunda consulta real: ${result}; ${await page.locator('#syncMessage').textContent()}.`);
    fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
    await page.screenshot({ path: path.join(root, 'test-results', 'dashboard-desktop.png'), fullPage: true });
    await page.locator('#theme').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(root, 'test-results', 'dashboard-mobile.png'), fullPage: true });
  } finally { await context.close(); }
});
