(function () {
  'use strict';
  const { DataError, CATEGORIES, parseSheet, counts, percent, share, scope, filteredRows, reconcileFilters } = UNHData;
  const { CSV_URL, REFRESH_MS, TIMEOUT_MS } = UNH_CONFIG;
  const $ = id => document.getElementById(id);
  const LABELS = { SI: 'SI', WIP: 'En proceso', NO: 'NO', UNKNOWN: 'Sin estado válido' };
  const COLORS = { SI: 'var(--ok)', WIP: 'var(--wip)', NO: 'var(--no)', UNKNOWN: 'var(--muted)' };
  const STATES = ['SI', 'WIP', 'NO', 'UNKNOWN'];
  const filters = { st: null, dep: null, cat: null, q: '', sort: 'n', dir: 1 };
  let snapshot = { rows: [], deps: [], totals: counts([]), warnings: [] };
  let loaded = false, busy = false, lastSuccess = null, requestNumber = 0;
  const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const depName = dep => dep.d || '(Dependencia sin nombre)';
  const depLabel = dep => `${dep.ds || 'Sin sigla'} · ${depName(dep)}`;
  const visibleStates = totals => STATES.filter(key => key !== 'UNKNOWN' || totals.UNKNOWN || filters.st === key);

  function header() {
    const totals = snapshot.totals;
    $('hN').textContent = loaded ? totals.t : '—';
    $('hD').textContent = loaded ? snapshot.deps.length : '—';
    $('hP').textContent = loaded ? percent(totals.SI, totals.t) : '—';
    $('hM').innerHTML = visibleStates(totals).map(key => `<i style="width:${share(totals[key], totals.t)}%;background:${COLORS[key]}"></i>`).join('');
    $('hM').setAttribute('aria-label', loaded ? `Distribución global: ${visibleStates(totals).map(key => `${LABELS[key]}: ${totals[key]}`).join(', ')}` : 'Sin datos consultados');
  }

  function kpis() {
    const totals = snapshot.totals;
    const items = [
      ['ALL', 'Total de secciones', totals.t, 'var(--gold)', 'Todas'],
      ['SI', 'Con estado SI', totals.SI, COLORS.SI, `${percent(totals.SI, totals.t)}% del total`],
      ['WIP', 'En proceso', totals.WIP, COLORS.WIP, `${percent(totals.WIP, totals.t)}% del total`],
      ['NO', 'Con estado NO', totals.NO, COLORS.NO, `${percent(totals.NO, totals.t)}% del total`]
    ];
    if (totals.UNKNOWN) items.push(['UNKNOWN', LABELS.UNKNOWN, totals.UNKNOWN, COLORS.UNKNOWN, `${percent(totals.UNKNOWN, totals.t)}% del total`]);
    $('kpis').innerHTML = items.map(([key, label, value, color, subtitle]) => `<button type="button" class="kpi" data-k="${key}" aria-pressed="${key === 'ALL' ? !filters.st : filters.st === key}" ${loaded ? '' : 'disabled'}><div class="k"><span class="dot" style="background:${color}"></span>${label}</div><div class="v">${loaded ? value : '—'}</div><div class="s">${loaded ? subtitle : 'Sin datos consultados'}</div></button>`).join('');
  }

  function donut() {
    const totals = counts(scope(snapshot.rows, filters, true));
    const radius = 46, circumference = 2 * Math.PI * radius;
    let offset = 0;
    let html = `<circle cx="60" cy="60" r="${radius}" fill="none" stroke="var(--line)" stroke-width="16"/>`;
    visibleStates(totals).forEach(key => {
      const fraction = share(totals[key], totals.t) / 100;
      if (!fraction) return;
      html += `<circle cx="60" cy="60" r="${radius}" fill="none" stroke="${COLORS[key]}" stroke-width="${filters.st === key ? 20 : 16}" stroke-dasharray="${fraction * circumference} ${circumference}" stroke-dashoffset="${-offset * circumference}" transform="rotate(-90 60 60)" class="donut-segment" data-k="${key}"><title>${LABELS[key]}: ${totals[key]}</title></circle>`;
      offset += fraction;
    });
    $('donut').innerHTML = html;
    $('donut').setAttribute('aria-label', loaded ? `Distribución de ${totals.t} secciones: ${visibleStates(totals).map(key => `${LABELS[key]}: ${totals[key]}`).join(', ')}` : 'Sin datos consultados');
    $('dC').textContent = loaded ? totals.t : '—';
    $('legend').innerHTML = visibleStates(totals).map(key => `<div><button type="button" class="legend-filter" data-k="${key}" aria-pressed="${filters.st === key}" ${loaded ? '' : 'disabled'}><span class="dot" style="background:${COLORS[key]}"></span>${LABELS[key]}</button><b>${loaded ? `${totals[key]} · ${percent(totals[key], totals.t)}%` : '—'}</b></div>`).join('');
    const dep = snapshot.deps.find(item => item.id === filters.dep);
    $('dSub').textContent = dep ? depLabel(dep) : filters.cat || 'Todas las dependencias';
  }

  function cats() {
    $('cats').innerHTML = [null, ...CATEGORIES].map(name => `<button type="button" class="chip" data-c="${name || ''}" aria-pressed="${filters.cat === name}">${name || 'Todas'}</button>`).join('');
  }

  function rank() {
    const deps = snapshot.deps.filter(dep => !filters.cat || dep.cat === filters.cat)
      .sort((a, b) => share(a.c.SI, a.c.t) - share(b.c.SI, b.c.t) || b.c.t - a.c.t);
    $('rank').innerHTML = deps.map(dep => {
      const title = `${depLabel(dep)}: ${visibleStates(dep.c).map(key => `${dep.c[key]} ${LABELS[key]}`).join(', ')}`;
      return `<button type="button" class="row" data-d="${esc(dep.id)}" aria-pressed="${filters.dep === dep.id}" title="${esc(title)}" aria-label="${esc(title)}"><span class="nm"><b>${esc(dep.ds || depName(dep))}</b> ${dep.c.t > 1 ? `· ${dep.c.t}` : ''}</span><span class="bar">${visibleStates(dep.c).map(key => `<i style="width:${share(dep.c[key], dep.c.t)}%;background:${COLORS[key]}"></i>`).join('')}</span><span class="pc">${percent(dep.c.SI, dep.c.t)}%</span></button>`;
    }).join('') || '<p class="empty">No hay dependencias para mostrar.</p>';
  }

  function table() {
    const rows = filteredRows(snapshot.rows, filters);
    const emptyMessage = !loaded ? 'Todavía no se han consultado datos correctamente.' : !snapshot.rows.length ? 'La hoja publicada no contiene registros.' : 'Ninguna sección coincide con estos filtros.';
    $('tb').innerHTML = rows.length ? rows.map(row => `<tr><td>${esc(row.n || '—')}</td><td class="sg">${esc(row.ss || '—')}</td><td>${esc(row.s)}</td><td class="dep">${esc(depLabel(row))}</td><td><span class="pill ${row.st}"><span class="dot" style="background:currentColor"></span>${esc(row.st === 'UNKNOWN' ? `Sin estado válido: ${row.e || '(vacío)'}` : LABELS[row.st])}</span></td></tr>`).join('') : `<tr><td colspan="5" class="empty">${emptyMessage}</td></tr>`;
    $('cnt').textContent = loaded ? `${rows.length} de ${snapshot.rows.length} secciones` : 'Sin datos consultados';
    document.querySelectorAll('th[data-k]').forEach(th => {
      th.setAttribute('aria-sort', filters.sort === th.dataset.k ? filters.dir === 1 ? 'ascending' : 'descending' : 'none');
    });
  }

  function select() {
    const deps = snapshot.deps.filter(dep => !filters.cat || dep.cat === filters.cat);
    $('sel').innerHTML = '<option value="">Todas las dependencias</option>' + deps.map(dep => `<option value="${esc(dep.id)}">${esc(depLabel(dep))}</option>`).join('');
    $('sel').value = filters.dep || '';
  }

  function render() { header(); kpis(); donut(); cats(); rank(); select(); table(); }

  function renderWarnings() {
    $('validation').hidden = !snapshot.warnings.length;
    $('validationSummary').textContent = `${snapshot.warnings.length} aviso(s) de validación sobre los datos mostrados`;
    // Los mensajes pueden incluir valores de la hoja; siempre se insertan como texto.
    $('validationList').replaceChildren(...snapshot.warnings.map(message => {
      const li = document.createElement('li');
      li.textContent = message;
      return li;
    }));
  }

  async function refresh() {
    // Todos los disparadores comparten este bloqueo; una carga reemplaza el conjunto completo.
    if (busy) return;
    busy = true;
    $('refresh').disabled = true;
    $('refresh').setAttribute('aria-busy', 'true');
    $('loading').hidden = false;
    $('dataStatus').dataset.state = 'loading';
    $('syncMessage').textContent = lastSuccess ? 'Consultando Google Sheets… Se muestran los datos de la última consulta exitosa.' : 'Consultando Google Sheets…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const url = new URL(CSV_URL);
      url.searchParams.set('_consulta', `${Date.now()}-${++requestNumber}`);
      const response = await fetch(url, { cache: 'no-store', signal: controller.signal, credentials: 'omit' });
      if (!response.ok) throw new DataError('connection', `Google Sheets respondió con HTTP ${response.status}.`);
      const buffer = await response.arrayBuffer();
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
      catch { throw new DataError('csv', 'CSV inválido: la respuesta no está codificada correctamente en UTF-8.'); }
      const next = parseSheet(text);
      const removed = reconcileFilters(filters, next);
      snapshot = next;
      loaded = true;
      lastSuccess = new Date();
      $('lastSuccess').dateTime = lastSuccess.toISOString();
      $('lastSuccess').textContent = new Intl.DateTimeFormat('es-PE', { dateStyle: 'short', timeStyle: 'medium' }).format(lastSuccess);
      $('filterNotice').hidden = !removed.length;
      $('filterNotice').textContent = removed.length ? `Se restablecieron los filtros de ${removed.join(', ')} porque sus valores ya no existen en la hoja.` : '';
      render();
      renderWarnings();
      $('dataStatus').dataset.state = snapshot.rows.length ? 'success' : 'empty';
      $('syncMessage').textContent = snapshot.rows.length
        ? `Consulta correcta: ${snapshot.rows.length} secciones recibidas.${snapshot.warnings.length ? ' Revisa los avisos de validación.' : ''}`
        : 'Sin datos: la hoja publicada contiene las cabeceras, pero no hay registros.';
    } catch (error) {
      const kind = error instanceof DataError ? error.kind : 'connection';
      const detail = error instanceof DataError ? error.message : controller.signal.aborted ? 'Se agotó el tiempo de espera.' : 'No se pudo conectar con Google Sheets. Revisa la conexión y que la hoja siga publicada.';
      const prefix = kind === 'csv' ? 'Error de CSV.' : kind === 'empty' ? 'Sin datos en la respuesta.' : 'Error de conexión.';
      $('dataStatus').dataset.state = 'error';
      $('syncMessage').textContent = `${prefix} ${detail} ${lastSuccess ? 'Se conservan los datos de la última consulta exitosa indicada abajo; su vigencia no está confirmada.' : 'Todavía no hay datos cargados.'} Se reintentará automáticamente; también puedes pulsar «Actualizar datos».`;
    } finally {
      clearTimeout(timeout);
      busy = false;
      $('refresh').disabled = false;
      $('refresh').setAttribute('aria-busy', 'false');
      $('loading').hidden = true;
    }
  }

  function toggleState(key) {
    filters.st = key === 'ALL' || filters.st === key ? null : key;
    render();
  }
  // Delegación: cada contenedor registra un solo listener durante toda la sesión.
  ['kpis', 'donut', 'legend'].forEach(id => $(id).addEventListener('click', event => {
    const target = event.target.closest('[data-k]');
    if (target && loaded) toggleState(target.dataset.k);
  }));
  $('cats').addEventListener('click', event => {
    const target = event.target.closest('[data-c]');
    if (!target) return;
    filters.cat = target.dataset.c || null;
    filters.dep = null;
    render();
  });
  $('rank').addEventListener('click', event => {
    const target = event.target.closest('[data-d]');
    if (!target) return;
    filters.dep = filters.dep === target.dataset.d ? null : target.dataset.d;
    render();
  });
  $('q').addEventListener('input', event => { filters.q = event.target.value; table(); });
  $('sel').addEventListener('change', event => { filters.dep = event.target.value || null; render(); });
  $('clr').addEventListener('click', () => {
    Object.assign(filters, { st: null, dep: null, cat: null, q: '' });
    $('q').value = '';
    render();
  });
  document.querySelectorAll('th[data-k]').forEach(th => {
    const sort = () => {
      filters.dir = filters.sort === th.dataset.k ? -filters.dir : 1;
      filters.sort = th.dataset.k;
      table();
    };
    th.tabIndex = 0;
    th.addEventListener('click', sort);
    th.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); sort(); }
    });
  });
  $('theme').addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
  });
  $('refresh').addEventListener('click', refresh);
  render();
  refresh();
  setInterval(refresh, REFRESH_MS);
})();
