// ---------- Análisis (DH y PMO): quién genera más tiempo extra ----------
// Lee la vista analisis_semanal (histórico + captura de la app, una fila por semana x operador x residente x frente)
// y alertas_horas. Todo se agrega en el navegador: ~5k filas. Clic en una barra = filtra por ese residente/frente.

let chartP = null;
const cargarChart = () => chartP ||= new Promise((ok, ko) => {
  if (window.Chart) return ok();
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
  s.integrity = 'sha384-bs/nf9FbdNouRbMiFcrcZfLXYPKiPaGVGplVbv7dLGECccEXDW+S3zjqSKR5ZEaD';
  s.crossOrigin = 'anonymous';
  s.onload = ok; s.onerror = () => { chartP = null; s.remove(); ko(new Error('No se pudo cargar la librería de gráficas.')); };
  document.head.append(s);
});

// Datos del análisis: UNA llamada a analisis_datos() (supabase/analisis_rapido.sql) que calcula todo una vez y lo manda
// compacto. Antes eran 4 vistas paginadas de 1000 en 1000 y cada página recalculaba todo. Se guarda 5 min en memoria:
// volver a la pestaña es instantáneo. Si la función aún no existe, cae a las vistas (lento pero funciona).
let memoAnalisis = null;
const TTL_ANALISIS = 5 * 60 * 1000;
const aObjs = (filas, campos) => filas.map(f => Object.fromEntries(campos.map((c, i) => [c, f[i]])));
async function datosAnalisis(fresco = false) {
  if (!fresco && memoAnalisis && Date.now() - memoAnalisis.t < TTL_ANALISIS) return memoAnalisis.p;
  const p = (async () => {
    const { data, error } = await supabaseClient.rpc('analisis_datos');
    if (!error && data) return {
      filas: aObjs(data.semanal, ['semana', 'no_empleado', 'nombre', 'residente', 'fraccionamiento', 'proveedor', 'dias', 'hrs_dia', 'hrs_extra']),
      porDia: aObjs(data.dia, ['semana', 'residente', 'fraccionamiento', 'dia', 'jornadas', 'con_extra', 'hrs_extra']),
      porSalida: aObjs(data.salida, ['semana', 'residente', 'fraccionamiento', 'salida', 'jornadas', 'hrs_extra']),
      alertas: aObjs(data.alertas, ['semana', 'no_empleado', 'nombre', 'residente', 'tipo', 'detalle']),
    };
    const [filas, alertas, porDia, porSalida] = await Promise.all([
      leerTodo(() => supabaseClient.from('analisis_semanal').select('*').order('semana').order('no_empleado').order('residente').order('fraccionamiento')),
      leerTodo(() => supabaseClient.from('alertas_horas').select('*').order('semana', { ascending: false }).order('no_empleado').order('tipo')),
      leerTodo(() => supabaseClient.from('analisis_dia').select('*').order('semana').order('residente').order('fraccionamiento').order('dia')).catch(() => null),
      leerTodo(() => supabaseClient.from('analisis_salida').select('*').order('semana').order('residente').order('fraccionamiento').order('salida')).catch(() => null),
    ]);
    return { filas, alertas, porDia, porSalida };
  })();
  memoAnalisis = { t: Date.now(), p };
  p.catch(() => { if (memoAnalisis?.p === p) memoAnalisis = null; });
  return p;
}

// mismo residente/frente escrito distinto (acentos, mayúsculas, espacios) cuenta como uno solo
const claveNom = s => quitaAcentos(String(s || '')).replace(/\s+/g, ' ');
const n1 = v => r2(v).toLocaleString('es-MX', { maximumFractionDigits: 1 });
const n0 = v => Math.round(v).toLocaleString('es-MX');

