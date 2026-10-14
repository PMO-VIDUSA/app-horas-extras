// ---------- Histórico (PMO): carga de libros «T.E OPERADORES DE MAQUINARIA» ----------
// Lee la hoja «T.E OP» de cada libro. Cada libro trae TODO el historial anterior, así que se puede subir uno o
// varios: por operador y día queda una sola fila (gana el libro de semana más reciente).
// Las fechas en Excel vienen con día y mes invertidos cuando el día es 12 o menos (10/01 en vez de 01/10):
// se corrigen con la columna «Semana», que sí viene bien. Los valores de horas se guardan como se pagaron.

const HIST_COLS = {
  no: ['no empleado', 'no. empleado'], nombre: ['nombre'], fracc: ['fraccionamientos', 'fraccionamiento'],
  residente: ['residente'], semana: ['semana'], dia: ['dia', 'fecha'], asistencia: ['asistencia diaria', 'asistencia'],
  proveedor: ['proveedor'], ini_man: ['inicio manana'], fin_man: ['fin manana'], ini_tar: ['inicio tarde'],
  fin_tar: ['fin tarde'], hrs_dia: ['horas trabajadas al dia'], hrs_extra: ['total de horas extras por dia'],
};
const normHdr = h => quitaAcentos(h).replace(/[-_.\s]+/g, ' ').trim();
const isoValido = (y, m, d) => {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
    ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
};
// celda de fecha -> {y,m,d}: número de serie de Excel o texto dd/mm/aaaa
function partesFecha(v) {
  if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return p ? { y: p.y, m: p.m, d: p.d } : null; }
  const t = String(v ?? '').trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (t) return { y: +t[3] < 100 ? 2000 + +t[3] : +t[3], m: +t[2], d: +t[1] };
  const i = String(v ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return i ? { y: +i[1], m: +i[2], d: +i[3] } : null;
}
// la fecha correcta es la que cae en la semana indicada (prueba día/mes invertidos y el año de la semana)
function fechaCorregida(v, semana) {
  const p = partesFecha(v); if (!p || !semana) return null;
  const ySem = 2000 + Math.floor(semana / 100);
  const candidatos = [[p.y, p.m, p.d], [p.y, p.d, p.m], [ySem, p.m, p.d], [ySem, p.d, p.m], [ySem - 1, p.m, p.d], [ySem - 1, p.d, p.m]];
  for (const [y, m, d] of candidatos) {
    const iso = isoValido(y, m, d);
    if (iso && semanaVidusa(iso) === String(semana)) return { iso, corregida: iso !== isoValido(p.y, p.m, p.d) };
  }
  return null;
}
function horaCelda(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    const min = Math.round((v % 1) * 1440); if (v >= 1 && v % 1 === 0) return null;
    return `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  }
  const t = String(v).trim().match(/^(\d{1,2}):(\d{2})/);
  return t ? `${t[1].padStart(2, '0')}:${t[2]}` : null;
}
const numCelda = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? r2(n) : null; };
const textoCelda = v => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };

function leerLibroHistorico(nombreArchivo, buf) {
  const wb = XLSX.read(buf, { type: 'array' });
  const hojaN = wb.SheetNames.find(n => normHdr(n) === 't e op');
  if (!hojaN) return { error: 'no tiene la hoja «T.E OP»' };
  const tabla = XLSX.utils.sheet_to_json(wb.Sheets[hojaN], { header: 1, defval: null, raw: true });
  const hdr = (tabla[0] || []).map(normHdr);
  const ix = {};
  for (const [k, nombres] of Object.entries(HIST_COLS)) ix[k] = hdr.findIndex(h => nombres.includes(h));
  const faltan = ['no', 'semana', 'dia', 'asistencia', 'hrs_extra'].filter(k => ix[k] < 0);
  if (faltan.length) return { error: `faltan columnas: ${faltan.join(', ')}` };

  const filas = []; let corregidas = 0, sinFecha = 0, vacias = 0, total = 0;
  for (const f of tabla.slice(1)) {
    const no = parseInt(f[ix.no], 10); if (!no) continue;
    total++;
    const asistencia = textoCelda(f[ix.asistencia]);
    const extra = numCelda(f[ix.hrs_extra]), dia = ix.hrs_dia >= 0 ? numCelda(f[ix.hrs_dia]) : null;
    if (!asistencia && !extra && !dia) { vacias++; continue; }   // filas de plantilla sin captura
    const semana = parseInt(f[ix.semana], 10);
    const fc = fechaCorregida(f[ix.dia], semana);
    if (!fc) { sinFecha++; continue; }
    if (fc.corregida) corregidas++;
    const c = k => (ix[k] >= 0 ? f[ix[k]] : null);
    filas.push({
      no_empleado: no, fecha: fc.iso, semana: String(semana), nombre: textoCelda(c('nombre')),
      fraccionamiento: textoCelda(c('fracc')), residente: textoCelda(c('residente')), asistencia,
      proveedor: textoCelda(c('proveedor')), ini_man: horaCelda(c('ini_man')), fin_man: horaCelda(c('fin_man')),
      ini_tar: horaCelda(c('ini_tar')), fin_tar: horaCelda(c('fin_tar')), hrs_dia: dia, hrs_extra: extra ?? 0,
      libro: nombreArchivo,
    });
  }
  // libro con columnas movidas (p. ej. la 2616): casi ninguna fecha cuadra con su semana
  if (filas.length + sinFecha > 0 && sinFecha > filas.length) return { error: `las fechas no cuadran con la columna Semana en ${sinFecha} filas (¿columnas movidas?)` };
  return { filas, corregidas, sinFecha, vacias, total };
}

async function vistaHistorico(el) {
  el.innerHTML = `
    <div class="card">
      <h2>Cargar histórico de horas extra</h2>
      <p class="hint">Selecciona uno o varios libros <b>T.E OPERADORES DE MAQUINARIA</b> (hoja «T.E OP»). Cada libro trae todo el historial
        anterior: con el más reciente basta, pero puedes subir varios — por operador y día queda una sola fila (gana el libro más reciente).
        Las fechas con día y mes invertidos se corrigen con la columna Semana. Las horas se guardan tal como se pagaron.</p>
      <input type="file" id="h-files" accept=".xlsx,.xlsm,.xls" multiple>
      <label class="chk"><input type="checkbox" id="h-limpiar"> Borrar el histórico actual antes de cargar</label>
      <button class="primary" id="h-subir">Importar</button>
      <p id="h-msg" class="msg"></p>
      <pre id="h-log" class="log" hidden></pre>
    </div>
    <div class="card"><h2>Lo que hay cargado</h2><div id="h-resumen" class="cargando">Cargando…</div></div>`;
  const $ = id => document.getElementById(id);
  const log = t => { $('h-log').hidden = false; $('h-log').textContent += t + '\n'; };

  async function resumen() {
    const { count, error } = await supabaseClient.from('historico_horas').select('*', { count: 'exact', head: true });
    if (error) { $('h-resumen').innerHTML = `<p class="msg err">${esc(error.message)}</p>`; return; }
    const [{ data: a }, { data: z }] = await Promise.all([
      supabaseClient.from('historico_horas').select('fecha, semana').order('fecha').limit(1),
      supabaseClient.from('historico_horas').select('fecha, semana').order('fecha', { ascending: false }).limit(1)]);
    $('h-resumen').className = '';
    $('h-resumen').innerHTML = count
      ? `<p><b>${count.toLocaleString('es-MX')}</b> registros, del ${fmtLarga(a[0].fecha)} (semana ${esc(a[0].semana)}) al ${fmtLarga(z[0].fecha)} (semana ${esc(z[0].semana)}).</p>`
      : '<p class="sub">Todavía no hay histórico cargado.</p>';
  }
  resumen();

  $('h-subir').onclick = () => conBoton($('h-subir'), 'Importando…', async () => {
    $('h-log').textContent = ''; $('h-msg').textContent = '';
    try {
      const archivos = [...$('h-files').files].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
      if (!archivos.length) throw new Error('Elige uno o varios libros.');
      const porClave = new Map(); let corregidas = 0;
      for (const f of archivos) {
        const r = leerLibroHistorico(f.name, await f.arrayBuffer());
        if (r.error) { log(`✗ ${f.name}: ${r.error} — se omite.`); continue; }
        r.filas.forEach(x => porClave.set(`${x.no_empleado}|${x.fecha}`, x));   // el libro más reciente pisa
        corregidas += r.corregidas;
        log(`✓ ${f.name}: ${r.filas.length.toLocaleString('es-MX')} días con captura, ${r.corregidas} fechas corregidas` +
          (r.sinFecha ? `, ${r.sinFecha} sin fecha válida (omitidas)` : ''));
      }
      const filas = [...porClave.values()];
      if (!filas.length) throw new Error('Ningún libro trajo filas válidas.');
      if ($('h-limpiar').checked) {
        if (!confirm('¿Borrar TODO el histórico cargado antes de importar?')) return;
        const { error } = await supabaseClient.from('historico_horas').delete().gte('no_empleado', 0);
        if (error) throw error;
        log('Histórico anterior borrado.');
      }
      const LOTE = 500, PAR = 4;
      for (let i = 0; i < filas.length; i += LOTE * PAR) {
        await Promise.all(Array.from({ length: PAR }, (_, j) => filas.slice(i + j * LOTE, i + (j + 1) * LOTE))
          .filter(l => l.length).map(async l => {
            const { error } = await supabaseClient.from('historico_horas').upsert(l, { onConflict: 'no_empleado,fecha' });
            if (error) throw error;
          }));
        $('h-msg').className = 'msg'; $('h-msg').textContent = `Subiendo… ${Math.min(i + LOTE * PAR, filas.length).toLocaleString('es-MX')} de ${filas.length.toLocaleString('es-MX')}`;
      }
      const fechas = filas.map(x => x.fecha).sort();
      okMsg('h-msg', `Listo: ${filas.length.toLocaleString('es-MX')} registros únicos del ${fmtLarga(fechas[0])} al ${fmtLarga(fechas.at(-1))} (${corregidas.toLocaleString('es-MX')} fechas corregidas).`);
      resumen();
    } catch (e) { errMsg('h-msg', e); }
  });
}
