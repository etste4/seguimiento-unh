
// La única URL de producción se obtiene de config.js.
const SHEET_CSV_URL = UNH_CONFIG.CSV_URL;
const REFRESH_MS = UNH_CONFIG.REFRESH_MS;
const FIRMA = "Archivo Central – Universidad Nacional de Huancavelica";

/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const LABEL = {si:"Cumple", proceso:"En proceso", no:"No cumple", na:"Sin estado válido"};
const ORDER = {no:0, proceso:1, na:2, si:3};
const BUCKETS = [
  {k:"b0", l:"Sin avance", r:"0 %", c:"var(--no)", t:p => p === 0},
  {k:"b1", l:"Inicial", r:"1–49 %", c:"var(--lo)", t:p => p > 0 && p < 50},
  {k:"b2", l:"Avanzado", r:"50–99 %", c:"var(--pr)", t:p => p >= 50 && p < 100},
  {k:"b3", l:"Completo", r:"100 %", c:"var(--si)", t:p => p === 100}
];
const lvl = p => BUCKETS.find(b => b.t(p));
const lvlColor = p => lvl(p).c;
const lvlInk = p => p === 100 ? "var(--si-ink)" : p >= 50 ? "var(--pr-ink)" : "var(--no-ink)";
const plural = (n, a, b) => n === 1 ? a : b;
const title = s => { const t = String(s ?? "").trim(); return t && t === t.toUpperCase() ? t.toLowerCase().replace(/(^|\s|\()(\p{L})/gu, (m,a,b) => a + b.toUpperCase()).replace(/\b(De|Del|La|Las|Los|Y|E|En|Para)\b/g, w => w.toLowerCase()) : t; };
// Adaptador exacto A:F del lector validado del panel anterior.
function rowsToData(snapshot){
  const states = {SI:"si", WIP:"proceso", NO:"no", UNKNOWN:"na"};
  return snapshot.rows.map(r => ({i:r.n, sigla:r.ss, nombre:title(r.s), depSig:r.ds,
    depNom:title(r.d), depId:r.depId, estado:states[r.st], rawEstado:r.e,
    grupo:r.cat || "Sin categoría"}));
}

/* ---------- estado ---------- */
const ui = {tab:"ind", status:"all", dep:"", q:"", mapGroup:"Todas", bucket:"", pFilter:"all", pGroup:"Todas", pq:"", sort:{k:"i", dir:1}};
let DATA = [], DEPS = [], C = {si:0, proceso:0, no:0, na:0, T:0}, openDep = null, firstPaint = true, hasData = false;
function build(data){
  DATA = data;
  const map = new Map();
  DATA.forEach(d => { if (!map.has(d.depId)) map.set(d.depId, {id:d.depId, sig:d.depSig || "Sin sigla", nom:d.depNom, grupo:d.grupo, si:0, proceso:0, no:0, na:0, total:0, secs:[]});
    const g = map.get(d.depId); g[d.estado]++; g.total++; g.secs.push(d); });
  DEPS = [...map.values()].map(g => ({...g, pct:pct(g.si, g.total), pend:g.total - g.si}));
  C = {si:0, proceso:0, no:0, na:0, T:DATA.length}; DATA.forEach(d => C[d.estado]++);
}
const GROUPS = () => ["Todas", ...[...new Set(DEPS.map(d => d.grupo))].sort()];
const W = (d, k) => (d.total ? d[k] / d.total * 100 : 0) + "%";
function countUp(el, to, suf = ""){ cancelAnimationFrame(el._countFrame); const t0 = performance.now(), d = 1000; const st = t => { const p = Math.min((t - t0) / d, 1); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))) + suf; if (p < 1) el._countFrame = requestAnimationFrame(st); }; el._countFrame = requestAnimationFrame(st); }
function grow(root = document){ requestAnimationFrame(() => requestAnimationFrame(() => root.querySelectorAll("[data-w]").forEach(e => e.style[e.dataset.prop || "width"] = e.dataset.w))); }

