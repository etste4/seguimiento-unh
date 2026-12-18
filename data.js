/* Lógica independiente del DOM, compartida con las pruebas. Sin datos incrustados. */
(function (root) {
  'use strict';

  class DataError extends Error {
    constructor(kind, message) {
      super(message);
      this.name = 'DataError';
      this.kind = kind;
    }
  }

  const GOB = ['ASUN', 'COUN', 'THU', 'DEUN', 'COEL'];
  const ADM = ['RECT', 'OTI', 'DGAD', 'UCON', 'USG', 'UEI', 'UAB', 'URH', 'UTE', 'SEGE', 'OGC', 'OPP', 'OAJ', 'OCRI', 'OCII', 'OCI-4163'];
  const CATEGORIES = ['Administración', 'Académico e investigación', 'Facultades'];
  const STATES = { SI: 'SI', NO: 'NO', 'EN PROCESO': 'WIP' };
  const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();

  // Máquina de estados: comillas escapadas, campos multilínea, CRLF/LF/CR y BOM.
  // Conserva la línea física de cada fila para los mensajes de validación.
  function parseCSV(input) {
    const text = input.replace(/^\uFEFF/, '');
    const rows = [];
    let cells = [], field = '', state = 'start', line = 1, rowLine = 1;
    const finishField = () => { cells.push(field); field = ''; state = 'start'; };
    const finishRow = () => { finishField(); rows.push({ cells, line: rowLine }); cells = []; };
    const invalid = reason => { throw new DataError('csv', `CSV inválido en la línea ${line}: ${reason}.`); };

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const newline = ch === '\r' || ch === '\n';
      if (state === 'quoted') {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else state = 'closed';
        } else if (newline) {
          if (ch === '\r' && text[i + 1] === '\n') i++;
          field += '\n'; line++;
        } else field += ch;
        continue;
      }
      if (ch === ',') { finishField(); continue; }
      if (newline) {
        finishRow();
        if (ch === '\r' && text[i + 1] === '\n') i++;
        line++; rowLine = line;
        continue;
      }
      if (state === 'closed') {
        if (ch === ' ' || ch === '\t') continue;
        invalid('hay caracteres después del cierre de comillas');
      }
      if (ch === '"') {
        if (field.trim()) invalid('hay comillas dentro de un campo sin entrecomillar');
        field = ''; state = 'quoted';
      } else { field += ch; state = 'unquoted'; }
    }
    if (state === 'quoted') invalid('hay un campo con comillas sin cerrar');
    if (field.length || cells.length || state !== 'start') finishRow();
    return rows;
  }

  function category(ds, name) {
    // Regla temporal original: los órganos GOB permanecen sin categoría.
    return GOB.includes(ds) ? '' : ADM.includes(ds) ? 'Administración' : name.startsWith('FACULTAD') ? 'Facultades' : 'Académico e investigación';
  }

  const percent = (n, total) => total ? Math.round(n / total * 100) : 0;
  const share = (n, total) => total ? n / total * 100 : 0;
  function counts(rows) {
    const result = { SI: 0, WIP: 0, NO: 0, UNKNOWN: 0, t: rows.length };
    rows.forEach(row => { result[row.st]++; });
    return result;
  }

  function parseSheet(text) {
    if (!text.replace(/^\uFEFF/, '').trim()) throw new DataError('empty', 'Google Sheets devolvió una respuesta vacía, sin cabeceras.');
    const csv = parseCSV(text).filter(row => row.cells.some(cell => cell.trim()));
    if (!csv.length) throw new DataError('empty', 'Google Sheets devolvió una respuesta sin cabeceras ni datos.');
    const aliases = [
      ['N', 'NO', 'NRO', 'NUMERO'], ['SIGLAS DEPENDENCIA', 'SIGLAS DEPENDENCIAS'],
      ['DEPENDENCIA'], ['SIGLAS SECCION'], ['SECCION'], ['ESTADO']
    ];
    const header = csv.shift().cells.map((value, index) => index === 0 ? normalize(value).replace(/[°º.\s]/g, '') : normalize(value));
    if (header.length !== 6 || !aliases.every((names, index) => names.includes(header[index]))) {
      throw new DataError('csv', 'CSV inválido: se esperan las seis columnas N°, SIGLAS DEPENDENCIA, DEPENDENCIA, SIGLAS SECCIÓN, SECCIÓN y Estado, en ese orden.');
    }
    const warnings = [];
    const rows = csv.map(({ cells, line }) => {
      if (cells.length !== 6) throw new DataError('csv', `CSV inválido en la línea ${line}: se esperaban 6 campos y se recibieron ${cells.length}.`);
      const [n, ds, d, ss, s, e] = cells.map(cell => cell.trim());
      // Un estado desconocido se conserva y se cuenta por separado.
      const st = Object.hasOwn(STATES, e.toUpperCase()) ? STATES[e.toUpperCase()] : 'UNKNOWN';
      if (st === 'UNKNOWN') warnings.push(`Línea ${line}, N° ${n || '(vacío)'}: estado no reconocido ${e ? `«${e}»` : '(vacío)'}. Se incluye como «Sin estado válido».`);
      if (!/^\d+$/.test(n)) warnings.push(`Línea ${line}: N° ${n ? `«${n}» no es un entero correlativo` : 'vacío'}. Se conserva la fila.`);
      if (!d) warnings.push(`Línea ${line}: dependencia sin nombre. Se conserva como grupo independiente para esta fila.`);
      return { n, ds, d, ss, s, e, st, line };
    });

    // Seis columnas originales, antes de inferir siglas. Se conservan el orden de
    // las filas, las mayúsculas y los duplicados; se ignoran espacios exteriores,
    // filas vacías y diferencias de representación del CSV (BOM/comillas/CRLF).
    const signature = JSON.stringify(rows.map(({ n, ds, d, ss, s, e }) => [n, ds, d, ss, s, e]));

    // Solo se completa la sigla vacía si el nombre tiene una única sigla candidata.
    // Si hay dos siglas para un mismo nombre, sus grupos nunca se mezclan.
    const candidates = new Map();
    rows.forEach(row => {
      if (!row.d || !row.ds) return;
      if (!candidates.has(row.d)) candidates.set(row.d, new Set());
      candidates.get(row.d).add(row.ds);
    });
    const seen = new Map();
    rows.forEach(row => {
      const options = candidates.get(row.d);
      if (!row.ds) {
        if (options?.size === 1) row.ds = [...options][0];
        else if (options?.size > 1) warnings.push(`Línea ${row.line}: sigla de dependencia vacía y nombre ambiguo «${row.d}». Se mantiene en un grupo sin sigla.`);
      }
      row.depId = row.d ? JSON.stringify([row.ds, row.d]) : JSON.stringify([row.ds, '', row.line]);
      row.cat = category(row.ds, row.d);
      if (/^\d+$/.test(row.n)) {
        const key = row.n.replace(/^0+(?=\d)/, '');
        if (seen.has(key)) warnings.push(`N° ${row.n} duplicado en las líneas ${seen.get(key)} y ${row.line}. Se conservan ambos registros.`);
        else seen.set(key, row.line);
      }
    });
    const groups = new Map();
    rows.forEach(row => {
      if (!groups.has(row.depId)) groups.set(row.depId, { id: row.depId, d: row.d, ds: row.ds, cat: row.cat, rows: [] });
      groups.get(row.depId).rows.push(row);
    });
    const deps = [...groups.values()].map(({ rows: groupRows, ...dep }) => ({ ...dep, c: counts(groupRows) }));
    return { rows, deps, warnings, totals: counts(rows), signature };
  }

  // Mantiene la semántica original: KPIs globales; anillo por dependencia/categoría;
  // tabla con todos los filtros, búsqueda y ordenamiento.
  function scope(rows, filters, ignoreState = false) {
    return rows.filter(row => (!filters.dep || row.depId === filters.dep) && (!filters.cat || row.cat === filters.cat) && (ignoreState || !filters.st || row.st === filters.st));
  }

  function filteredRows(rows, filters) {
    const query = normalize(filters.q || '');
    return scope(rows, filters).filter(row => !query || normalize(`${row.ss} ${row.s} ${row.d} ${row.ds}`).includes(query))
      .sort((a, b) => String(a[filters.sort]).localeCompare(String(b[filters.sort]), 'es', { numeric: filters.sort === 'n' }) * filters.dir);
  }

  function reconcileFilters(filters, snapshot) {
    const removed = [];
    if (filters.cat && !snapshot.rows.some(row => row.cat === filters.cat)) { filters.cat = null; removed.push('categoría'); }
    if (filters.dep && !snapshot.deps.some(dep => dep.id === filters.dep && (!filters.cat || dep.cat === filters.cat))) { filters.dep = null; removed.push('dependencia'); }
    if (filters.st && !snapshot.rows.some(row => row.st === filters.st)) { filters.st = null; removed.push('estado'); }
    return removed;
  }

  const api = Object.freeze({ DataError, CATEGORIES, parseCSV, parseSheet, counts, percent, share, scope, filteredRows, reconcileFilters });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UNHData = api;
})(globalThis);