async function vistaAnalisis(el, fresco = false) {
  el.innerHTML = '<p class="cargando">Cargando análisis…</p>';
  let filas, alertas, porDia, porSalida;
  try {
    [{ filas, alertas, porDia, porSalida }] = await Promise.all([datosAnalisis(fresco), cargarChart()]);
  } catch (e) {
    el.innerHTML = `<p class="msg err">No se pudo cargar el análisis: ${esc(e.message)}. ¿Ya se corrió supabase/historico_analisis.sql?</p>`;
    return;
  }
  if (!filas.length) {
    el.innerHTML = '<div class="card"><h2>Análisis de horas extra</h2><p class="sub">Todavía no hay datos. Un PMO puede cargar el histórico en la pestaña Histórico.</p></div>';
    return;
  }
  // nombre visible = la primera forma encontrada de cada residente/frente
  const nomRes = new Map(), nomFr = new Map();
  for (const f of filas) {
    f.kRes = claveNom(f.residente); f.kFr = claveNom(f.fraccionamiento);
    if (!nomRes.has(f.kRes)) nomRes.set(f.kRes, f.residente);
    if (!nomFr.has(f.kFr)) nomFr.set(f.kFr, f.fraccionamiento);
    f.hrs_extra = Number(f.hrs_extra || 0); f.hrs_dia = Number(f.hrs_dia || 0);
  }
  for (const f of [...(porDia || []), ...(porSalida || [])]) {
    f.kRes = claveNom(f.residente); f.kFr = claveNom(f.fraccionamiento); f.hrs_extra = Number(f.hrs_extra || 0);
  }
  const semanas = [...new Set(filas.map(f => f.semana))].sort();
  const opt = (arr, txt = x => x) => arr.map(x => `<option value="${esc(x)}">${esc(txt(x))}</option>`).join('');
  const porNombre = m => [...m.keys()].sort((a, b) => String(m.get(a)).localeCompare(String(m.get(b)), 'es'));

  el.innerHTML = `
    <div class="card">
      <h2>Análisis de horas extra</h2>
      <p class="hint">Histórico de los libros + lo capturado en la app. Haz clic en una barra para filtrar por ese residente o frente.</p>
      <div class="filtros">
        <label>Desde semana <select id="a-ini">${opt(semanas)}</select></label>
        <label>Hasta semana <select id="a-fin">${opt(semanas)}</select></label>
        <label>Residente <select id="a-res"><option value="">Todos</option>${opt(porNombre(nomRes), k => nomRes.get(k))}</select></label>
        <label>Frente <select id="a-fr"><option value="">Todos</option>${opt(porNombre(nomFr), k => nomFr.get(k))}</select></label>
        <button id="a-limpiar">Limpiar filtros</button>
        <button id="a-actualizar" title="Vuelve a calcular con lo último capturado">Actualizar datos</button>
      </div>
    </div>
    <div class="kpis" id="a-kpis"></div>
    <div class="card"><h2>Horas extra por semana</h2><div class="graf"><canvas id="a-tend"></canvas></div></div>
    <div class="dos">
      <div class="card"><h2>Por residente</h2><div class="graf alta"><canvas id="a-res-g"></canvas></div></div>
      <div class="card"><h2>Por frente</h2><div class="graf alta"><canvas id="a-fr-g"></canvas></div></div>
    </div>
    <div class="card"><h2>Operadores con más horas extra</h2><div class="graf alta"><canvas id="a-op-g"></canvas></div></div>
    <div class="card"><h2>Operadores crónicos</h2>
      <p class="hint">Tienen horas extra en el <b>80% o más</b> de sus semanas y promedian <b>8 h o más</b> por semana: no es extra ocasional, es jornada larga fija.
        <b>Arriba de 9 h/sem</b> = horas que, según la Ley Federal del Trabajo, se pagan triple.</p>
      <div class="tabla-wrap"><table class="grid" id="a-cron"></table></div></div>
    <div class="dos">
      <div class="card"><h2>Extra por día de la semana</h2><div class="graf"><canvas id="a-dia-g"></canvas></div>
        <p class="hint" id="a-dia-h"></p></div>
      <div class="card"><h2>¿A qué hora salen? (L-V, días con extra)</h2><div class="graf"><canvas id="a-sal-g"></canvas></div>
        <p class="hint">El extra entre semana viene de salir tarde, no de entrar temprano.</p></div>
    </div>
    <div class="card"><h2>Por proveedor</h2><div class="tabla-wrap"><table class="grid" id="a-prov"></table></div></div>
    <div class="card"><h2>Ranking de residentes</h2>
      <p class="hint"><b>h extra por operador-semana</b> compara residentes con equipos de distinto tamaño: cuántas horas extra genera, en promedio, cada operador en una semana.</p>
      <div class="tabla-wrap"><table class="grid" id="a-tabla"></table></div></div>
    <div class="card"><h2>Alertas para revisar</h2>
      <p class="hint">Señales, no acusaciones: semanas con el mismo horario todos los días y horas extra (posible «copiar y pegar»), más de 15 h extra en una semana y horarios cambiados después del cierre.</p>
      <div class="tabla-wrap"><table class="grid" id="a-alertas"></table></div></div>`;
  const $ = id => document.getElementById(id);
  $('a-ini').value = semanas[0]; $('a-fin').value = semanas.at(-1);

  const charts = {};
  const pinta = (id, cfg) => { try { charts[id]?.destroy(); } catch {} charts[id] = new Chart($(id), cfg); };
  Chart.defaults.animation = false;   // redibujar sin animaciones: cada filtro responde al instante
  Chart.defaults.color = '#8a8f98'; Chart.defaults.borderColor = 'rgba(255,255,255,.08)';
  Chart.defaults.font.family = "'Inter', system-ui, sans-serif";
  const LIMA = '#e4f222', TENUE = 'rgba(228,242,34,.28)';

  function barH(id, pares, sel, onClick) {
    pinta(id, {
      type: 'bar',
      data: { labels: pares.map(p => p.nombre), datasets: [{ data: pares.map(p => r2(p.extra)),
        backgroundColor: pares.map(p => (!sel || p.clave === sel ? LIMA : TENUE)), borderRadius: 3, maxBarThickness: 20 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${n1(c.parsed.x)} h extra` } } },
        scales: { x: { title: { display: true, text: 'horas extra' } }, y: { ticks: { autoSkip: false } } },
        onClick: onClick && ((e, els) => els.length && onClick(pares[els[0].index].clave)) },
    });
  }
  function agrupa(rs, kFn, nomFn) {
    const m = new Map();
    for (const f of rs) {
      const k = kFn(f), e = m.get(k) || { clave: k, nombre: nomFn(f), extra: 0, dia: 0, ops: new Set(), opsem: new Set() };
      e.extra += f.hrs_extra; e.dia += f.hrs_dia; e.ops.add(f.no_empleado); e.opsem.add(f.no_empleado + '|' + f.semana);
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.extra - a.extra);
  }

  function aplicar() {
    const ini = $('a-ini').value, fin = $('a-fin').value, res = $('a-res').value, fr = $('a-fr').value;
    const enRango = f => f.semana >= ini && f.semana <= fin;
    const base = filas.filter(enRango);
    // cada gráfica sin su propio filtro: la de residentes no se reduce a uno solo al elegirlo (se resalta)
    const sinRes = base.filter(f => !fr || f.kFr === fr), sinFr = base.filter(f => !res || f.kRes === res);
    const rs = sinRes.filter(f => !res || f.kRes === res);

    const extra = rs.reduce((a, f) => a + f.hrs_extra, 0), dia = rs.reduce((a, f) => a + f.hrs_dia, 0);
    const ops = new Set(rs.filter(f => f.hrs_extra > 0).map(f => f.no_empleado)).size;
    const nSem = new Set(rs.map(f => f.semana)).size || 1;
    // por operador y semana (sumando residentes/frentes): base de crónicos y del exceso sobre 9 h
    const opSem = new Map();
    for (const f of rs) { const k = f.no_empleado + '|' + f.semana; opSem.set(k, (opSem.get(k) || 0) + f.hrs_extra); }
    const exceso9 = [...opSem.values()].reduce((a, h) => a + Math.max(0, h - 9), 0);
    const semanas9 = [...opSem.values()].filter(h => h > 9).length;
    $('a-kpis').innerHTML = [
      ['Horas extra', n0(extra)], ['% de lo trabajado', (dia ? extra / dia * 100 : 0).toFixed(1) + '%'],
      ['Promedio por semana', n0(extra / nSem)], ['Operadores con extra', n0(ops)],
      ['Arriba de 9 h/sem (triple)', `${n0(exceso9)} h`, `${(extra ? exceso9 / extra * 100 : 0).toFixed(0)}% del extra · ${n0(semanas9)} semanas-operador`],
    ].map(([t, v, s]) => `<div class="kpi"><span>${t}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('');

    const porSem = new Map(); rs.forEach(f => porSem.set(f.semana, (porSem.get(f.semana) || 0) + f.hrs_extra));
    const sems = semanas.filter(s => s >= ini && s <= fin);
    pinta('a-tend', { type: 'line', data: { labels: sems, datasets: [{ label: 'Horas extra', data: sems.map(s => r2(porSem.get(s) || 0)),
      borderColor: LIMA, backgroundColor: 'rgba(228,242,34,.10)', fill: true, tension: .25, pointRadius: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, title: { display: true, text: 'horas extra' } } } } });

    const gRes = agrupa(sinRes, f => f.kRes, f => nomRes.get(f.kRes));
    const gFr = agrupa(sinFr, f => f.kFr, f => nomFr.get(f.kFr));
    barH('a-res-g', gRes.slice(0, 15), res, k => { $('a-res').value = $('a-res').value === k ? '' : k; aplicar(); });
    barH('a-fr-g', gFr.slice(0, 15), fr, k => { $('a-fr').value = $('a-fr').value === k ? '' : k; aplicar(); });
    barH('a-op-g', agrupa(rs, f => f.no_empleado, f => `${f.nombre} (${f.no_empleado})`).slice(0, 15), '');

    const gR = agrupa(rs, f => f.kRes, f => nomRes.get(f.kRes));
    $('a-tabla').innerHTML = `<thead><tr><th>Residente</th><th>Horas extra</th><th>% del total</th><th>% de lo trabajado</th>
      <th>Operadores</th><th>h extra por operador-semana</th></tr></thead><tbody>${gR.map(e => `<tr>
        <td>${esc(e.nombre)}</td><td class="num">${n1(e.extra)}</td><td class="num">${(extra ? e.extra / extra * 100 : 0).toFixed(1)}%</td>
        <td class="num">${(e.dia ? e.extra / e.dia * 100 : 0).toFixed(1)}%</td><td class="num">${e.ops.size}</td>
        <td class="num">${n1(e.extra / (e.opsem.size || 1))}</td></tr>`).join('')}</tbody>`;

    // ---- crónicos ----
    const porOp = new Map();
    for (const f of rs) {
      const e = porOp.get(f.no_empleado) || { nombre: f.nombre, no: f.no_empleado, extra: 0, sem: new Map(), res: new Map(), fr: new Map(), prov: new Map() };
      e.extra += f.hrs_extra; e.sem.set(f.semana, (e.sem.get(f.semana) || 0) + f.hrs_extra);
      const suma = (m, k) => m.set(k, (m.get(k) || 0) + f.hrs_extra + 1e-6);
      suma(e.res, nomRes.get(f.kRes)); suma(e.fr, nomFr.get(f.kFr)); if (f.proveedor) suma(e.prov, f.proveedor);
      porOp.set(f.no_empleado, e);
    }
    const principal = m => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const cron = [...porOp.values()].map(e => {
      const hs = [...e.sem.values()];
      return { ...e, semanas: hs.length, conExtra: hs.filter(h => h > 0).length, prom: e.extra / (hs.length || 1),
               triple: hs.reduce((a, h) => a + Math.max(0, h - 9), 0) };
    }).filter(e => e.semanas >= 4 && e.conExtra / e.semanas >= 0.8 && e.prom >= 8).sort((a, b) => b.extra - a.extra);
    const extraCron = cron.reduce((a, e) => a + e.extra, 0);
    $('a-cron').innerHTML = cron.length ? `<caption>${cron.length} operadores = <b>${(extra ? extraCron / extra * 100 : 0).toFixed(0)}%</b> de todo el extra del filtro</caption>
      <thead><tr><th>Operador</th><th>Residente</th><th>Frente</th><th>Proveedor</th><th>Horas extra</th><th>h/semana</th>
      <th>Semanas con extra</th><th>Arriba de 9 h/sem</th></tr></thead><tbody>${cron.map(e => `<tr>
        <td>${esc(e.nombre)} (${e.no})</td><td>${esc(principal(e.res))}</td><td>${esc(principal(e.fr))}</td><td>${esc(principal(e.prov))}</td>
        <td class="num">${n1(e.extra)}</td><td class="num">${n1(e.prom)}</td><td class="num">${e.conExtra} de ${e.semanas}</td>
        <td class="num">${n1(e.triple)}</td></tr>`).join('')}</tbody>`
      : '<tbody><tr><td class="sub">Nadie cumple el criterio en este filtro.</td></tr></tbody>';

    // ---- día de la semana y hora de salida (vistas de detalle) ----
    const enFiltro = f => f.semana >= ini && f.semana <= fin && (!res || f.kRes === res) && (!fr || f.kFr === fr);
    if (porDia) {
      const DIAS_N = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
      const d = DIAS_N.map(() => ({ extra: 0, jor: 0, con: 0 }));
      porDia.filter(enFiltro).forEach(f => { const x = d[f.dia - 1]; x.extra += f.hrs_extra; x.jor += f.jornadas; x.con += f.con_extra; });
      const totD = d.reduce((a, x) => a + x.extra, 0) || 1;
      pinta('a-dia-g', { type: 'bar', data: { labels: DIAS_N, datasets: [{ data: d.map(x => r2(x.extra)),
        backgroundColor: d.map((x, i) => (i >= 5 ? '#8b5cf6' : LIMA)), borderRadius: 3, maxBarThickness: 36 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: {
          label: c => { const x = d[c.dataIndex]; return [`${n1(x.extra)} h extra (${(x.extra / totD * 100).toFixed(1)}%)`,
            `${x.jor ? r2(x.extra / x.jor) : 0} h por jornada · ${x.jor ? (x.con / x.jor * 100).toFixed(0) : 0}% con extra`]; } } } },
          scales: { y: { beginAtZero: true, title: { display: true, text: 'horas extra' } } } } });
      const top = d.map((x, i) => [DIAS_N[i], x]).slice(0, 5).sort((a, b) => b[1].extra / (b[1].jor || 1) - a[1].extra / (a[1].jor || 1))[0];
      $('a-dia-h').textContent = `Fin de semana: ${((d[5].extra + d[6].extra) / totD * 100).toFixed(0)}% del extra. Entre semana, el día con más extra por jornada es el ${top[0]}.`;
    } else $('a-dia-h').textContent = 'Falta correr supabase/analisis_detalle.sql para ver esta gráfica.';
    if (porSalida) {
      const ORD = ['hasta 17:30', '17:31–18:30', '18:31–19:30', '19:31–20:30', 'después de 20:30'];
      const s = new Map(ORD.map(k => [k, { extra: 0, jor: 0 }]));
      porSalida.filter(enFiltro).forEach(f => { const x = s.get(f.salida); if (x) { x.extra += f.hrs_extra; x.jor += f.jornadas; } });
      pinta('a-sal-g', { type: 'bar', data: { labels: ORD, datasets: [{ data: ORD.map(k => r2(s.get(k).extra)), backgroundColor: LIMA, borderRadius: 3, maxBarThickness: 36 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: {
          label: c => `${n1(s.get(ORD[c.dataIndex]).extra)} h extra en ${n0(s.get(ORD[c.dataIndex]).jor)} jornadas` } } },
          scales: { y: { beginAtZero: true, title: { display: true, text: 'horas extra' } } } } });
    }

    // ---- proveedor ----
    const gP = agrupa(rs, f => f.proveedor || '(sin proveedor)', f => f.proveedor || '(sin proveedor)');
    $('a-prov').innerHTML = `<thead><tr><th>Proveedor</th><th>Horas extra</th><th>% del extra</th><th>Operadores</th><th>% de lo trabajado</th></tr></thead>
      <tbody>${gP.map(e => `<tr><td>${esc(e.nombre)}</td><td class="num">${n1(e.extra)}</td><td class="num">${(extra ? e.extra / extra * 100 : 0).toFixed(1)}%</td>
        <td class="num">${e.ops.size}</td><td class="num">${(e.dia ? e.extra / e.dia * 100 : 0).toFixed(1)}%</td></tr>`).join('')}</tbody>`;

    const al = alertas.filter(a => a.semana >= ini && a.semana <= fin && (!res || claveNom(a.residente) === res || !a.residente));
    $('a-alertas').innerHTML = al.length ? `<thead><tr><th>Semana</th><th>Operador</th><th>Residente</th><th>Alerta</th><th>Detalle</th></tr></thead>
      <tbody>${al.slice(0, 300).map(a => `<tr><td class="num">${esc(a.semana)}</td><td>${esc(a.nombre)} (${a.no_empleado})</td>
        <td>${esc(a.residente || '')}</td><td>${esc(a.tipo)}</td><td>${esc(a.detalle)}</td></tr>`).join('')}</tbody>`
      : '<tbody><tr><td class="sub">Sin alertas en este rango.</td></tr></tbody>';
  }
  ['a-ini', 'a-fin', 'a-res', 'a-fr'].forEach(id => ($(id).onchange = aplicar));
  $('a-actualizar').onclick = () => vistaAnalisis(el, true);
  $('a-limpiar').onclick = () => { $('a-ini').value = semanas[0]; $('a-fin').value = semanas.at(-1); $('a-res').value = ''; $('a-fr').value = ''; aplicar(); };
  aplicar();
}