/* ---------- héroe + buscador ---------- */
function renderHero(){
  const R = 100, L = 2 * Math.PI * R, gap = 8; let off = 0;
  $("#heroSegs").innerHTML = [["si","var(--si)"],["proceso","var(--pr)"],["no","var(--no)"],["na","var(--ink-3)"]].map(([k, col]) => {
    if (!C.T || !C[k]) return "";
    const len = C[k] / C.T * L, seg = Math.max(len - gap, 2);
    const s = `<circle cx="150" cy="150" r="${R}" fill="none" stroke="${col}" stroke-width="20" stroke-linecap="round" stroke-dasharray="${seg} ${L - seg}" stroke-dashoffset="${-off}"/>`; off += len; return s; }).join("");
  $("#heroPct").textContent = pct(C.si, C.T) + "%";
  const z = DEPS.filter(d => d.pct === 0).sort((a, b) => b.pend - a.pend).slice(0, 4);
  $("#quick").innerHTML = z.length ? `Sin avance aún:` + z.map(d => `<button data-dep="${esc(d.id)}">${esc(d.sig)}</button>`).join("") : "";
}
let sIdx = -1, sItems = [];
function suggest(q){
  const box = $("#sugg"), n = norm(q);
  if (!n){ box.hidden = true; $("#heroWrap").classList.remove("open"); $("#finderBox").setAttribute("aria-expanded", "false"); return; }
  const hits = DEPS.map(d => {
    const a = norm(d.sig), b = norm(d.nom);
    let sc = a === n ? 100 : a.startsWith(n) ? 80 : b.startsWith(n) ? 70 : b.includes(n) ? 50 : a.includes(n) ? 40 : 0;
    if (!sc && d.secs.some(s => norm(s.sigla).includes(n) || norm(s.nombre).includes(n))) sc = 20;
    return {d, sc};
  }).filter(x => x.sc).sort((x, y) => y.sc - x.sc || x.d.sig.localeCompare(y.d.sig)).slice(0, 8);
  sItems = hits.map(h => h.d); sIdx = hits.length ? 0 : -1;
  box.innerHTML = hits.length ? hits.map((h, i) => `<button role="option" class="${i === 0 ? "act" : ""}" data-dep="${esc(h.d.id)}">
    <span class="av" style="background:${lvlColor(h.d.pct)}">${esc(h.d.sig.slice(0,6))}</span>
    <span><b>${esc(h.d.nom)}</b><small>${esc(h.d.sig)} · ${h.d.pend ? h.d.pend + " " + plural(h.d.pend, "pendiente", "pendientes") : "al día"}${h.sc === 20 ? " · contiene la sección buscada" : ""}</small></span>
    <span class="pc" style="color:${lvlInk(h.d.pct)}">${h.d.pct}%</span></button>`).join("")
    : `<div class="none">No encontramos «${esc(q)}». Prueba con la sigla o parte del nombre.</div>`;
  box.hidden = false; $("#heroWrap").classList.add("open"); $("#finderBox").setAttribute("aria-expanded", "true");
}
const finder = $("#finder");
finder.addEventListener("input", e => suggest(e.target.value));
finder.addEventListener("focus", e => e.target.value && suggest(e.target.value));
finder.addEventListener("keydown", e => {
  const opts = $$("#sugg button");
  if (e.key === "ArrowDown" || e.key === "ArrowUp"){ e.preventDefault(); if (!opts.length) return; sIdx = (sIdx + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length; opts.forEach((o, i) => o.classList.toggle("act", i === sIdx)); opts[sIdx].scrollIntoView({block:"nearest"}); }
  if (e.key === "Enter" && sItems[sIdx]){ e.preventDefault(); pick(sItems[sIdx].id); }
  if (e.key === "Escape") hideSugg();
});
$("#finderGo").onclick = () => { if (sItems[sIdx]) pick(sItems[sIdx].id); else { suggest(finder.value); finder.focus(); } };
document.addEventListener("click", e => { if (!e.target.closest("#finderBox")) hideSugg(); });
function hideSugg(){ $("#sugg").hidden = true; $("#heroWrap").classList.remove("open"); $("#finderBox").setAttribute("aria-expanded", "false"); }
function pick(sig){ hideSugg(); finder.value = DEPS.find(d => d.id === sig)?.nom || ""; openDrawer(sig); }

/* ---------- indicadores ---------- */
function renderKPIs(){
  const full = DEPS.filter(d => d.pct === 100).length, zero = DEPS.filter(d => d.pct === 0).length, pend = C.T - C.si;
  const set = (id, v, suf = "") => { const el = $(id); cancelAnimationFrame(el._countFrame); el.dataset.to = v; el.dataset.suf = suf; el.textContent = v + suf; };
  set("#kCump", pct(C.si, C.T), "%"); $("#kCumpS").textContent = `${C.si} de ${C.T} secciones al día`;
  set("#kPend", pend); $("#kPendS").textContent = `${C.no} en NO · ${C.proceso} en proceso${C.na ? ` · ${C.na} sin estado válido` : ""}`;
  set("#kFull", full); $("#kFullS").textContent = `de ${DEPS.length} oficinas (${pct(full, DEPS.length)} %)`;
  set("#kZero", zero); $("#kZeroS").textContent = !DEPS.length ? "sin oficinas en el CSV publicado" : zero ? "ninguna sección al día todavía" : "¡todas tienen avance!";
}
function miniRing(p, size = 62){ const r = size / 2 - 6, L = 2 * Math.PI * r, c = size / 2;
  return `<svg class="mring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--line)" stroke-width="7"/><circle class="arc" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${lvlColor(p)}" stroke-width="7" stroke-linecap="round" stroke-dasharray="0 ${L}" data-w="${p / 100 * L} ${L}" data-prop="strokeDasharray" transform="rotate(-90 ${c} ${c})"/><text x="${c}" y="${c + 4.5}" text-anchor="middle" font-size="${size / 4.6}">${p}%</text></svg>`; }
function renderGroups(){
  $("#grpBox").innerHTML = GROUPS().slice(1).map(g => {
    const ds = DEPS.filter(d => d.grupo === g), t = {si:0, proceso:0, no:0, na:0, total:0};
    ds.forEach(d => { t.si += d.si; t.proceso += d.proceso; t.no += d.no; t.na += d.na; t.total += d.total; });
    const full = ds.filter(d => d.pct === 100).length;
    return `<div class="grp">${miniRing(pct(t.si, t.total))}<div><b>${esc(g)}</b><small>${ds.length} oficinas · ${full} al 100 % · ${t.total - t.si} ${plural(t.total - t.si, "sección pendiente", "secciones pendientes")}</small>
      <div class="bar"><i class="s" data-w="${W(t, "si")}"></i><i class="p" data-w="${W(t, "proceso")}"></i><i class="n" data-w="${W(t, "no")}"></i>${t.na ? `<i class="u" data-w="${W(t, "na")}"></i>` : ""}</div></div></div>`;
  }).join("") + `<div class="legend" style="margin-top:12px"><span><i style="background:var(--si)"></i>Cumple</span><span><i style="background:var(--pr)"></i>En proceso</span><span><i style="background:var(--no)"></i>No cumple</span></div>`;
}
function renderCols(){
  const counts = BUCKETS.map(b => DEPS.filter(d => b.t(d.pct)).length), max = Math.max(...counts, 1);
  $("#cols").innerHTML = BUCKETS.map((b, i) => `<button class="colb" data-bucket="${b.k}" aria-pressed="${ui.bucket === b.k}" title="Resaltar oficinas: ${b.l}">
    <span class="v num" style="color:${b.c}">${counts[i]}</span>
    <span class="col" style="background:${b.c}" data-w="${counts[i] ? Math.max(counts[i] / max * 100, 3) * 1.55 : 0}px" data-prop="height"></span>
    <span class="l">${b.l}<small>${b.r}</small></span></button>`).join("");
}
function renderTop(){
  const top = DEPS.filter(d => d.pend > 0).sort((a, b) => b.pend - a.pend || b.no - a.no).slice(0, 8), max = Math.max(...top.map(d => d.pend), 1);
  $("#topPend").innerHTML = top.map(d => `<button class="hb" data-dep="${esc(d.id)}" title="${esc(d.nom)}">
    <span class="sg">${esc(d.sig)}</span>
    <span class="tr"><i style="background:var(--no)" data-w="${d.no / max * 100}%"></i><i style="background:var(--pr)" data-w="${d.proceso / max * 100}%"></i>${d.na ? `<i style="background:var(--ink-3)" data-w="${d.na / max * 100}%"></i>` : ""}</span>
    <span class="v num">${d.pend}</span></button>`).join("");
}
function renderMosaic(){
  const list = [...DEPS].sort((a, b) => a.pct - b.pct || b.pend - a.pend || a.sig.localeCompare(b.sig));
  $("#mosaic").innerHTML = list.map(d => `<button class="tile" data-dep="${esc(d.id)}" data-b="${lvl(d.pct).k}" style="background:${lvlColor(d.pct)}" aria-label="${esc(d.nom)}: ${d.pct}%">
    <b>${esc(d.sig)}</b><span><span class="p num">${d.pct}%</span><br><small>${d.si}/${d.total} secciones</small></span></button>`).join("");
  applyBucket();
}
function applyBucket(){
  $("#mosaic").classList.toggle("dim", !!ui.bucket);
  $$("#mosaic .tile").forEach(t => t.classList.toggle("off", !!ui.bucket && t.dataset.b !== ui.bucket));
  $$("#cols .colb").forEach(c => c.setAttribute("aria-pressed", c.dataset.bucket === ui.bucket));
}

/* mapa radial */
const CX = 430, R0 = 200, R1 = 360;
function renderMap(){
  const groups = GROUPS().slice(1), total = DEPS.length, GAP = 8 * Math.PI / 180, TOP = 18 * Math.PI / 180;
  const span = 2 * Math.PI - GAP * (groups.length - 1) - TOP; let a = -Math.PI / 2 + TOP / 2, svg = "", spokes = "", dots = "", labels = "";
  [100, 50, 0].forEach(p => { const r = R0 + (100 - p) / 100 * (R1 - R0); svg += `<circle class="guide" cx="${CX}" cy="${CX}" r="${r}"/><text class="glabel" x="${CX}" y="${CX - r - 6}" text-anchor="middle">${p} %</text>`; });
  groups.forEach(g => {
    const list = DEPS.filter(d => d.grupo === g).sort((x, y) => y.pct - x.pct || x.sig.localeCompare(y.sig));
    const gSpan = span * list.length / total, mid = a + gSpan / 2;
    labels += `<text class="sector" x="${CX + Math.cos(mid) * 396}" y="${CX + Math.sin(mid) * 396}" text-anchor="${Math.abs(Math.cos(mid)) < .25 ? "middle" : Math.cos(mid) > 0 ? "start" : "end"}" dominant-baseline="middle">${esc(g === "Académico e investigación" ? "Académico" : g)}</text>`;
    list.forEach((d, i) => {
      const ang = a + gSpan * (i + .5) / list.length, r = R0 + (100 - d.pct) / 100 * (R1 - R0), x = CX + Math.cos(ang) * r, y = CX + Math.sin(ang) * r, rad = Math.min(6 + Math.sqrt(d.total) * 2.6, 16);
      const lab = d.pct < 100 ? `<text x="${Math.cos(ang) * (rad + 6)}" y="${Math.sin(ang) * (rad + 6)}" text-anchor="${Math.cos(ang) > 0 ? "start" : "end"}" dominant-baseline="middle">${esc(d.sig)}</text>` : "";
      spokes += `<line class="spoke" data-g="${esc(g)}" x1="${CX}" y1="${CX}" x2="${x}" y2="${y}" opacity=".5"/>`;
      dots += `<g class="dot" data-dep="${esc(d.id)}" data-g="${esc(g)}" data-x="${x}" data-y="${y}" style="transform:translate(${CX}px,${CX}px)" tabindex="0" role="button" aria-label="${esc(d.nom)}: ${d.pct}%"><circle r="${rad}" fill="${lvlColor(d.pct)}"/>${lab}</g>`;
    });
    a += gSpan + GAP;
  });
  const P = pct(C.si, C.T);
  $("#map").innerHTML = svg + spokes + labels + `<defs><radialGradient id="hubg" cx="35%" cy="30%"><stop offset="0" stop-color="#3c74d6"/><stop offset="1" stop-color="#143a7a"/></radialGradient></defs>
    <g class="orbit"><circle cx="${CX}" cy="${CX}" r="134" fill="none" stroke="var(--gold)" stroke-width="2" stroke-dasharray="4 7"/></g>
    <circle cx="${CX}" cy="${CX}" r="118" fill="url(#hubg)"/>
    <circle cx="${CX}" cy="${CX}" r="118" fill="none" stroke="var(--gold)" stroke-width="5" stroke-linecap="round" stroke-dasharray="${P / 100 * 741} 741" transform="rotate(-90 ${CX} ${CX})"/>
    <text class="hub-t" x="${CX}" y="${CX + 8}" text-anchor="middle">${P}%</text><text class="hub-s" x="${CX}" y="${CX + 38}" text-anchor="middle">INSTITUCIONAL</text>` + dots;
  $("#mapChips").innerHTML = GROUPS().map(g => `<button class="chip" data-mg="${esc(g)}" aria-pressed="${ui.mapGroup === g}">${esc(g)}</button>`).join("");
  applyMapGroup();
}
function flyDots(){ $$("#map .dot").forEach((g, i) => setTimeout(() => g.style.transform = `translate(${g.dataset.x}px,${g.dataset.y}px)`, 60 + i * 16)); }
function applyMapGroup(){ const on = ui.mapGroup !== "Todas"; $("#map").classList.toggle("dim", on); $$("#map .dot,#map .spoke").forEach(e => e.classList.toggle("off", on && e.dataset.g !== ui.mapGroup)); $$("#mapChips .chip").forEach(c => c.setAttribute("aria-pressed", c.dataset.mg === ui.mapGroup)); }

/* tooltip compartido (mapa + mosaico + top) */
const tip = $("#tip");
document.addEventListener("mousemove", e => {
  const t = e.target.closest("#map .dot, .tile, .hb");
  if (!t){ tip.classList.remove("on"); return; }
  const d = DEPS.find(z => z.id === t.dataset.dep); if (!d) return;
  tip.innerHTML = `<b>${esc(d.nom)}</b><span style="color:var(--ink-3)">${esc(d.sig)} · ${esc(d.grupo)}</span>
    <div class="bar"><i class="s" style="width:${W(d,"si")}"></i><i class="p" style="width:${W(d,"proceso")}"></i><i class="n" style="width:${W(d,"no")}"></i>${d.na ? `<i class="u" style="width:${W(d,"na")}"></i>` : ""}</div>
    <b style="display:inline;color:${lvlInk(d.pct)}">${d.pct}%</b> · ${d.pend ? d.pend + " " + plural(d.pend, "pendiente", "pendientes") : "al día"}`;
  tip.style.left = Math.min(e.clientX + 16, innerWidth - 250) + "px"; tip.style.top = Math.max(e.clientY - 20, 10) + "px"; tip.classList.add("on");
});
$("#map").addEventListener("keydown", e => { const g = e.target.closest(".dot"); if (g && (e.key === "Enter" || e.key === " ")){ e.preventDefault(); openDrawer(g.dataset.dep); } });

/* ---------- pendientes ---------- */
function pendDeps(){
  const q = norm(ui.pq);
  return DEPS.filter(d => d.pend > 0)
    .filter(d => ui.pFilter === "all" || (ui.pFilter === "no" ? d.no > 0 : d.proceso > 0 && d.no === 0 && d.na === 0))
    .filter(d => ui.pGroup === "Todas" || d.grupo === ui.pGroup)
    .filter(d => !q || norm(d.sig + " " + d.nom).includes(q))
    .sort((a, b) => a.pct - b.pct || b.pend - a.pend);
}
function renderPend(){
  if (!hasData || !DATA.length){ $("#pGroups").replaceChildren(); $("#pendSub").textContent = hasData ? "El CSV publicado no contiene registros." : "Todavía no hay datos cargados."; $("#pendCnt").textContent = hasData ? "0" : "—"; $("#plist").innerHTML = `<div class="empty">${$("#pendSub").textContent}</div>`; return; }
  const all = DEPS.filter(d => d.pend > 0), list = pendDeps();
  $("#pendCnt").textContent = all.length;
  $("#pendSub").textContent = `${all.length} de ${DEPS.length} oficinas tienen secciones por registrar o en proceso (${C.T - C.si} secciones en total).`;
  $("#pGroups").innerHTML = GROUPS().map(g => `<button class="chip" data-pg="${esc(g)}" aria-pressed="${ui.pGroup === g}">${esc(g)}</button>`).join("");
  $$("#pSeg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.p === ui.pFilter));
  $("#plist").innerHTML = list.length ? list.map(d => {
    const items = d.secs.filter(s => s.estado !== "si").sort((a, b) => ORDER[a.estado] - ORDER[b.estado]);
    return `<article class="pcard ${d.no ? "" : "prog"}">
      <header><span class="av" style="background:${lvlColor(d.pct)}">${esc(d.sig.slice(0,6))}</span>
        <div><h4>${esc(d.nom)}</h4><small>${esc(d.sig)} · ${esc(d.grupo)} · ${d.pct}% al día</small></div>
        <div class="big"><b class="num">${d.pend}</b><small>${plural(d.pend, "pendiente", "pendientes")}</small></div></header>
      <div class="bar"><i class="s" data-w="${W(d,"si")}"></i><i class="p" data-w="${W(d,"proceso")}"></i><i class="n" data-w="${W(d,"no")}"></i>${d.na ? `<i class="u" data-w="${W(d,"na")}"></i>` : ""}</div>
      <div class="pitems">${items.map(s => `<div class="pitem"><span><b>${esc(s.sigla)}</b>${esc(s.nombre)}</span><span class="badge ${s.estado}">${LABEL[s.estado]}</span></div>`).join("")}</div>
      <footer><button class="btn alt sm" data-copy="${esc(d.id)}">Copiar aviso</button><button class="btn alt sm" data-dep="${esc(d.id)}">Ver ficha</button></footer></article>`;
  }).join("") : `<div class="allgood">${all.length ? "Ninguna oficina coincide con los filtros." : "🎉 ¡Todas las oficinas están al día!"}</div>`;
  if (ui.tab === "pend") grow($("#plist"));
}
function aviso(d){
  const items = d.secs.filter(s => s.estado !== "si").sort((a, b) => ORDER[a.estado] - ORDER[b.estado]);
  return `Estimada ${d.nom} (${d.sig}):\n\nSegún el seguimiento del Programa de Control de Documentación Archivística, su oficina tiene ${d.pend} ${plural(d.pend, "sección pendiente", "secciones pendientes")} de registro:\n` +
    items.map(s => `• ${s.sigla} – ${s.nombre} (${LABEL[s.estado]})`).join("\n") + `\n\nLes agradeceremos completar el registro a la brevedad.\n${FIRMA}`;
}
async function copy(text, msg){
  try { await navigator.clipboard.writeText(text); }
  catch(e){ const t = Object.assign(document.createElement("textarea"), {value:text}); document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); }
  toast(msg);
}
$("#copyAll").onclick = () => { const l = pendDeps(); copy(`Oficinas con registro pendiente – Programa de Control de Documentación Archivística (${new Date().toLocaleDateString("es-PE")})\n\n` + l.map(d => `• ${d.sig} – ${d.nom}: ${d.pend} ${plural(d.pend, "pendiente", "pendientes")} (${d.no} en NO, ${d.proceso} en proceso)`).join("\n"), `Lista de ${l.length} oficinas copiada`); };
let pqT; $("#pq").addEventListener("input", e => { clearTimeout(pqT); pqT = setTimeout(() => { ui.pq = e.target.value.trim(); renderPend(); }, 150); });

/* ---------- tabla ---------- */
function filtered(){ const q = norm(ui.q); return DATA.filter(d => (ui.status === "all" || (ui.status === "pend" ? d.estado !== "si" : d.estado === ui.status)) && (!ui.dep || d.depId === ui.dep) && (!q || norm(`${d.sigla} ${d.nombre} ${d.depSig} ${d.depNom}`).includes(q))); }
function renderDepSel(){ $("#depSel").innerHTML = `<option value="">Todas las oficinas</option>` + [...DEPS].sort((a,b) => a.sig.localeCompare(b.sig)).map(d => `<option value="${esc(d.id)}">${esc(d.sig)} — ${esc(d.nom)}</option>`).join(""); $("#depSel").value = ui.dep; }
function renderTable(){
  const rows = filtered(), {k, dir} = ui.sort, v = d => k === "estado" ? ORDER[d.estado] : k === "dep" ? d.depSig : k === "nombre" ? d.nombre : d.i;
  rows.sort((a, b) => { const x = v(a), y = v(b); return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), "es", {numeric:k === "i"})) * dir || String(a.i).localeCompare(String(b.i), "es", {numeric:true}); });
  $("#tbody").innerHTML = rows.map(d => `<tr><td class="n num">${esc(d.i)}</td>
    <td class="c-sec"><span class="sg">${esc(d.sigla)}</span><span class="nm">${esc(d.nombre)}</span></td>
    <td class="c-dep">${d.depSig === d.sigla && d.depNom === d.nombre ? `<span class="self">Titular de la oficina</span>` : `<button class="dchip" data-dep="${esc(d.depId)}"><b>${esc(d.depSig)}</b>${esc(d.depNom)}</button>`}</td>
    <td class="c-est"><span class="badge ${d.estado}">${LABEL[d.estado]}</span></td></tr>`).join("");
  $("#empty").hidden = rows.length > 0;
  const c = {si:0, proceso:0, no:0, na:0}; rows.forEach(d => c[d.estado] !== undefined && c[d.estado]++);
  $("#cnt").textContent = hasData ? `Mostrando ${rows.length} de ${DATA.length} secciones` : "Todavía no hay datos cargados";
  $("#cntB").textContent = rows.length ? `${c.si} cumplen · ${c.proceso} en proceso · ${c.no} no cumplen${c.na ? ` · ${c.na} sin estado válido` : ""}` : "";
  $$("thead th").forEach(th => { const b = th.querySelector("button"), on = b.dataset.k === k; on ? th.setAttribute("aria-sort", dir > 0 ? "ascending" : "descending") : th.removeAttribute("aria-sort"); b.querySelector(".ar").textContent = on && dir < 0 ? "▼" : "▲"; });
  $$("#statusSeg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === ui.status));
  $("#depSel").value = ui.dep;
  const ch = []; if (ui.status !== "all") ch.push(["status", ui.status === "pend" ? "Pendientes" : LABEL[ui.status]]); if (ui.dep) ch.push(["dep", DEPS.find(d => d.id === ui.dep)?.nom || "Oficina"]); if (ui.q) ch.push(["q", `“${ui.q}”`]);
  $("#actf").hidden = !ch.length;
  $("#actf").innerHTML = "Filtros:" + ch.map(([k, t]) => `<button class="fchip" data-rm="${k}">${esc(t)}<i>✕</i></button>`).join("") + `<button class="link" data-clear>Limpiar todo</button>`;
}
let qT; $("#q").addEventListener("input", e => { clearTimeout(qT); qT = setTimeout(() => { ui.q = e.target.value.trim(); renderTable(); }, 150); });
$("#depSel").addEventListener("change", e => { ui.dep = e.target.value; renderTable(); });
$("#csvBtn").onclick = () => {
  const rows = [["N°","Sigla","Sección","Sigla oficina","Oficina","Estado"], ...filtered().map(d => [d.i, d.sigla, d.nombre, d.depSig, d.depNom, LABEL[d.estado]])];
  const a = Object.assign(document.createElement("a"), {href:URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n")], {type:"text/csv"})), download:"secciones-archivo-unh.csv"});
  a.click(); URL.revokeObjectURL(a.href);
};

/* ---------- ficha de oficina ---------- */
function openDrawer(sig, focus = true){
  const d = DEPS.find(z => z.id === sig); if (!d) return; openDep = sig; tip.classList.remove("on");
  $("#drAv").textContent = d.sig.slice(0, 6); $("#drAv").style.background = lvlColor(d.pct);
  $("#drTitle").textContent = d.nom;
  $("#drSub").innerHTML = `${esc(d.sig)} · ${esc(d.grupo)} · ${d.total} ${plural(d.total, "sección", "secciones")}`;
  const ok = d.pend === 0;
  $("#drVerdict").style.cssText = `background:${ok ? "var(--si-soft)" : d.no ? "var(--no-soft)" : "var(--pr-soft)"};color:${ok ? "var(--si-ink)" : d.no ? "var(--no-ink)" : "var(--pr-ink)"}`;
  $("#drVerdict").innerHTML = ok
    ? `<span class="vi" style="background:var(--si)">✓</span><div><b>¡Todo en orden!</b><small>Esta oficina registró todas sus secciones.</small></div>`
    : `<span class="vi" style="background:${d.no ? "var(--no)" : "var(--pr)"}">${d.pend}</span><div><b>${plural(d.pend, "Falta registrar 1 sección", `Faltan registrar ${d.pend} secciones`)}</b><small>${d.no} en NO · ${d.proceso} en proceso${d.na ? ` · ${d.na} sin estado válido` : ""} · ${d.pct}% al día</small></div>`;
  const [s, p, n] = $$("#drBar i"); s.style.width = W(d,"si"); p.style.width = W(d,"proceso"); n.style.width = W(d,"no");
  $("#drUnknown").hidden = !d.na; $("#drUnknown").style.width = W(d,"na");
  const pend = d.secs.filter(x => x.estado !== "si").sort((a, b) => ORDER[a.estado] - ORDER[b.estado]), done = d.secs.filter(x => x.estado === "si");
  const item = x => `<div class="dr-item"><div><b>${esc(x.sigla)}</b><span>${esc(x.nombre)}</span></div><span class="badge ${x.estado}">${LABEL[x.estado]}</span></div>`;
  $("#drList").innerHTML = (pend.length ? `<div class="dr-sub">Por registrar</div>` + pend.map(item).join("") : "") + (done.length ? `<div class="dr-sub">Al día</div>` + done.map(item).join("") : "");
  $("#drCopy").hidden = ok;
  $("#drawer").classList.add("on"); $("#veil").classList.add("on"); $("#drawer").setAttribute("aria-hidden", "false"); if (focus) $("#drClose").focus();
}
function closeDrawer(){ $("#drawer").classList.remove("on"); $("#veil").classList.remove("on"); $("#drawer").setAttribute("aria-hidden", "true"); }
$("#drClose").onclick = closeDrawer; $("#veil").onclick = closeDrawer;
$("#drCopy").onclick = () => copy(aviso(DEPS.find(d => d.id === openDep)), "Aviso copiado: pégalo en el correo o WhatsApp");
$("#drGo").onclick = () => { ui.dep = openDep; ui.status = "all"; ui.q = ""; $("#q").value = ""; renderTable(); closeDrawer(); setTab("sec", true); };
document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });

