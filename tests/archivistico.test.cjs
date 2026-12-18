// Solo desarrollo: integración del rediseño con el transporte y el lector compartido.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.UNH_PLAYWRIGHT_MODULE || 'playwright');
const { parseSheet } = require('../data.js');
const root = path.resolve(__dirname, '..');
const HEADER = 'N°,SIGLAS DEPENDENCIAS,DEPENDENCIA,SIGLAS SECCION,SECCION,Estado';
const sample = [HEADER,
  '4,DEUN,DEFENSORÍA UNIVERSITARIA,DEUN,DEFENSORÍA UNIVERSITARIA,EN PROCESO',
  '25,URH,UNIDAD DE RECURSOS HUMANOS,URH,UNIDAD DE RECURSOS HUMANOS,NO',
  '26,URH,UNIDAD DE RECURSOS HUMANOS,UFGE,"Gestión, empleo y desarrollo",EN PROCESO',
  '60,FCED,FACULTAD DE CIENCIAS DE LA EDUCACIÓN,FCED,FACULTAD DE CIENCIAS DE LA EDUCACIÓN,SI',
  '61,FCED,FACULTAD DE CIENCIAS DE LA EDUCACIÓN,EP,ESCUELA PROFESIONAL,SI',
  '9,OTI,OFICINA DE TECNOLOGÍA,OTI,OFICINA DE TECNOLOGÍA,SI'
].join('\n');
const next = sample.replace('UNIDAD DE RECURSOS HUMANOS,NO', 'UNIDAD DE RECURSOS HUMANOS,SI');
let server, browser, base;
before(async () => {
  server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
    fs.readFile(file, (error, body) => {
      if (error) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'text/plain') + '; charset=utf-8' }).end(body);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.UNH_BROWSER_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});
after(async () => { await browser?.close(); if (server) await new Promise(resolve => server.close(resolve)); });

