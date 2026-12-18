// Verificaciones del tema y del canvas del HTML proporcionado, sin cambiar sus datos.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.UNH_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
let browser, server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const file = path.resolve(root, '.' + (new URL(req.url, 'http://localhost').pathname === '/' ? '/index.html' : decodeURIComponent(new URL(req.url, 'http://localhost').pathname)));
    if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
    fs.readFile(file, (error, data) => {
      if (error) return res.writeHead(404).end();
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'text/plain';
      res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' }).end(data);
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

async function open(options = {}) {
  const context = await browser.newContext({ colorScheme: 'dark', ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://docs.google.com/**', route => route.fulfill({ contentType: 'text/csv; charset=utf-8', body: [
    'N°,SIGLAS DEPENDENCIAS,DEPENDENCIA,SIGLAS SECCION,SECCION,Estado',
    '1,OTI,OFICINA DE TECNOLOGÍA,OTI,OFICINA DE TECNOLOGÍA,SI',
    '2,OTI,OFICINA DE TECNOLOGÍA,ST,Soporte técnico,NO',
    '3,DEUN,DEFENSORÍA,DEUN,DEFENSORÍA,EN PROCESO',
    '4,FCA,FACULTAD DE CIENCIAS,FCA,FACULTAD DE CIENCIAS,SI'
  ].join('\n') }));
  return { context, page, errors };
}
const go = async page => {
  await page.goto(base + '/seguimiento-archivistico.html');
  await page.waitForFunction(() => document.querySelector('#refreshBtn').disabled === false && document.querySelectorAll('#tbody tr').length > 0);
};
const theme = page => page.locator('html').getAttribute('data-theme');