/* ---------- pestañas ---------- */
function setTab(t, scroll){
  ui.tab = t;
  $$("#tabs [role=tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === t));
  ["ind","pend","sec"].forEach(k => $("#v-" + k).hidden = k !== t);
  movePill();
  if (t === "ind"){ grow($("#v-ind")); animateKPIs(); }
  if (t === "pend") grow($("#plist"));
  if (scroll) $(".tabs-bar").scrollIntoView({behavior:"smooth"});
  try { history.replaceState(null, "", "#" + t); } catch(e){}
}
function movePill(){ const b = $(`#tabs [data-tab="${ui.tab}"]`), p = $("#tabPill"); p.style.left = b.offsetLeft + "px"; p.style.width = b.offsetWidth + "px"; }
function animateKPIs(){ $$("[data-count]").filter(el => el.dataset.to !== undefined).forEach(el => countUp(el, +el.dataset.to, el.dataset.suf)); }
addEventListener("resize", movePill);

/* animación al aparecer en pantalla */
const io = new IntersectionObserver(es => es.forEach(en => { if (!en.isIntersecting) return; const el = en.target;
  if (el.id === "map") flyDots(); else grow(el); io.unobserve(el); }), {threshold:.25});

/* ---------- clics globales ---------- */
document.addEventListener("click", e => {
  const t = e.target.closest("[data-tab],[data-tab-go],[data-theme-set],[data-dep],[data-copy],[data-bucket],[data-mg],[data-pg],[data-p],[data-v],[data-rm],[data-clear],thead button");
  if (!t) return;
  if (t.dataset.tab) setTab(t.dataset.tab);
  else if (t.dataset.tabGo) setTab(t.dataset.tabGo, true);
  else if (t.dataset.themeSet) setTheme(t.dataset.themeSet);
  else if (t.dataset.copy) copy(aviso(DEPS.find(d => d.id === t.dataset.copy)), "Aviso copiado: pégalo en el correo o WhatsApp");
  else if (t.closest("thead")){ const k = t.dataset.k; ui.sort = {k, dir:ui.sort.k === k ? -ui.sort.dir : 1}; renderTable(); }
  else if (t.dataset.dep && !t.closest("#sugg")) openDrawer(t.dataset.dep);
  else if (t.dataset.dep) pick(t.dataset.dep);
  else if (t.dataset.bucket){ ui.bucket = ui.bucket === t.dataset.bucket ? "" : t.dataset.bucket; applyBucket(); $("#mosaic").scrollIntoView({behavior:"smooth", block:"center"}); }
  else if (t.dataset.mg){ ui.mapGroup = t.dataset.mg; applyMapGroup(); }
  else if (t.dataset.pg){ ui.pGroup = t.dataset.pg; renderPend(); }
  else if (t.dataset.p){ ui.pFilter = t.dataset.p; renderPend(); }
  else if (t.dataset.v){ ui.status = t.dataset.v; renderTable(); }
  else if (t.dataset.rm){ if (t.dataset.rm === "status") ui.status = "all"; if (t.dataset.rm === "dep") ui.dep = ""; if (t.dataset.rm === "q"){ ui.q = ""; $("#q").value = ""; } renderTable(); }
  else if (t.hasAttribute("data-clear")){ Object.assign(ui, {status:"all", dep:"", q:""}); $("#q").value = ""; renderTable(); }
});

/* ---------- tema ---------- */
function setTheme(t, persist = true){
  if (t !== "light" && t !== "dark") return;
  document.documentElement.dataset.theme = t;
  $$("[data-theme-set]").forEach(b => b.setAttribute("aria-pressed", b.dataset.themeSet === t));
  if (persist) try { localStorage.setItem("archivo-theme", t); } catch(e){}
  document.dispatchEvent(new Event("archivo:themechange"));
}
setTheme(document.documentElement.dataset.theme, false);
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", e => {
  let saved;
  try { saved = localStorage.getItem("archivo-theme"); } catch(err){}
  if (saved !== "light" && saved !== "dark") setTheme(e.matches ? "dark" : "light", false);
});

