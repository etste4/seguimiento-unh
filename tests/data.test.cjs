const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DataError, parseCSV, parseSheet, counts, percent, share, scope, filteredRows, reconcileFilters } = require('../data.js');

const HEADER = 'N°,SIGLAS DEPENDENCIA,DEPENDENCIA,SIGLAS SECCIÓN,SECCIÓN,Estado';
const csv = (...rows) => [HEADER, ...rows].join('\r\n');
const state = values => ({ st: null, dep: null, cat: null, q: '', sort: 'n', dir: 1, ...values });
const failsAs = kind => error => error instanceof DataError && error.kind === kind;

test('CSV UTF-8, BOM, comas, comillas escapadas, saltos y líneas vacías', () => {
  const result = parseSheet('\uFEFF' + csv('', '1,OTI,"OFICINA, TECNOLOGÍA",,"Unidad ""Ñ""\r\nAcadémica",SI', ',,,,,', '   '));
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].d, 'OFICINA, TECNOLOGÍA');
  assert.equal(result.rows[0].s, 'Unidad "Ñ"\nAcadémica');
  assert.equal(result.rows[0].ss, '');
  assert.equal(result.rows[0].line, 3);
  assert.equal(parseCSV('a,b\rc,d\ne,f\r\ng,h').length, 4);
  assert.equal(parseCSV('"a" ,"b"').at(0).cells[0], 'a');
});

test('acepta la cabecera real publicada, con plural y sin tildes', () => {
  const result = parseSheet('N°,SIGLAS DEPENDENCIAS,DEPENDENCIA,SIGLAS SECCION,SECCION,Estado\n1,A,A,A,A,SI');
  assert.equal(result.totals.SI, 1);
});

test('no depende del número de filas y calcula indicadores y porcentajes', () => {
  const result = parseSheet(csv('1,A,ALFA,A,UNO,SI', '2,A,ALFA,B,DOS,NO', '3,B,BETA,C,TRES,EN PROCESO', '4,B,BETA,D,CUATRO,SI'));
  assert.deepEqual(result.totals, { SI: 2, WIP: 1, NO: 1, UNKNOWN: 0, t: 4 });
  assert.equal(result.deps.length, 2);
  assert.equal(percent(result.totals.SI, result.totals.t), 50);
  assert.equal(result.deps[0].c.t, 2);
  const many = parseSheet(csv(...Array.from({ length: 203 }, (_, i) => `${i + 1},A,ALFA,S,SECCIÓN,SI`)));
  assert.equal(many.totals.t, 203);
  assert.equal(many.deps[0].c.SI, 203);
});

test('cabeceras sin registros representan una hoja vacía sin divisiones por cero', () => {
  const result = parseSheet(csv('', ',,,,,', ' '));
  assert.deepEqual(result.totals, counts([]));
  assert.equal(result.deps.length, 0);
  assert.equal(percent(0, 0), 0);
  assert.equal(share(0, 0), 0);
});

test('distingue ausencia de respuesta y CSV estructuralmente inválido', () => {
  for (const text of ['', ' \n', '\uFEFF', ',,,,,']) assert.throws(() => parseSheet(text), failsAs('empty'));
  for (const text of ['<html>Sin acceso</html>', 'a,b,c,d,e,f', csv('1,A,A,S,S'), csv('1,A,A,S,S,SI,OTRO')]) {
    assert.throws(() => parseSheet(text), failsAs('csv'));
  }
});

test('rechaza comillas incompletas, caracteres tras el cierre y comillas internas', () => {
  for (const row of ['1,A,A,S,"texto,SI', '1,A,A,S,"texto"x,SI', '1,A,A,S,tex"to,SI']) {
    assert.throws(() => parseSheet(csv(row)), failsAs('csv'));
  }
});

test('estados desconocidos permanecen visibles y nunca pasan a EN PROCESO', () => {
  const result = parseSheet(csv('1,A,ALFA,S,S,PENDIENTE', '2,A,ALFA,S,S,', '3,A,ALFA,S,S,__proto__', '4,A,ALFA,S,S,EN PROCESO', '5,A,ALFA,S,S, si '));
  assert.equal(result.totals.UNKNOWN, 3);
  assert.equal(result.totals.WIP, 1);
  assert.equal(result.totals.SI, 1);
  assert.equal(percent(result.totals.SI, result.totals.t), 20);
  assert.equal(result.rows[0].e, 'PENDIENTE');
  assert.equal(result.warnings.length, 3);
});

test('reporta correlativos duplicados sin eliminar registros, incluso con ceros iniciales', () => {
  const result = parseSheet(csv('61,A,ALFA,S,S,SI', '061,B,BETA,S,S,NO', '61,A,ALFA,T,T,SI', 'X,A,ALFA,S,S,SI'));
  assert.equal(result.rows.length, 4);
  assert.equal(result.warnings.filter(w => w.includes('duplicado')).length, 2);
  assert.ok(result.warnings.some(w => w.includes('no es un entero')));
});

test('completa siglas vacías únicamente si existe una candidata sin ambigüedad', () => {
  const result = parseSheet(csv('1,,OFICINA,S,S,SI', '2,OTI,OFICINA,T,T,NO', '3,,SIN SIGLA,S,S,SI'));
  assert.equal(result.rows[0].ds, 'OTI');
  assert.equal(result.rows[0].depId, result.rows[1].depId);
  assert.equal(result.rows[0].cat, 'Administración');
  assert.equal(result.rows[2].ds, '');
  assert.equal(result.deps.length, 2);
});