test('apariencia: preferencia del sistema, elección manual persistida y preferencia guardada válida', async () => {
  const { context, page, errors } = await open();
  try {
    await go(page);
    assert.equal(await theme(page), 'dark');
    assert.equal(await page.evaluate(() => localStorage.getItem('archivo-theme')), null);
    assert.equal(await page.locator('[data-theme-set="dark"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('html').evaluate(element => getComputedStyle(element).colorScheme), 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    assert.equal(await theme(page), 'light');
    assert.equal(await page.evaluate(() => localStorage.getItem('archivo-theme')), null);
    await page.locator('[data-theme-set="dark"]').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('archivo-theme')), 'dark');
    await page.reload();
    assert.equal(await theme(page), 'dark', 'la elección manual prevalece sobre el sistema claro');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.emulateMedia({ colorScheme: 'light' });
    assert.equal(await theme(page), 'dark');
    await page.locator('[data-theme-set="light"]').click();
    await page.reload();
    assert.equal(await theme(page), 'light');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('apariencia: almacenamiento inválido o bloqueado conserva el tema del sistema y el control manual', async () => {
  for (const blocked of [false, true]) {
    const { context, page, errors } = await open();
    try {
      await page.addInitScript(blocked => {
        if (blocked) Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage blocked', 'SecurityError'); } });
        else localStorage.setItem('archivo-theme', 'sepia');
      }, blocked);
      await go(page);
      assert.equal(await theme(page), 'dark');
      await page.locator('[data-theme-set="light"]').click();
      assert.equal(await theme(page), 'light');
      assert.equal(await page.locator('[data-theme-set="light"]').getAttribute('aria-pressed'), 'true');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('apariencia: contraste oscuro de textos secundarios, buscadores, pestañas, tabla y controles', async () => {
  const { context, page, errors } = await open();
  try {
    await go(page);
    const contrast = await page.evaluate(() => {
      const rgb = value => value.match(/[\d.]+/g).map(Number);
      const blend = (fg, bg) => fg.slice(0, 3).map((n, i) => n * (fg[3] ?? 1) + bg[i] * (1 - (fg[3] ?? 1)));
      const lum = color => color.slice(0, 3).map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4).reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
      const bg = element => {
        const color = rgb(getComputedStyle(element).backgroundColor);
        return blend(color, element.parentElement ? bg(element.parentElement) : [11, 17, 32]);
      };
      const measure = (selector, pseudo) => {
        const element = document.querySelector(selector), foreground = rgb(getComputedStyle(element, pseudo).color), background = bg(element);
        const a = lum(blend(foreground, background)), b = lum(background);
        return { selector, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
      };
      return [measure('.logo small'), measure('.hero .sub'), measure('.card .hint'), measure('.kpi small'), measure('#finder', '::placeholder'), measure('.tabs button[aria-selected="false"]'), measure('thead th button'), measure('td.n'), measure('#q', '::placeholder'), measure('.self')];
    });
    for (const result of contrast) assert.ok(result.ratio >= 4.5, `${result.selector}: ${result.ratio.toFixed(2)}:1`);
    console.log('Contrastes oscuros:', contrast.map(result => `${result.selector} ${result.ratio.toFixed(2)}:1`).join(', '));
    await page.locator('[data-tab="sec"]').click();
    const chip = page.locator('.dchip').first();
    await chip.hover();
    assert.equal(await chip.evaluate(element => getComputedStyle(element).color), 'rgb(11, 17, 32)');
    const before = await page.evaluate(() => JSON.stringify({ C, rows: DATA, deps: DEPS }));
    await page.locator('[data-theme-set="light"]').click();
    await page.locator('[data-theme-set="dark"]').click();
    assert.equal(await page.evaluate(() => JSON.stringify({ C, rows: DATA, deps: DEPS })), before);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('apariencia: canvas conserva azul, pocos acentos y halos; limita DPR y se pausa al ocultarse o reducir movimiento', async () => {
  const { context, page, errors } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 3 });
  try {
    await page.addInitScript(() => {
      window.__fxFrames = [];
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        const ctx = get.apply(this, args);
        if (!ctx || this.id !== 'bgfx' || ctx.__recorded) return ctx;
        ctx.__recorded = true;
        const clear = ctx.clearRect.bind(ctx), fill = ctx.fill.bind(ctx), stroke = ctx.stroke.bind(ctx), arc = ctx.arc.bind(ctx), image = ctx.drawImage.bind(ctx);
        let frame;
        ctx.clearRect = (...values) => {
          frame = { time: performance.now(), fills: [], radii: [], strokes: [], halos: 0 };
          window.__fxFrames.push(frame);
          if (window.__fxFrames.length > 120) window.__fxFrames.shift();
          return clear(...values);
        };
        ctx.arc = (...values) => { frame?.radii.push(values[2]); return arc(...values); };
        ctx.fill = (...values) => { frame?.fills.push(ctx.fillStyle); return fill(...values); };
        ctx.stroke = (...values) => { frame?.strokes.push(ctx.strokeStyle); return stroke(...values); };
        ctx.drawImage = (...values) => { if (frame) frame.halos++; return image(...values); };
        return ctx;
      };
    });
    await go(page);
    await page.waitForFunction(() => window.__fxFrames.length >= 6);
    const dark = await page.evaluate(() => window.__fxFrames.at(-1));
    assert.ok(dark.fills.length <= 40 && dark.fills.length > 0);
    const baseCount = dark.fills.filter(color => color.startsWith('rgba(126, 168, 255,')).length;
    assert.ok(baseCount >= dark.fills.length * .8);
    assert.equal(new Set(dark.fills).size, 5, 'azul y cuatro acentos discretos');
    assert.ok(dark.halos > 0 && dark.halos < dark.fills.length / 3);
    assert.ok(Math.max(...dark.radii) <= 2.5);
    assert.equal(await page.locator('#bgfx').evaluate(canvas => canvas.width), 2880, 'DPR máximo de 2');
    assert.equal(await page.locator('#bgfx').evaluate(canvas => getComputedStyle(canvas).pointerEvents), 'none');
    await page.locator('[data-theme-set="light"]').click();
    const light = await page.evaluate(() => window.__fxFrames.at(-1));
    assert.ok(light.fills.some(color => color.startsWith('rgba(31, 78, 150,')));
    const alpha = color => Number(color.match(/[\d.]+/g)[3]);
    assert.ok(alpha(dark.fills.at(-1)) > alpha(light.fills.at(-1)));
    await page.evaluate(() => {
      window.__hidden = true;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const stopped = await page.evaluate(() => window.__fxFrames.length);
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => window.__fxFrames.length), stopped);
    await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(n => window.__fxFrames.length > n, stopped);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(100);
    const reduced = await page.evaluate(() => window.__fxFrames.length);
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => window.__fxFrames.length), reduced, 'constelación estática con movimiento reducido');
    await page.locator('[data-theme-set="dark"]').click();
    assert.ok(await page.evaluate(() => window.__fxFrames.at(-1).fills.some(color => color.startsWith('rgba(126, 168, 255,'))));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('apariencia: nueva entrada, escritorio y móvil, tablas y búsqueda en ambos temas sin desbordamientos', async () => {
  const { context, page, errors } = await open();
  try {
    await page.goto(base);
    await page.waitForURL('**/seguimiento-archivistico.html');
    await page.evaluate(() => document.fonts.ready);
    for (const scheme of ['dark', 'light']) {
      await page.locator(`[data-theme-set="${scheme}"]`).click();
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        for (const tab of ['ind', 'pend', 'sec']) {
          await page.locator(`[data-tab="${tab}"]`).click();
          const layout = await page.evaluate(() => ({ ok: document.documentElement.scrollWidth <= innerWidth, overflow: [...document.querySelectorAll('.view:not([hidden]) *')].filter(element => element.getBoundingClientRect().right > innerWidth).slice(0, 8).map(element => ({ cls: element.className, tag: element.tagName, width: element.getBoundingClientRect().width })) }));
          assert.equal(layout.ok, true, `${scheme}, ${width}px, ${tab}: ${JSON.stringify(layout.overflow)}`);
        }
        await page.locator('[data-tab="ind"]').click();
        await page.locator('#finder').fill('OTI');
        assert.equal(await page.locator('#sugg').isVisible(), true);
        await page.locator('#finder').fill('');
        if ([390, 1440].includes(width)) {
          await page.waitForTimeout(1100);
          fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
          await page.screenshot({ path: path.join(root, 'test-results', `archivistico-${scheme}-${width}.png`), fullPage: true });
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
