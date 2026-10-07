// ---------- Descarga del Excel por semana ----------
// Replica la logica de CONCENTRADO_OPERADORES.py (+ version DIA FESTIVO).
const LIMITE_HRS = 8.5;

async function vistaDescarga(el) {
  el.innerHTML = '<p class="cargando">Cargando…</p>';
  let mapa;
  try { mapa = await cargarSemanas(); } catch (e) { el.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
  const sel = semanaDeHoy(mapa);
  el.innerHTML = `
    <div class="card">
      <h2>Descargar semana</h2>
      <label>Semana <select id="d-sem">${opcionesSemana(mapa, sel)}</select></label>
      <p class="hint" id="d-hint"></p>
      <button class="primary" id="d-btn">Descargar Excel</button>
      <p id="d-msg" class="msg"></p>
    </div>`;
  const $ = id => document.getElementById(id);
  const hint = () => {
    const f = mapa.get($('d-sem').value);
    $('d-hint').textContent = `Incluye del ${fmtLarga(f[0])} al ${fmtLarga(f[f.length - 1])} (${f.length} días). Si la semana contiene un festivo marcado por el admin, se agrega la hoja HORAS DOBLES FESTIVO.`;
  };
  $('d-sem').onchange = hint; hint();
  $('d-btn').onclick = () => conBoton($('d-btn'), 'Generando…', async () => {
    try {
      const sem = $('d-sem').value;
      const info = await generarExcelSemana(sem, mapa.get(sem));
      $('d-msg').className = 'msg ok';
      $('d-msg').textContent = `Listo: ${info.empleados} operadores, ${info.extras.toFixed(2)} horas extras${info.festivos.length ? ' (festivo: ' + info.festivos.map(fmtLarga).join(', ') + ')' : ''}.`;
    } catch (e) { $('d-msg').className = 'msg err'; $('d-msg').textContent = 'Error: ' + e.message; }
  });
}

async function generarExcelSemana(semana, fechas) {
  const [regs, fests] = await Promise.all([
    leerTodo(() => supabaseClient.from('registros').select('*, operadores(nombre)').in('fecha', fechas).order('no_empleado')),
    leerTodo(() => supabaseClient.from('festivos').select('fecha').in('fecha', fechas)),
  ]);
  if (!regs.some(r => r.asistencia)) throw new Error('Esa semana todavía no tiene captura.');
  const festivos = fests.map(f => f.fecha).sort();
  const esFest = new Set(festivos);

  const norm = regs.filter(r => !esFest.has(r.fecha));
  const diasNorm = fechas.filter(f => !esFest.has(f));
  const activo = r => r.asistencia || r.fraccionamientos;
  const unir = set => [...set].join(', ');

  // ---- CONCENTRADO (sin festivo): una fila por empleado ----
  const porEmp = new Map();
  for (const r of norm) {
    if (!porEmp.has(r.no_empleado)) porEmp.set(r.no_empleado, []);
    porEmp.get(r.no_empleado).push(r);
  }
  const concentrado = [];
  for (const [no, filas] of porEmp) {
    if (!filas.some(activo)) continue;
    const fracs = new Set(filas.map(r => (r.fraccionamientos || '').trim()).filter(Boolean));
    const si = new Set(filas.filter(r => r.asistencia === 'Si').map(r => r.fecha));
    const faltas = diasNorm.filter(d => !si.has(d)).map(fmtCorta).join(',');
    concentrado.push({
      no, nombre: filas[0].operadores?.nombre || '', fracc: unir(fracs),
      extras: filas.reduce((a, r) => a + Number(r.hrs_extra || 0), 0),
      dias: si.size, faltas: faltas || 0,
    });
  }

  // ---- HORAS DOBLES FESTIVO ----
  const festRows = [];
  for (const fd of festivos) {
    for (const r of regs.filter(x => x.fecha === fd && activo(x))) {
      const ex = Number(r.hrs_extra || 0);
      festRows.push({
        fecha: fmtLarga(fd), no: r.no_empleado, nombre: r.operadores?.nombre || '', fracc: r.fraccionamientos || '',
        trab: Number(r.hrs_dia || 0), total: ex, dobles: Math.min(ex, LIMITE_HRS), extraDobles: Math.max(0, ex - LIMITE_HRS),
      });
    }
  }

  // ---- VACACIONES (sin festivo) ----
  const vac = [];
  for (const [no, filas] of porEmp) {
    const v = filas.filter(r => r.asistencia === 'Vacaciones');
    if (!v.length) continue;
    const dias = [...new Set(v.map(r => r.fecha))].sort();
    vac.push({
      no, nombre: filas[0].operadores?.nombre || '',
      fracc: unir(new Set(filas.map(r => (r.fraccionamientos || '').trim()).filter(Boolean))),
      total: v.length, fechas: dias.map(fmtCorta).join(', '),
    });
  }

  await escribirLibro(semana, concentrado, festRows, vac, festivos.length > 0);
  return { empleados: concentrado.length, extras: concentrado.reduce((a, c) => a + c.extras, 0), festivos };
}

// ---------- Escritura y formato ----------
const COL = {
  header: '1F4E78', sub: '2E75B6', odd: 'D9E1F2', even: 'FFFFFF', alert: 'FFC7CE', ok: 'C6EFCE',
  festHdr: '7B2D00', dobles: 'FFD966', extraDbl: 'F4B942', vacHdr: '375623', vacOdd: 'E2EFDA', vacCell: 'FFEB9C',
};
const fill = c => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + c } });
const borde = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
const aC = { horizontal: 'center', vertical: 'middle', wrapText: true };
const aL = { horizontal: 'left', vertical: 'middle' };

