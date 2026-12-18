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

async function setup({ body = sample, status = 200, timeout = 20000, hold = false } = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const network = { body, status, requests: [], hold, waiting: [], abort: false };
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('**/config.js', async route => {
    const text = fs.readFileSync(path.join(root, 'config.js'), 'utf8').replace('TIMEOUT_MS: 20_000', `TIMEOUT_MS: ${timeout}`);
    await route.fulfill({ contentType: 'text/javascript', body: text });
  });
  await page.route('https://docs.google.com/**', async route => {
    network.requests.push({ url: route.request().url(), headers: route.request().headers() });
    if (network.hold) await new Promise(resolve => network.waiting.push(resolve));
    if (network.abort) await route.abort('internetdisconnected');
    else await route.fulfill({ status: network.status, contentType: 'text/csv; charset=utf-8', body: network.body });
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
  const { context, page, network, errors } = await setup({ hold: true });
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
  const { context, page, network, errors } = await setup();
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
      assert.match(await page.locator('#syncMessage').textContent(), pattern);
      assert.match(await page.locator('#syncMessage').textContent(), /vigencia no está confirmada/);
      assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'error');
      assert.equal(await page.locator('#hN').textContent(), '4');
      assert.equal(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    }
    network.abort = true;
    await update(page, network);
    assert.match(await page.locator('#syncMessage').textContent(), /Error de conexión/);
    assert.equal(await page.locator('#hN').textContent(), '4');
    network.abort = false;
    await page.clock.fastForward(1000);
    await update(page, network, HEADER);
    assert.equal(await page.locator('#hN').textContent(), '0');
    assert.equal(await page.locator('#hP').textContent(), '0');
    assert.equal(await page.locator('#dataStatus').getAttribute('data-state'), 'empty');
    assert.match(await page.locator('#syncMessage').textContent(), /no hay registros/);
    assert.notEqual(await page.locator('#lastSuccess').getAttribute('datetime'), date);
    assert.equal(await page.locator('#donut [data-k]').count(), 0);
    assert.doesNotMatch(await page.locator('#hM').innerHTML(), /NaN|Infinity/);
    await update(page, network, sample);
    assert.equal(await page.locator('#hN').textContent(), '4');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('navegador: timeout y primer acceso sin conexión no presentan ceros como datos reales', async () => {
  const { context, page, network, errors } = await setup({ hold: true, timeout: 2000 });
  try {
    await page.waitForFunction(() => document.getElementById('refresh').disabled);
    await page.clock.fastForward(2001);
    await settled(page);
    assert.match(await page.locator('#syncMessage').textContent(), /tiempo de espera/);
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
    await page.waitForURL('**/Seguimiento_UNH.html');
    await settled(page);
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.locator('#theme').click();
    assert.ok(await page.locator('html').getAttribute('data-theme'));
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
    fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
    await page.screenshot({ path: path.join(root, 'test-results', 'dashboard-desktop.png'), fullPage: true });
    await page.locator('#theme').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(root, 'test-results', 'dashboard-mobile.png'), fullPage: true });
  } finally { await context.close(); }
});