/* ---------- fondo de constelación ---------- */
(() => {
  const cv = $("#bgfx"), cx = cv.getContext("2d");
  if (!cx) return;
  const reduced = matchMedia("(prefers-reduced-motion:reduce)");
  const TAU = Math.PI * 2, range = 140, interval = 1000 / 30;
  let Wd = 0, H = 0, P = [], palette, frame = 0, resized = 0, last = 0;

  function readPalette(){
    const style = getComputedStyle(document.documentElement);
    const value = name => style.getPropertyValue("--fx-" + name).trim();
    const colors = ["base", "gold", "sky", "orange", "red"].map(value);
    const glow = +value("glow");
    // Pequeños halos precalculados: no se crean gradientes ni sombras por fotograma.
    const halos = colors.map(color => {
      const sprite = document.createElement("canvas"); sprite.width = sprite.height = 48;
      const ctx = sprite.getContext("2d"), gradient = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
      gradient.addColorStop(0, `rgba(${color},${glow})`);
      gradient.addColorStop(.35, `rgba(${color},${glow * .4})`);
      gradient.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, 48, 48);
      return sprite;
    });
    palette = {colors, halos, line:+value("line"), point:+value("point"), accent:+value("accent")};
  }
  function draw(step = 0){
    cx.clearRect(0, 0, Wd, H);
    for (const p of P){
      p.x += p.vx * step; p.y += p.vy * step;
      if (p.x < 0 || p.x > Wd){ p.x = Math.max(0, Math.min(Wd, p.x)); p.vx *= -1; }
      if (p.y < 0 || p.y > H){ p.y = Math.max(0, Math.min(H, p.y)); p.vy *= -1; }
    }
    cx.lineWidth = .7;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++){
      const a = P[i], b = P[j], dx = a.x - b.x, dy = a.y - b.y, squared = dx * dx + dy * dy;
      if (squared >= range * range) continue;
      cx.strokeStyle = `rgba(${palette.colors[0]},${(1 - Math.sqrt(squared) / range) * palette.line})`;
      cx.beginPath(); cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y); cx.stroke();
    }
    for (const p of P){
      if (p.highlight) cx.drawImage(palette.halos[p.color], p.x - 15, p.y - 15, 30, 30);
      cx.fillStyle = `rgba(${palette.colors[p.color]},${p.color ? palette.accent : palette.point})`;
      cx.beginPath(); cx.arc(p.x, p.y, p.radius, 0, TAU); cx.fill();
    }
  }
  function stop(){ cancelAnimationFrame(frame); frame = 0; last = 0; }
  function loop(now){
    frame = 0;
    if (document.hidden || reduced.matches){ last = 0; return; }
    if (!last || now - last >= interval){
      draw(last ? Math.min((now - last) / (1000 / 60), 3) : 1); last = now;
    }
    frame = requestAnimationFrame(loop);
  }
  function start(){ if (!frame && !document.hidden && !reduced.matches) frame = requestAnimationFrame(loop); }
  function init(){
    stop(); Wd = innerWidth; H = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.round(Wd * dpr); cv.height = Math.round(H * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(40, Math.max(12, Wd / 32 | 0)), accents = Math.max(2, count * .12 | 0);
    P = Array.from({length:count}, (_, i) => {
      const color = i < accents ? i % 4 + 1 : 0, highlight = color || i % 13 === 0;
      return {x:Math.random() * Wd, y:Math.random() * H, vx:(Math.random() - .5) * .16,
        vy:(Math.random() - .5) * .16, color, highlight, radius:highlight ? 2 + Math.random() * .5 : 1.2 + Math.random() * .35};
    });
    readPalette(); draw(); start();
  }
  init();
  addEventListener("resize", () => {
    if (!resized) resized = requestAnimationFrame(() => { resized = 0; init(); });
  });
  document.addEventListener("archivo:themechange", () => { readPalette(); draw(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); else start(); });
  reduced.addEventListener("change", () => { stop(); draw(); start(); });
})();