function hoja(wb, nombre, encabezados, anchos, colorHdr) {
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(encabezados);
  encabezados.forEach((_, i) => {
    const c = ws.getRow(1).getCell(i + 1);
    c.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(colorHdr); c.alignment = aC; c.border = borde;
    ws.getColumn(i + 1).width = anchos[i];
  });
  return ws;
}
function estiloCelda(c, { al = aL, bg, fmt, bold, color } = {}) {
  c.border = borde; c.alignment = al;
  c.font = { name: 'Calibri', size: 11, bold: !!bold, color: { argb: 'FF' + (color || '000000') } };
  if (bg) c.fill = fill(bg);
  if (fmt) c.numFmt = fmt;
}
function filaTotales(ws, n, ncols, items, color) {
  // n = ultima fila de datos; los totales van 2 filas abajo (como el script original)
  const rowN = n + 2;
  for (const [col, val, fmt] of items) {
    const c = ws.getCell(rowN, col);
    c.value = val; c.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(color); c.alignment = aC; c.border = borde; if (fmt) c.numFmt = fmt;
  }
}

async function escribirLibro(semana, concentrado, festRows, vac, hayFestivo) {
  const wb = new ExcelJS.Workbook();

  // CONCENTRADO
  const ws = hoja(wb, 'CONCENTRADO',
    ['No. empleado', 'Nombre', 'Fraccionamientos', 'Suma de Total de horas extras por dia', 'Total de dias presentados a trabajar', 'Dias que faltaron'],
    [15, 35, 25, 20, 20, 35], COL.header);
  concentrado.forEach((c, i) => {
    const row = ws.addRow([c.no, c.nombre, c.fracc, r2(c.extras), c.dias, c.faltas]);
    const bg = (i + 2) % 2 !== 0 ? COL.odd : COL.even;
    estiloCelda(row.getCell(1), { al: aC, bg });
    estiloCelda(row.getCell(2), { bg }); estiloCelda(row.getCell(3), { bg });
    estiloCelda(row.getCell(4), { al: aC, fmt: '0.00', bg: c.extras > 5 ? COL.ok : bg });
    estiloCelda(row.getCell(5), { al: aC, bg: c.dias >= 6 ? COL.ok : bg });
    estiloCelda(row.getCell(6), c.faltas ? { bg: COL.alert, color: 'C00000' } : { bg });
  });
  const nC = concentrado.length + 1;
  filaTotales(ws, nC, 6, [[2, 'TOTALES'], [4, { formula: `SUM(D2:D${nC})` }, '0.00'], [5, { formula: `AVERAGE(E2:E${nC})` }, '0.0']], COL.sub);
  ws.autoFilter = `A1:F${nC}`;

  // HORAS DOBLES FESTIVO
  if (hayFestivo) {
    const wf = hoja(wb, 'HORAS DOBLES FESTIVO',
      ['Fecha', 'No. empleado', 'Nombre', 'Fraccionamientos', 'Total Horas Extras', 'Horas Dobles', 'Horas Extra Dobles', 'Horas trabajadas (ref.)'],
      [15, 15, 35, 25, 22, 22, 22, 22], COL.festHdr);
    festRows.forEach((f, i) => {
      const row = wf.addRow([f.fecha, f.no, f.nombre, f.fracc, r2(f.total), r2(f.dobles), r2(f.extraDobles), r2(f.trab)]);
      const bg = (i + 2) % 2 !== 0 ? COL.odd : COL.even;
      estiloCelda(row.getCell(1), { al: aC, bg }); estiloCelda(row.getCell(2), { al: aC, bg });
      estiloCelda(row.getCell(3), { bg }); estiloCelda(row.getCell(4), { bg });
      estiloCelda(row.getCell(5), { al: aC, fmt: '0.00', bg: COL.sub, bold: true, color: 'FFFFFF' });
      estiloCelda(row.getCell(6), { al: aC, fmt: '0.00', bg: COL.dobles, bold: true, color: '7B2D00' });
      estiloCelda(row.getCell(7), f.extraDobles > 0
        ? { al: aC, fmt: '0.00', bg: COL.extraDbl, bold: true, color: 'C00000' } : { al: aC, fmt: '0.00', bg });
      estiloCelda(row.getCell(8), { al: aC, fmt: '0.00', bg });
    });
    const nF = festRows.length + 1;
    filaTotales(wf, nF, 8, [[3, 'TOTALES'], [5, { formula: `SUM(E2:E${nF})` }, '0.00'], [6, { formula: `SUM(F2:F${nF})` }, '0.00'],
      [7, { formula: `SUM(G2:G${nF})` }, '0.00']], COL.festHdr);
    wf.autoFilter = `A1:H${nF}`;
  }

  // OPERADORES CON VACACIONES
  const wv = hoja(wb, 'OPERADORES CON VACACIONES',
    ['No. empleado', 'Nombre', 'Fraccionamientos', 'Total Días Vacaciones', 'Fechas en Vacaciones'], [15, 35, 25, 22, 40], COL.vacHdr);
  vac.forEach((v, i) => {
    const row = wv.addRow([v.no, v.nombre, v.fracc, v.total, v.fechas]);
    const bg = (i + 2) % 2 !== 0 ? COL.vacOdd : COL.even;
    estiloCelda(row.getCell(1), { al: aC, bg });
    estiloCelda(row.getCell(2), { bg }); estiloCelda(row.getCell(3), { bg });
    estiloCelda(row.getCell(4), { al: aC, bg: COL.vacCell, bold: true, color: '375623' });
    estiloCelda(row.getCell(5), { bg: COL.vacCell });
  });
  const nV = vac.length + 1;
  filaTotales(wv, nV, 5, [[2, 'TOTAL OPERADORES'], [4, { formula: `SUM(D2:D${nV})` }, '0']], COL.vacHdr);
  wv.autoFilter = `A1:E${nV}`;

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = `Concentrado_Semana_${semana}${hayFestivo ? '_DIA_FESTIVO' : ''}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