test('el mismo nombre con distintas siglas no se fusiona; la sigla vacía ambigua se reporta', () => {
  const result = parseSheet(csv('1,A,OFICINA,S,S,SI', '2,B,OFICINA,T,T,NO', '3,,OFICINA,U,U,SI', '4,A,OTRO NOMBRE,S,S,SI'));
  assert.equal(result.deps.length, 4);
  assert.notEqual(result.rows[0].depId, result.rows[1].depId);
  assert.notEqual(result.rows[0].depId, result.rows[3].depId);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.rows[2].ds, '');
});

test('dependencias sin nombre no se agrupan por accidente', () => {
  const result = parseSheet(csv('1,,,S,S,SI', '2,,,S,S,NO'));
  assert.equal(result.deps.length, 2);
  assert.equal(result.warnings.length, 2);
});

test('mantiene las categorías originales, incluidos órganos sin categoría', () => {
  const result = parseSheet(csv('1,ASUN,ASAMBLEA,S,S,SI', '2,RECT,RECTORADO,S,S,SI', '3,FCA,FACULTAD DE CIENCIAS,S,S,SI', '4,VRAC,VICERRECTORADO,S,S,SI'));
  assert.deepEqual(result.rows.map(r => r.cat), ['', 'Administración', 'Facultades', 'Académico e investigación']);
});

test('combina filtros, busca sin distinguir tildes, y ordena correlativos numéricamente', () => {
  const result = parseSheet(csv('10,OTI,OFICINA,S,Gestión académica,SI', '2,OTI,OFICINA,T,Gestión técnica,NO', '1,FCA,FACULTAD,S,Gestión académica,SI'));
  const filters = state({ cat: 'Administración', st: 'SI', q: 'gestion' });
  assert.equal(filteredRows(result.rows, filters).length, 1);
  assert.equal(scope(result.rows, filters, true).length, 2);
  assert.deepEqual(filteredRows(result.rows, state()).map(r => r.n), ['1', '2', '10']);
  assert.deepEqual(filteredRows(result.rows, state({ dir: -1 })).map(r => r.n), ['10', '2', '1']);
  assert.equal(filteredRows(result.rows, state({ dep: result.rows[0].depId })).length, 2);
});

test('una actualización conserva filtros válidos, búsqueda y ordenamiento', () => {
  const first = parseSheet(csv('1,OTI,OFICINA,S,S,SI'));
  const filters = state({ dep: first.deps[0].id, cat: 'Administración', st: 'SI', q: 'S', sort: 's', dir: -1 });
  const expected = { ...filters };
  const next = parseSheet(csv('2,OTI,OFICINA,S,S,SI', '3,OTI,OFICINA,T,T,NO'));
  assert.deepEqual(reconcileFilters(filters, next), []);
  assert.deepEqual(filters, expected);
  const removed = reconcileFilters(filters, parseSheet(csv('4,FCA,FACULTAD,S,S,NO')));
  assert.deepEqual(removed, ['categoría', 'dependencia', 'estado']);
  assert.equal(filters.q, 'S');
  assert.equal(filters.sort, 's');
  assert.equal(filters.dir, -1);
});

test('compara las seis columnas originales y detecta cambios en cualquiera de ellas', () => {
  const values = ['1', 'OTI', 'OFICINA', 'S', 'SECCIÓN', 'SI'];
  const baseline = parseSheet(csv(values.join(','))).signature;
  const replacements = ['2', 'OTRO', 'OTRA OFICINA', 'S2', 'OTRA SECCIÓN', 'NO'];
  replacements.forEach((replacement, index) => {
    const changed = [...values];
    changed[index] = replacement;
    assert.notEqual(parseSheet(csv(changed.join(','))).signature, baseline, `Columna ${index + 1}`);
  });
  const missing = parseSheet(csv('1,OTI,OFICINA,S,S,SI', '2,,OFICINA,T,T,NO'));
  const explicit = parseSheet(csv('1,OTI,OFICINA,S,S,SI', '2,OTI,OFICINA,T,T,NO'));
  assert.equal(missing.rows[1].ds, explicit.rows[1].ds);
  assert.notEqual(missing.signature, explicit.signature, 'la inferencia no oculta cambios en la fuente');
});

test('la comparación respeta orden, altas, bajas y duplicados; ignora formato CSV y filas vacías', () => {
  const a = '1,OTI,OFICINA,S,SECCIÓN,SI', b = '2,OTI,OFICINA,T,OTRA,NO';
  const baseline = parseSheet(csv(a, b)).signature;
  assert.notEqual(parseSheet(csv(b, a)).signature, baseline);
  assert.notEqual(parseSheet(csv(a)).signature, baseline);
  assert.notEqual(parseSheet(csv(a, b, b)).signature, baseline);
  const equivalent = '\uFEFF' + [HEADER, '', '"1","OTI","OFICINA","S","SECCIÓN","SI"', ',,,,,', ' 2 , OTI , OFICINA , T , OTRA , NO ', ''].join('\n');
  assert.equal(parseSheet(equivalent).signature, baseline);
  assert.equal(parseSheet(HEADER).signature, '[]');
  assert.notEqual(parseSheet(csv(a.toLowerCase(), b)).signature, baseline);
});