async function setup({ body = sample, status = 200, width = 1440, live = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'dark' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const net = { body, status, calls: [], headers: {}, hold: false, waiting: [] };
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  if (!live) {
    await page.route('https://docs.google.com/**', async route => {
      net.calls.push({ url: route.request().url(), at: await page.evaluate(() => Date.now()) });
      if (net.hold) await new Promise(resolve => net.waiting.push(resolve));
      await route.fulfill({ status: net.status, body: net.body, contentType: 'text/csv; charset=utf-8', headers: { 'Access-Control-Expose-Headers':'Retry-After', ...net.headers } });
    });
    await page.clock.install();
  }
  await page.addInitScript(() => {
    window.__responses = [];
    const nativeFetch = window.fetch;
    window.fetch = async (url, options) => {
      const response = await nativeFetch(url, options);
      if (response.ok) window.__responses.push({ url: String(url), cache: options.cache, credentials: options.credentials, body: await response.clone().text() });
      return response;
    };
  });
  await page.goto(base + '/seguimiento-archivistico.html');
  return { page, context, net, errors };
}
const settled = page => page.waitForFunction(() => typeof csvSync !== 'undefined' && !csvSync.getState().busy);
const data = page => page.evaluate(() => ({ C, DATA, DEPS, ui, success: csvSync.getState().lastSuccess?.toISOString(), change: csvSync.getState().lastChange?.toISOString() }));
async function update(page, net, body = net.body, status = 200) {
  net.body = body; net.status = status;
  await page.evaluate(() => { void csvSync.refresh('manual'); });
  await settled(page);
}
const readUI = page => page.evaluate(() => ['#heroPct', '#kCump', '#kPend', '#kFull', '#kZero', '#cnt', '#cntB'].map(s => document.querySelector(s).textContent));

test('rediseño: seis columnas reales, DEUN, URH, facultades, indicadores y todas las vistas', async () => {
  const { context, page, errors } = await setup();
  try {
    await settled(page); await page.clock.runFor(1100);
    const actual = await data(page);
    assert.deepEqual(actual.C, { si:3, proceso:2, no:1, na:0, T:6 });
    assert.deepEqual(actual.DATA.map(r => [r.i, r.depSig, r.sigla, r.estado]), [['4','DEUN','DEUN','proceso'], ['25','URH','URH','no'], ['26','URH','UFGE','proceso'], ['60','FCED','FCED','si'], ['61','FCED','EP','si'], ['9','OTI','OTI','si']]);
    assert.equal(actual.DEPS.find(d => d.sig === 'FCED').grupo, 'Facultades');
    assert.equal(actual.DATA[2].nombre, 'Gestión, empleo y desarrollo');
    assert.deepEqual((await readUI(page)).slice(0,5), ['50%','50%','3','2','2']);
    assert.equal(await page.locator('#mosaic .tile').count(), 4);
    assert.equal(await page.locator('#map .dot').count(), 4);
    assert.equal(await page.locator('#plist .pcard').count(), 2);
    assert.equal(await page.locator('#topPend .hb .sg').first().textContent(), 'URH');
    assert.equal(await page.locator('#tbody tr').count(), 6);
    assert.match(await page.locator('#syncDetail').textContent(), /Datos cargados correctamente.*6 registros/);
    assert.equal(actual.change, undefined);
    const fetches = await page.evaluate(() => window.__responses);
    assert.equal(fetches[0].cache, 'no-store'); assert.equal(fetches[0].credentials, 'omit');
    assert.ok(new URL(fetches[0].url).searchParams.has('_consulta'));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: visible, tres ciclos automáticos con cambio real; manual idéntica da el mismo resultado', async () => {
  const { context, page, net, errors } = await setup();
  try {
    await settled(page);
    assert.equal(await page.evaluate(() => document.visibilityState), 'visible');
    for (const [body, expectedSI] of [[next,4], [next,4], [sample,3]]) {
      const before = net.calls.length;
      net.body = body;
      await page.clock.fastForward(60_000); await settled(page);
      assert.equal(net.calls.length, before + 1);
      assert.equal((await data(page)).C.si, expectedSI);
      assert.equal((await data(page)).DATA.find(r => r.i === '25').estado, expectedSI === 4 ? 'si' : 'no');
    }
    await page.clock.runFor(1100);
    const visual = await readUI(page);
    await update(page, net);
    assert.deepEqual(await readUI(page), visual);
    assert.match(await page.locator('#syncDetail').textContent(), /Sin cambios detectados/);
    assert.equal(new Set(net.calls.map(c => c.url)).size, net.calls.length);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: CSV idéntico conserva los nodos; cambio mantiene filtros, búsqueda, orden y ficha abierta', async () => {
  const { context, page, net, errors } = await setup();
  try {
    await settled(page);
    await page.evaluate(() => {
      ui.dep = DEPS.find(d => d.sig === 'URH').id; ui.q = 'recursos'; ui.status = 'pend';
      ui.sort = { k:'i', dir:-1 }; ui.mapGroup = 'Administración'; ui.pGroup = 'Administración';
      document.querySelector('#q').value = ui.q; renderAll();
      openDrawer(ui.dep); window.__nodes = ['#tbody tr', '#map .dot', '#mosaic .tile', '#grpBox .grp', '#heroSegs circle'].map(s => document.querySelector(s));
    });
    const before = await data(page);
    await page.clock.runFor(1200);
    await update(page, net);
    assert.ok(await page.evaluate(() => window.__nodes.every(el => el.isConnected)));
    assert.notEqual((await data(page)).success, before.success);
    assert.equal((await data(page)).change, undefined);
    await update(page, net, next);
    assert.deepEqual((await data(page)).ui, before.ui);
    assert.equal(await page.locator('#tbody tr').count(), 1);
    assert.equal(await page.locator('#drList .badge.si').count(), 1);
    assert.equal(await page.locator('#drawer').getAttribute('aria-hidden'), 'false');
    assert.ok((await data(page)).change);
    assert.match(await page.locator('#syncDetail').textContent(), /Datos actualizados correctamente/);
    await update(page, net, HEADER + '\n1,OTI,OFICINA,OTI,OFICINA,SI');
    assert.equal((await data(page)).ui.dep, '');
    assert.equal(await page.locator('#drawer').getAttribute('aria-hidden'), 'true');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: reintentos 5/10 s limitados, sin concurrencia y errores conservan datos y fechas', async () => {
  const { context, page, net, errors } = await setup();
  try {
    await settled(page);
    const previous = await data(page);
    net.status = 503;
    await page.evaluate(() => { void csvSync.refresh('manual'); });
    await page.waitForFunction(() => document.querySelector('#dataNotice').textContent.includes('Reintento 1'));
    assert.equal(net.calls.length, 2);
    await page.evaluate(() => { void csvSync.refresh('manual'); dispatchEvent(new Event('online')); });
    await page.clock.runFor(5000);
    await page.waitForFunction(() => document.querySelector('#dataNotice').textContent.includes('Reintento 2'));
    await page.clock.runFor(10_000); await settled(page);
    assert.equal(net.calls.length, 4);
    const failed = await data(page);
    assert.deepEqual(failed.DATA, previous.DATA);
    assert.equal(failed.success, previous.success); assert.equal(failed.change, previous.change);
    assert.match(await page.locator('#dataNotice').textContent(), /Mostrando datos de la última consulta exitosa.*HTTP 503/);
    net.status = 200; net.body = next;
    await page.evaluate(() => { dispatchEvent(new Event('online')); dispatchEvent(new Event('online')); });
    await settled(page);
    assert.equal(net.calls.length, 5); assert.equal((await data(page)).C.si, 4);
    assert.equal(await page.locator('#dataNotice').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: primer fallo nunca crea ejemplos; CSV inválido y respuesta sin datos son errores distintos', async () => {
  const { context, page, net, errors } = await setup({ status:403 });
  try {
    await settled(page);
    assert.equal(net.calls.length, 1);
    assert.deepEqual((await data(page)).DATA, []);
    assert.equal(await page.locator('#kCump').textContent(), '—');
    assert.equal(await page.locator('#mosaic .tile').count(), 0);
    assert.match(await page.locator('#dataNotice').textContent(), /Todavía no hay datos cargados.*HTTP 403/);
    await update(page, net, '<html>Una respuesta HTML</html>');
    assert.match(await page.locator('#dataNotice').textContent(), /CSV/i);
    await update(page, net, '');
    assert.match(await page.locator('#dataNotice').textContent(), /vacía|sin datos/i);
    await update(page, net, sample);
    assert.equal((await data(page)).C.T, 6);
    await update(page, net, 'cabeceras,incorrectas');
    assert.equal((await data(page)).C.T, 6);
    assert.match(await page.locator('#dataNotice').textContent(), /Mostrando datos/);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: timeout de 20 s y Retry-After respetan bloqueo y próximo ciclo', { timeout: 25000 }, async () => {
  const { context, page, net, errors } = await setup();
  try {
    await settled(page); net.hold = true;
    await page.evaluate(() => { void csvSync.refresh('manual'); });
    await page.waitForFunction(() => csvSync.getState().requests === 2);
    await page.clock.runFor(20_000);
    await page.waitForFunction(() => document.querySelector('#dataNotice').textContent.includes('20 segundos'));
    assert.equal(net.calls.length, 2);
    net.hold = false; net.waiting.splice(0).forEach(resolve => resolve());
    await page.clock.runFor(5000); await settled(page);
    net.status = 429; net.headers = { 'Retry-After':'120' };
    await page.evaluate(() => { void csvSync.refresh('manual'); }); await settled(page);
    const count = net.calls.length;
    await page.evaluate(() => { void csvSync.refresh('manual'); dispatchEvent(new Event('online')); });
    await page.clock.fastForward(60_000); await settled(page);
    assert.equal(net.calls.length, count);
    net.status = 200; net.headers = {}; net.body = next;
    await page.clock.fastForward(60_000); await settled(page);
    assert.equal(net.calls.length, count + 1); assert.equal((await data(page)).C.si, 4);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: pestaña oculta y recuperación visible consultan una vez; manual reinicia el ciclo', async () => {
  const { context, page, net, errors } = await setup();
  try {
    await settled(page);
    await page.evaluate(() => {
      window.__visibility = 'hidden';
      Object.defineProperty(document, 'visibilityState', { configurable:true, get:() => window.__visibility });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    net.body = next;
    await page.clock.fastForward(120_000); await settled(page);
    assert.equal(net.calls.length, 1);
    await page.evaluate(() => { window.__visibility = 'visible'; document.dispatchEvent(new Event('visibilitychange')); dispatchEvent(new Event('pageshow')); dispatchEvent(new Event('online')); });
    await settled(page); assert.equal(net.calls.length, 2); assert.equal((await data(page)).C.si, 4);
    await page.clock.runFor(30_000); await update(page, net);
    await page.clock.fastForward(30_000); await settled(page); assert.equal(net.calls.length, 3);
    await page.clock.fastForward(30_000); await settled(page); assert.equal(net.calls.length, 4);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: estados desconocidos, correlativos duplicados, siglas vacías y nombres repetidos no se mezclan', async () => {
  const body = [HEADER, '1,X,OFICINA,X,OFICINA,SI', '1,X,OTRA OFICINA,,<img src=x onerror=alert(1)>,PENDIENTE', '2,Y,OFICINA,Y,Sección,NO', '3,,OFICINA,,"Sección con ""comillas""', 'y salto de línea",EN PROCESO', ',,,,,', ''].join('\n');
  const { context, page, errors } = await setup({ body });
  try {
    await settled(page); await page.clock.runFor(1100);
    const actual = await data(page);
    assert.deepEqual(actual.C, { si:1, proceso:1, no:1, na:1, T:4 });
    assert.equal(actual.DEPS.length, 4); assert.equal(new Set(actual.DEPS.map(d => d.id)).size, 4);
    assert.equal(await page.locator('#tbody .badge.na').count(), 1);
    assert.equal(await page.locator('#tbody img').count(), 0);
    assert.match(await page.locator('#validationList').textContent(), /duplicado/);
    assert.match(await page.locator('#validationList').textContent(), /PENDIENTE/);
    assert.match(await page.locator('#validationList').textContent(), /ambiguo/);
    assert.match(await page.locator('#kPendS').textContent(), /1 sin estado válido/);
    assert.equal(await page.locator('#kPend').textContent(), '3');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: hoja válida vacía elimina datos anteriores y evita divisiones entre cero', async () => {
  const { context, page, net, errors } = await setup();
  try {
    await settled(page); await update(page, net, HEADER + '\n,,,,,');
    assert.deepEqual((await data(page)).C, { si:0, proceso:0, no:0, na:0, T:0 });
    assert.equal(await page.locator('#heroPct').textContent(), '0%');
    assert.equal(await page.locator('#mosaic .tile').count(), 0);
    assert.equal(await page.locator('#plist .pcard').count(), 0);
    assert.match(await page.locator('#syncDetail').textContent(), /no contiene registros/);
    assert.equal(await page.locator('[style*="NaN"], [style*="Infinity"]').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('rediseño: datos reales de prueba en escritorio/móvil, búsqueda, fichas y filtros sin desbordamiento', async () => {
  for (const width of [320,390,1440]) {
    const { context, page, errors } = await setup({ width });
    try {
      await settled(page);
      for (const tab of ['ind','pend','sec']) {
        await page.locator(`[data-tab="${tab}"]`).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px ${tab}`);
      }
      await page.locator('#depSel').selectOption({ label:'URH — Unidad de Recursos Humanos' });
      assert.equal(await page.locator('#tbody tr').count(), 2);
      await page.locator('#statusSeg [data-v="no"]').click();
      assert.equal(await page.locator('#tbody tr').count(), 1);
      await page.locator('[data-tab="ind"]').click();
      await page.locator('#finder').fill('DEUN');
      await page.locator('#sugg button').click();
      assert.equal(await page.locator('#drList .badge.proceso').count(), 1);
      assert.equal(await page.locator('#drawer').getAttribute('aria-hidden'), 'false');
      await page.locator('#drGo').click();
      assert.equal(await page.locator('#tbody tr').count(), 1);
      assert.match(await page.locator('#tbody').textContent(), /En proceso/);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('rediseño: CSV institucional real coincide fila a fila y en todos los indicadores, escritorio y móvil', { skip: process.env.UNH_LIVE_TEST !== '1' }, async () => {
  for (const width of [1440,390]) {
    const { context, page, errors } = await setup({ width, live:true });
    try {
      await settled(page);
      const responses = await page.evaluate(() => window.__responses);
      assert.ok(responses.length, 'Google Sheets debe responder desde Chrome con CORS válido');
      const expected = parseSheet(responses.at(-1).body), actual = await data(page);
      assert.equal(actual.C.T, expected.rows.length);
      assert.deepEqual([actual.C.si, actual.C.proceso, actual.C.no, actual.C.na], ['SI','WIP','NO','UNKNOWN'].map(k => expected.totals[k]));
      assert.deepEqual(actual.DATA.map(r => [r.i,r.depSig,r.sigla,r.rawEstado]), expected.rows.map(r => [r.n,r.ds,r.ss,r.e]));
      assert.deepEqual(actual.DATA.map(r => [r.depNom.toUpperCase(),r.nombre.toUpperCase()]), expected.rows.map(r => [r.d.toUpperCase(),r.s.toUpperCase()]));
      for (const dep of expected.deps) {
        const got = actual.DEPS.find(d => d.id === dep.id);
        assert.ok(got); assert.deepEqual([got.total,got.si,got.proceso,got.no,got.na], [dep.c.t,dep.c.SI,dep.c.WIP,dep.c.NO,dep.c.UNKNOWN]);
        assert.equal(got.pct, Math.round(dep.c.SI / dep.c.t * 100));
      }
      assert.equal(await page.locator('#map .dot').count(), expected.deps.length);
      assert.equal(await page.locator('#mosaic .tile').count(), expected.deps.length);
      assert.equal(await page.locator('#tbody tr').count(), expected.rows.length);
      assert.equal(await page.locator('#plist .pcard').count(), actual.DEPS.filter(d => d.pend).length);
      assert.deepEqual(await page.locator('#cols .v').allTextContents(), [p=>p===0,p=>p>0&&p<50,p=>p>=50&&p<100,p=>p===100].map(matches => String(actual.DEPS.filter(d=>matches(d.pct)).length)));
      assert.deepEqual(await page.locator('#topPend .hb').evaluateAll(nodes=>nodes.map(n=>n.dataset.dep)), actual.DEPS.filter(d=>d.pend).sort((a,b)=>b.pend-a.pend||b.no-a.no).slice(0,8).map(d=>d.id));
      for (const group of await page.locator('#grpBox .grp').all()) {
        const name = await group.locator('b').textContent(), deps = actual.DEPS.filter(d=>d.grupo===name);
        assert.equal(await group.locator('svg text').textContent(), Math.round(deps.reduce((n,d)=>n+d.si,0)/deps.reduce((n,d)=>n+d.total,0)*100)+'%');
      }
      await page.waitForTimeout(1200);
      assert.deepEqual((await readUI(page)).slice(0,5), [Math.round(actual.C.si / actual.C.T * 100)+'%', Math.round(actual.C.si / actual.C.T * 100)+'%', String(actual.C.T-actual.C.si), String(actual.DEPS.filter(d=>d.pct===100).length), String(actual.DEPS.filter(d=>d.pct===0).length)]);
      for (const tab of ['ind','pend','sec']) {
        await page.locator(`[data-tab="${tab}"]`).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      }
      console.log('CSV institucional', width, JSON.stringify({ counts:actual.C, deps:actual.DEPS.length, DEUN:actual.DEPS.filter(d=>d.sig==='DEUN').map(d=>[d.total,d.si,d.proceso,d.no]), URH:actual.DEPS.filter(d=>d.sig==='URH').map(d=>[d.total,d.si,d.proceso,d.no]), facultades:actual.DEPS.filter(d=>d.grupo==='Facultades').map(d=>[d.sig,d.total,d.si,d.proceso,d.no]) }));
      fs.mkdirSync(path.join(root,'test-results'), {recursive:true});
      await page.locator('[data-tab="ind"]').click();
      await page.waitForTimeout(1200);
      await page.locator('#map').scrollIntoViewIfNeeded();
      await page.waitForTimeout(1800);
      assert.ok(await page.locator('#map .dot').evaluateAll(nodes=>nodes.every(n=>n.style.transform!== 'translate(430px, 430px)')));
      await page.evaluate(() => scrollTo(0,0));
      await page.screenshot({ path:path.join(root,'test-results',`csv-real-${width}.png`), fullPage:true });
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});
