// ---------- Descarga del Excel por semana ----------
// Replica la logica de CONCENTRADO_OPERADORES.py (+ version DIA FESTIVO).
// El festivo lo elige DH al descargar (casillas por dia; vienen marcados los que un PMO ya dio de alta en Festivos).

async function vistaDescarga(el) {
  el.innerHTML = '<p class="cargando">Cargando…</p>';
  let mapa, festCat;
  try {
    [mapa, festCat] = await Promise.all([cargarSemanas(),
      leerTodo(() => supabaseClient.from('festivos').select('fecha, nombre'))]);
  } catch (e) { el.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
  const festNombre = new Map(festCat.map(f => [f.fecha, f.nombre || 'Festivo']));
  const sel = semanaDeHoy(mapa);
  if (!mapa.size) { el.textContent = 'No hay semanas cargadas.'; return; }
  const puedeCortar = ['dh', 'pmo'].includes(Auth.getSession()?.rol);
  el.innerHTML = `
    <div class="card">
      <h2>Descargar semana</h2>
      <label>Semana <select id="d-sem">${opcionesSemana(mapa, sel)}</select></label>
      ${puedeCortar ? `<label class="chk"><input type="checkbox" id="d-especial"> Semana especial</label>
      <fieldset id="d-corte" hidden><legend>Días que entran al pago</legend>
        <div id="d-dias"></div>
        <label>Otra fecha del calendario <input type="date" id="d-fecha"></label>
        <button id="d-add">Agregar día</button>
        <p class="hint">Solo cambia este Excel. Los días sin asistencia dentro del corte cuentan como falta.</p>
      </fieldset>` : ''}
      <p class="hint" id="d-hint"></p>
      <fieldset class="festivos-sel"><legend>¿Hay día festivo esta semana?</legend><div id="d-fest"></div>
        <p class="hint">Marca el día festivo. Ese día sale aparte: jornada normal del día y horas extra del festivo.</p></fieldset>
      <button class="primary" id="d-btn">Descargar Excel</button>
      <p id="d-msg" class="msg"></p>
    </div>`;
  const $ = id => document.getElementById(id);
  const calendario = new Set([...mapa.values()].flat());
  let dias, marcados, festivos;
  const especial = () => puedeCortar && $('d-especial').checked;
  const fechas = () => especial() ? [...marcados].sort() : mapa.get($('d-sem').value);
  function pintar() {
    const f = fechas();
    $('d-msg').textContent = '';
    $('d-btn').disabled = !f.length;
    $('d-hint').textContent = f.length ? 'Incluye ' + f.map(fmtLarga).join(', ') : 'Selecciona al menos un día.';
    if (puedeCortar) {
      $('d-corte').hidden = !especial();
      $('d-dias').innerHTML = [...dias].sort().map(d => `<label class="chk"><input type="checkbox" value="${d}"${marcados.has(d) ? ' checked' : ''}> ${diaSemana(d)} ${fmtLarga(d)}</label>`).join('');
    }
    $('d-fest').innerHTML = f.map(d => `<label class="chk"><input type="checkbox" value="${d}"${festivos.has(d) ? ' checked' : ''}>
      ${diaSemana(d)} ${fmtCorta(d)}${festNombre.has(d) ? ` · ${esc(festNombre.get(d))}` : ''}</label>`).join('');
  }
  function reiniciar() {
    dias = new Set(mapa.get($('d-sem').value));
    marcados = new Set(dias);
    festivos = new Set(festNombre.keys());
    pintar();
  }
  $('d-sem').onchange = reiniciar;
  $('d-fest').onchange = ({ target: c }) => c.checked ? festivos.add(c.value) : festivos.delete(c.value);
  if (puedeCortar) {
    $('d-especial').onchange = pintar;
    $('d-dias').onchange = ({ target: c }) => {
      if (c.checked) marcados.add(c.value); else marcados.delete(c.value);
      pintar();
    };
    $('d-add').onclick = () => {
      const d = $('d-fecha').value;
      if (!calendario.has(d)) return toast('Elige una fecha cargada en Semanas.', 'err');
      dias.add(d); marcados.add(d); pintar();
    };
  }
  reiniciar();
  $('d-btn').onclick = () => conBoton($('d-btn'), 'Generando…', async () => {
    try {
      const sem = $('d-sem').value;
      if (!fechas().length) throw new Error('Selecciona al menos un día.');
      const elegidos = [...$('d-fest').querySelectorAll('input:checked')].map(c => c.value);
      const info = await generarExcelSemana(especial() ? sem + '_Especial_' + fechas().join('_') : sem, fechas(), elegidos);
      $('d-msg').className = 'msg ok';
      $('d-msg').textContent = `Listo: ${info.empleados} operadores, ${info.extras.toFixed(2)} horas extras${info.festivos.length ? ' (festivo: ' + info.festivos.map(fmtLarga).join(', ') + ')' : ''}.`;
    } catch (e) { $('d-msg').className = 'msg err'; $('d-msg').textContent = 'Error: ' + e.message; }
  });
}

async function generarExcelSemana(semana, fechas, festivosElegidos = []) {
  const regs = await leerTodo(() => supabaseClient.from('registros').select('*, operadores(nombre)').in('fecha', fechas).order('no_empleado').order('fecha'));
  if (!regs.length) throw new Error('No hay registros para las fechas elegidas.');
  const festivos = festivosElegidos.filter(f => fechas.includes(f)).sort();
  const esFest = new Set(festivos);

  const norm = regs.filter(r => !esFest.has(r.fecha));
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
    const fracs = new Set(filas.map(r => (r.fraccionamientos || '').trim()).filter(Boolean));
    const si = new Set(filas.filter(r => r.asistencia === 'Si').map(r => r.fecha));
    const faltas = filas.map(r => r.fecha).filter(d => !si.has(d)).sort().map(fmtCorta).join(',');
    concentrado.push({
      no, nombre: filas[0].operadores?.nombre || '', fracc: unir(fracs),
      extras: filas.reduce((a, r) => a + Number(r.hrs_extra || 0), 0),
      dias: si.size, faltas: faltas || 0,
    });
  }

  // ---- DIA FESTIVO: lo trabajado se separa en jornada normal del dia y horas extra del festivo ----
  // p. ej. 16-sep (miercoles), 10.5 h trabajadas -> 8.5 de jornada + 2 extra. Sabado: jornada 5.5; domingo: todo extra.
  const festRows = [];
  for (const fd of festivos) {
    const jornada = jornadaNormal(fd);
    for (const r of regs.filter(x => x.fecha === fd && activo(x))) {
      const trab = Number(r.hrs_dia || 0);
      festRows.push({
        fecha: fmtLarga(fd), no: r.no_empleado, nombre: r.operadores?.nombre || '', fracc: r.fraccionamientos || '',
        trab, jornada: Math.min(trab, jornada), extra: Math.max(0, trab - jornada),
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
    const wf = hoja(wb, 'DIA FESTIVO',
      ['Fecha', 'No. empleado', 'Nombre', 'Fraccionamientos', 'Horas trabajadas', 'Horas jornada normal (festivo)', 'Horas extra (festivo)'],
      [15, 15, 35, 25, 20, 26, 22], COL.festHdr);
    festRows.forEach((f, i) => {
      const row = wf.addRow([f.fecha, f.no, f.nombre, f.fracc, r2(f.trab), r2(f.jornada), r2(f.extra)]);
      const bg = (i + 2) % 2 !== 0 ? COL.odd : COL.even;
      estiloCelda(row.getCell(1), { al: aC, bg }); estiloCelda(row.getCell(2), { al: aC, bg });
      estiloCelda(row.getCell(3), { bg }); estiloCelda(row.getCell(4), { bg });
      estiloCelda(row.getCell(5), { al: aC, fmt: '0.00', bg: COL.sub, bold: true, color: 'FFFFFF' });
      estiloCelda(row.getCell(6), { al: aC, fmt: '0.00', bg: COL.dobles, bold: true, color: '7B2D00' });
      estiloCelda(row.getCell(7), f.extra > 0
        ? { al: aC, fmt: '0.00', bg: COL.extraDbl, bold: true, color: 'C00000' } : { al: aC, fmt: '0.00', bg });
    });
    const nF = festRows.length + 1;
    filaTotales(wf, nF, 7, [[3, 'TOTALES'], [5, { formula: `SUM(E2:E${nF})` }, '0.00'], [6, { formula: `SUM(F2:F${nF})` }, '0.00'],
      [7, { formula: `SUM(G2:G${nF})` }, '0.00']], COL.festHdr);
    wf.autoFilter = `A1:G${nF}`;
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