/* ---------- carga ---------- */
function renderAll(){
  renderHero(); renderKPIs(); renderGroups(); renderCols(); renderTop(); renderMap(); renderMosaic(); renderPend(); renderDepSel(); renderTable();
  if (firstPaint){ ["#grpBox", "#cols", "#topPend", "#map"].forEach(s => io.observe($(s))); animateKPIs(); firstPaint = false; }
  else { grow(); flyDots(); }
}
function setSync(s, t){ $("#sync").className = "sync " + s; $("#syncText").textContent = t; }
function toast(m){ const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 3500); }
const syncDates = new Intl.DateTimeFormat("es-PE", {dateStyle:"short", timeStyle:"medium"});
const syncTime = time => new Intl.DateTimeFormat("es-PE", {hour:"2-digit", minute:"2-digit"}).format(time);
function reconcileData(){
  if (ui.dep && !DEPS.some(d => d.id === ui.dep)) ui.dep = "";
  if (!["all", "pend"].includes(ui.status) && !DATA.some(d => d.estado === ui.status)) ui.status = "all";
  if (!GROUPS().includes(ui.mapGroup)) ui.mapGroup = "Todas";
  if (!GROUPS().includes(ui.pGroup)) ui.pGroup = "Todas";
  if (openDep && !DEPS.some(d => d.id === openDep)){ closeDrawer(); openDep = null; }
}
function acceptData(snapshot){
  build(rowsToData(snapshot)); hasData = true;
  reconcileData(); renderAll();
  if (openDep && $("#drawer").classList.contains("on")) openDrawer(openDep, false);
  if (!$("#sugg").hidden) suggest(finder.value);
}
function presentSync(event){
  $("#refreshBtn").disabled = event.busy;
  $("#refreshBtn").setAttribute("aria-busy", String(event.busy));
  if (event.phase === "idle") return;
  const notice = $("#dataNotice");
  if (event.phase === "loading"){
    setSync("loading", "Consultando…");
    return;
  }
  if (event.phase === "error" || event.phase === "retrying"){
    const previous = event.snapshot ? "Mostrando datos de la última consulta exitosa." : "Todavía no hay datos cargados.";
    const retry = event.phase === "retrying" ? ` Reintento ${event.attempt} de ${UNH_CONFIG.RETRY_DELAYS_MS.length} en ${Math.ceil(event.delay / 1000)} s.` : "";
    notice.textContent = `No se pudo actualizar. ${previous} ${event.error.message}${retry}`;
    notice.hidden = false;
    $("#syncDetail").textContent = notice.textContent;
    setSync("error", event.snapshot ? "Error · datos anteriores" : "Sin datos cargados");
    return;
  }
  notice.hidden = true;
  const { snapshot, lastSuccess, lastChange, result } = event;
  const message = result === "initial" ? "Datos cargados correctamente" : result === "changed" ? "Datos actualizados correctamente" : "Sin cambios detectados en los datos publicados";
  $("#syncDetail").textContent = `${message}. ${snapshot.rows.length} registros del CSV publicado.${!snapshot.rows.length ? " La hoja publicada no contiene registros." : ""}`;
  for (const [id, time] of [["lastSuccess", lastSuccess], ["lastChange", lastChange]]) if (time){ $("#" + id).dateTime = time.toISOString(); $("#" + id).textContent = syncDates.format(time); }
  $("#warningCount").textContent = snapshot.warnings.length ? `· ${snapshot.warnings.length} aviso(s)` : "";
  $("#validationList").replaceChildren(...snapshot.warnings.map(message => { const li = document.createElement("li"); li.textContent = message; return li; }));
  setSync("", `${result === "unchanged" ? "Sin cambios" : "Consultado"} ${syncTime(lastSuccess)}`);
  $("#sync").title = $("#syncDetail").textContent;
  if (result === "changed" && event.reason === "manual") toast("Se actualizaron los datos del CSV publicado");
}
const csvSync = UNHSync.create({ config:UNH_CONFIG, parse:UNHData.parseSheet, onSnapshot:acceptData, onState:presentSync });
$("#refreshBtn").onclick = () => csvSync.refresh("manual");
renderDepSel(); renderTable(); renderPend();
const initialTab = location.hash.slice(1);
setTab(["ind", "pend", "sec"].includes(initialTab) ? initialTab : "ind");
csvSync.start();

/* Cierre intuitivo del contacto: X, clic fuera y Escape. */
const contactWidget = $("#contactWidget");
const contactClose = $("#contactClose");
contactClose.addEventListener("click", () => {
  contactWidget.open = false;
  contactWidget.querySelector("summary").focus();
});
document.addEventListener("pointerdown", event => {
  if (contactWidget.open && !contactWidget.contains(event.target)) contactWidget.open = false;
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && contactWidget.open) {
    contactWidget.open = false;
    contactWidget.querySelector("summary").focus();
  }
});

