// ---------- Captura diaria ----------
const ASISTENCIAS = ['Si', 'No', 'Vacaciones', 'Incapacidad'];
const PROVEEDORES = ['Vidusa', 'TMR', 'MAQRO'];
const HORARIO_DEFAULT = { ini_man: '08:00', fin_man: '13:00', ini_tar: '14:00', fin_tar: '17:30' };
const CAMPOS_TIEMPO = ['ini_man', 'fin_man', 'ini_tar', 'fin_tar'];
const hhmm = t => (t ? String(t).slice(0, 5) : '');

async function vistaCaptura(el) {
  el.innerHTML = '<p class="cargando">Cargando…</p>';
  let mapa, fracs, resis, festivos;
  try {
    [mapa, fracs, resis, festivos] = await Promise.all([
      cargarSemanas(),
      leerTodo(() => supabaseClient.from('fraccionamientos').select('nombre').order('nombre')),
      leerTodo(() => supabaseClient.from('residentes').select('nombre').order('nombre')),
      leerTodo(() => supabaseClient.from('festivos').select('fecha, nombre')),
    ]);
  } catch (e) { el.innerHTML = `<p class="msg err">No se pudo cargar: ${esc(e.message)}</p>`; return; }
  if (!mapa.size) { el.innerHTML = '<p class="msg err">No hay semanas cargadas. Un PMO debe cargarlas en la pestaña Semanas.</p>'; return; }

  const fest = new Map(festivos.map(f => [f.fecha, f.nombre]));
  const st = { semana: semanaDeHoy(mapa), fecha: '', filas: [], buscar: '', soloPend: false };

  el.innerHTML = `
    <div class="bar">
      <label>Semana <select id="c-sem">${opcionesSemana(mapa, st.semana)}</select></label>
      <div id="c-dias" class="dias"></div>
    </div>
    <div class="bar">
      <input id="c-buscar" type="search" placeholder="Buscar nombre o No. empleado">
      <label class="chk"><input type="checkbox" id="c-pend"> Solo sin capturar</label>
      <button id="c-copiar">Copiar del día anterior</button>
      <span id="c-info" class="info"></span><span id="c-estado" class="estado"></span>
    </div>
    <datalist id="dl-fr">${fracs.map(f => `<option value="${esc(f.nombre)}">`).join('')}</datalist>
    <datalist id="dl-rs">${resis.map(f => `<option value="${esc(f.nombre)}">`).join('')}</datalist>
    <p id="c-candado" class="candado" hidden></p>
    <div class="tabla-wrap"><table class="grid" id="c-tabla"></table></div>`;

  const $ = id => document.getElementById(id);
  const estado = (t, cls = '') => { $('c-estado').textContent = t; $('c-estado').className = 'estado ' + cls; };

  // Candado (lo aplica la base; aquí solo se avisa y se bloquean los campos): Obra no captura días que
  // no han llegado ni semanas cerradas (jueves 12:00). PMO sí puede corregir.
  const esPmo = Auth.getSession()?.rol === 'pmo';
  const bloqueo = f => f > hoyIso() ? 'futuro' : semanaCerrada(f) ? 'cerrada' : '';
  const bloqueado = () => !esPmo && !!bloqueo(st.fecha);
  function pintarCandado() {
    const b = bloqueo(st.fecha), p = $('c-candado');
    p.hidden = !b;
    p.textContent = b === 'futuro' ? 'Este día todavía no llega: no se puede capturar.'
      : b ? `La semana ${semanaVidusa(st.fecha)} ya cerró (jueves 12:00).` + (esPmo ? ' Como PMO puedes corregirla; el cambio queda en la bitácora.' : ' Solo un PMO puede modificarla.') : '';
    $('c-copiar').disabled = bloqueado();
  }

  function pintarDias() {
    $('c-dias').innerHTML = mapa.get(st.semana).map(f =>
      `<button class="dia${f === st.fecha ? ' on' : ''}${fest.has(f) ? ' fest' : ''}${bloqueo(f) === 'futuro' ? ' futuro' : ''}" data-f="${f}" title="${esc(fest.get(f) || '')}">
         ${diaSemana(f)} ${fmtCorta(f)}${fest.has(f) ? ' ★' : ''}</button>`).join('');
    $('c-dias').querySelectorAll('.dia').forEach(b => b.onclick = () => { st.fecha = b.dataset.f; pintarDias(); cargarDia(); });
  }

  async function cargarSemana() {
    estado('Preparando semana…');
    const { error } = await supabaseClient.rpc('generar_semana', { p_semana: st.semana });
    if (error) { estado(''); toast('Error al preparar la semana: ' + error.message, 'err'); return; }
    const fechas = mapa.get(st.semana);
    const { count } = await supabaseClient.from('operadores_semana').select('*', { count: 'exact', head: true })
      .eq('semana', semanaVidusa(fechas[0]));
    st.sinPersonal = !count;
    const hoy = hoyIso();
    st.fecha = fechas.includes(hoy) ? hoy : fechas.filter(f => f <= hoy).pop() || fechas[0];
    pintarDias(); await cargarDia();
  }

  async function cargarDia() {
    estado('Cargando…');
    try {
      st.filas = await leerTodo(() => supabaseClient.from('registros')
        .select('*, operadores(nombre)').eq('fecha', st.fecha).order('no_empleado'));
    } catch (e) { estado(''); toast('Error: ' + e.message, 'err'); return; }
    st.filas.sort(porFraccionamiento);
    estado(''); pintarCandado(); pintarTabla();
  }

  // Orden: por fraccionamiento (A-Z, los vacíos al final) y dentro de cada uno por nombre.
  // Se ordena al cargar el día, no al editar, para que la fila no brinque mientras se captura.
  const cmp = (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' });
  function porFraccionamiento(a, b) {
    const fa = (a.fraccionamientos || '').trim(), fb = (b.fraccionamientos || '').trim();
    if (!fa !== !fb) return fa ? -1 : 1;
    return cmp(fa, fb) || cmp(a.operadores?.nombre || '', b.operadores?.nombre || '');
  }

  // Fraccionamiento y residente se replican a los días siguientes de la misma semana (p. ej. lo que se
  // pone el jueves queda hasta el miércoles). Solo se pisan los días vacíos o con el mismo valor anterior:
  // si un día ya tenía otro frente a propósito, se respeta.
  async function replicarSemana(r, c, anterior, valor) {
    const sig = mapa.get(st.semana).filter(f => f > st.fecha);
    if (!sig.length) return;
    const { data, error } = await supabaseClient.from('registros').select(`id, ${c}`)
      .eq('no_empleado', r.no_empleado).in('fecha', sig);
    if (error) return toast('No se replicó a los días siguientes: ' + error.message, 'err');
    const ant = (anterior || '').trim();
    const ids = data.filter(x => { const v = (x[c] || '').trim(); return v === '' || v === ant; })
      .filter(x => (x[c] || null) !== valor).map(x => x.id);
    if (!ids.length) return;
    const { error: e2 } = await supabaseClient.from('registros').update({ [c]: valor }).in('id', ids);
    if (e2) return toast('No se replicó a los días siguientes: ' + e2.message, 'err');
    toast(`${c === 'residente' ? 'Residente' : 'Fraccionamiento'} aplicado también a ${ids.length} día${ids.length > 1 ? 's' : ''} siguiente${ids.length > 1 ? 's' : ''} de la semana.`);
  }

  const selOpts = (lista, v) => `<option value=""></option>` + lista.map(x => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('');
  const horasTxt = n => (n == null ? '—' : r2(Number(n)).toFixed(2));

  function filaHtml(r) {
    const lock = bloqueado(), ver = r.asistencia === 'Si' && !lock, dis = lock ? ' disabled' : '';
    const t = c => `<td><input type="time" data-c="${c}" value="${hhmm(r[c])}"${ver ? '' : ' disabled'}></td>`;
    return `<tr data-id="${r.id}" class="a-${esc(r.asistencia || 'vacio')}">
      <td class="num">${r.no_empleado}</td>
      <td class="nom">${esc(r.operadores?.nombre)}</td>
      <td><input list="dl-fr" data-c="fraccionamientos" value="${esc(r.fraccionamientos)}"${dis}></td>
      <td><input list="dl-rs" data-c="residente" value="${esc(r.residente)}"${dis}></td>
      <td><select data-c="asistencia"${dis}>${selOpts(ASISTENCIAS, r.asistencia)}</select></td>
      <td><select data-c="proveedor"${dis}>${selOpts(PROVEEDORES, r.proveedor)}</select></td>
      ${t('ini_man')}${t('fin_man')}${t('ini_tar')}${t('fin_tar')}
      <td class="h" data-o="hrs_dia">${horasTxt(r.hrs_dia)}</td>
      <td class="h ex" data-o="hrs_extra">${horasTxt(r.hrs_extra)}</td>
    </tr>`;
  }

  function pintarTabla() {
    const q = st.buscar.toLowerCase();
    const vis = st.filas.filter(r =>
      (!q || String(r.no_empleado).includes(q) || (r.operadores?.nombre || '').toLowerCase().includes(q)) &&
      (!st.soloPend || !r.asistencia));
    const cap = st.filas.filter(r => r.asistencia).length;
    $('c-info').textContent = `${cap} de ${st.filas.length} capturados`;
    if (st.sinPersonal && !st.filas.length) {
      $('c-tabla').innerHTML = `<tbody><tr><td class="vacio-semana">DH todavía no carga el personal de la semana ${esc(semanaVidusa(st.fecha))}
        (${fmtLarga(inicioSemanaVidusa(st.fecha))} al ${fmtLarga(sumaDias(inicioSemanaVidusa(st.fecha), 6))}). En cuanto lo cargue en Operadores, aparece aquí.</td></tr></tbody>`;
      return;
    }
    $('c-tabla').innerHTML = `<thead><tr>
      <th>No.</th><th>Nombre</th><th>Fraccionamiento</th><th>Residente</th><th>Asistencia</th><th>Proveedor</th>
      <th>Inicio mañana</th><th>Fin mañana</th><th>Inicio tarde</th><th>Fin tarde</th><th>Horas</th><th>Extras</th>
      </tr></thead><tbody>${vis.map(filaHtml).join('')}</tbody>`;
  }

  async function guardar(tr, patch) {
    const id = Number(tr.dataset.id);
    const r = st.filas.find(x => x.id === id);
    estado('Guardando…');
    const { data, error } = await supabaseClient.from('registros').update(patch).eq('id', id)
      .select('*, operadores(nombre)').single();
    if (error) { estado('Error al guardar', 'err'); toast('No se guardó: ' + error.message, 'err'); tr.outerHTML = filaHtml(r); return; }
    const antes = { fraccionamientos: r.fraccionamientos, residente: r.residente };
    Object.assign(r, data);
    for (const c of ['fraccionamientos', 'residente'])
      if (c in patch && (antes[c] || null) !== (r[c] || null)) replicarSemana(r, c, antes[c], r[c] || null);
    tr.outerHTML = filaHtml(r);
    $('c-info').textContent = `${st.filas.filter(x => x.asistencia).length} de ${st.filas.length} capturados`;
    estado('Guardado ✓', 'ok'); clearTimeout(guardar._t); guardar._t = setTimeout(() => estado(''), 1500);
  }

  $('c-tabla').addEventListener('change', e => {
    const inp = e.target, c = inp.dataset.c; if (!c) return;
    const tr = inp.closest('tr'); let valor = inp.value.trim() || null;
    const patch = { [c]: valor };
    if (c === 'asistencia') {
      const r = st.filas.find(x => x.id === Number(tr.dataset.id));
      if (valor === 'Si' && CAMPOS_TIEMPO.every(k => !r[k])) Object.assign(patch, HORARIO_DEFAULT);
      if (valor !== 'Si') for (const k of CAMPOS_TIEMPO) patch[k] = null;
    }
    guardar(tr, patch);
  });

  $('c-sem').onchange = e => { st.semana = e.target.value; cargarSemana(); };
  $('c-buscar').oninput = e => { st.buscar = e.target.value.trim(); pintarTabla(); };
  $('c-pend').onchange = e => { st.soloPend = e.target.checked; pintarTabla(); };

  $('c-copiar').onclick = async () => {
    const pend = st.filas.filter(r => !r.asistencia);
    if (!pend.length) return toast('Todos ya tienen asistencia capturada.');
    const prev = sumaDias(st.fecha, -1);
    if (!confirm(`Copiar fraccionamiento, residente, asistencia y horario del ${fmtLarga(prev)} a los ${pend.length} operadores sin capturar de hoy?`)) return;
    await conBoton($('c-copiar'), 'Copiando…', async () => {
      let anteriores;
      try { anteriores = await leerTodo(() => supabaseClient.from('registros').select('*').eq('fecha', prev)); }
      catch (e) { return toast('Error: ' + e.message, 'err'); }
      const porEmp = new Map(anteriores.map(a => [a.no_empleado, a]));
      const filas = pend.map(r => porEmp.get(r.no_empleado)).filter(a => a && a.asistencia).map(a => ({
        no_empleado: a.no_empleado, fecha: st.fecha, fraccionamientos: a.fraccionamientos, residente: a.residente,
        asistencia: a.asistencia, proveedor: a.proveedor,
        ini_man: a.ini_man, fin_man: a.fin_man, ini_tar: a.ini_tar, fin_tar: a.fin_tar,
      }));
      if (!filas.length) return toast('El día anterior no tiene datos capturados para copiar.');
      for (let i = 0; i < filas.length; i += 200) {
        const { error } = await supabaseClient.from('registros').upsert(filas.slice(i, i + 200), { onConflict: 'no_empleado,fecha' });
        if (error) return toast('Error al copiar: ' + error.message, 'err');
      }
      toast(`Copiados ${filas.length} operadores.`); await cargarDia();
    });
  };

  await cargarSemana();
}
