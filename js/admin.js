// ---------- Pantallas de administración ----------
const quitaAcentos = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const errMsg = (id, e) => { const p = document.getElementById(id); if (p) { p.className = 'msg err'; p.textContent = e.message || String(e); } };
const okMsg = (id, t) => { const p = document.getElementById(id); if (p) { p.className = 'msg ok'; p.textContent = t; } };

// ===== Operadores =====
async function vistaOperadores(el, destino) {
  el.innerHTML = '<p class="cargando">Cargando…</p>';
  const actual = inicioSemanaVidusa(hoyIso());
  const siguiente = sumaDias(actual, 7);
  const futura = destino === siguiente;
  const ini = futura ? siguiente : actual;
  const semKey = semanaVidusa(ini);
  const numero = semKey.slice(-2);
  let ops, enSemana;
  try {
    const [o, s] = await Promise.all([
      leerTodo(() => supabaseClient.from('operadores').select('*').order('no_empleado')),
      leerTodo(() => supabaseClient.from('operadores_semana').select('no_empleado').eq('semana', semKey).order('no_empleado')),
    ]);
    ops = o; enSemana = new Set(s.map(x => x.no_empleado));
  } catch (e) { el.innerHTML = `<p class="msg err">${esc(e.message)}. ¿Ya se corrió supabase/personal_semana.sql?</p>`; return; }
  let buscar = '', soloSemana = false;
  const leyenda = `<section class="periodo">
    <h2>Semana de carga</h2>
    <div role="group" aria-label="Semana Vidusa de destino">
      ${[actual, siguiente].map(fecha => `<button data-inicio="${fecha}" aria-pressed="${ini === fecha}">
        <span>${fecha === actual ? 'Esta semana' : 'Próxima semana'}</span>
        <strong>Semana Vidusa ${semanaVidusa(fecha).slice(-2)}</strong>
        <small>Jue ${fmtLarga(fecha)} – Mié ${fmtLarga(sumaDias(fecha,6))}</small>
      </button>`).join('')}
    </div>
    <p role="status">${futura
      ? `Al abrir Captura el jueves ${fmtLarga(ini)}, aparecerá esta lista. Se conservan la lista actual y los datos de empleados ya registrados.`
      : 'El personal que agregues aparecerá en Captura para la semana en curso.'}</p>
  </section>`;
  const opcionesCatalogo = { onConflict: 'no_empleado', ignoreDuplicates: futura };
  const agregarASemana = async nos => {
    for (let i = 0; i < nos.length; i += 300) {
      const { error } = await supabaseClient.from('operadores_semana')
        .upsert(nos.slice(i, i + 300).map(n => ({ semana: semKey, no_empleado: n })), { onConflict: 'semana,no_empleado', ignoreDuplicates: true });
      if (error) throw error;
    }
    nos.forEach(n => enSemana.add(n));
  };

  el.innerHTML = `
    ${leyenda}
    <div class="cargas">
    <div class="card">
      <h2>Cargar personal desde Excel</h2>
      <p class="hint">Columnas: <b>No. empleado</b> (o <b>clave_empleado</b>), <b>Nombre</b> (o la columna de junto al número) y <b>Proveedor</b> (opcional: Vidusa, TMR o MAQRO). Las demás se ignoran.
        Todos los del archivo quedan como personal de la semana ${esc(semKey.slice(-2))}; si subes varios archivos (p. ej. por área), se suman.</p>
      <input type="file" id="o-file" accept=".xlsx,.xls,.csv">
      <label class="chk"><input type="checkbox" id="o-desact"> Quitar de la semana ${esc(semKey.slice(-2))} a quien NO esté en este archivo</label>
      <button class="primary" id="o-subir">Importar a semana ${numero}</button>
      <p id="o-msg" class="msg"></p>
    </div>
    <div class="card">
      <h2>Agregar uno</h2>
      <p class="hint">¿Falta alguien en la semana ${esc(semKey.slice(-2))}? Agrégalo aquí sin volver a subir el Excel. Si ya existe en el catálogo, solo marca su casilla «Semana ${esc(semKey.slice(-2))}» en la tabla.</p>
      <form id="o-form" class="inline">
        <input id="o-no" type="number" placeholder="No. empleado" required>
        <input id="o-nom" placeholder="Nombre completo" required>
        <select id="o-prov"><option value=""></option>${PROVEEDORES.map(p => `<option>${p}</option>`).join('')}</select>
        <button class="primary">Agregar a semana ${numero}</button>
      </form>
    </div>
    </div>
    <div class="bar"><input id="o-buscar" type="search" placeholder="Buscar">
      <label class="chk"><input type="checkbox" id="o-solo"> Solo los de la semana ${esc(semKey.slice(-2))}</label><span class="info" id="o-info"></span></div>
    <div class="tabla-wrap"><table class="grid" id="o-tabla"></table></div>`;
  const $ = id => el.querySelector('#' + id);
  el.querySelectorAll('[data-inicio]').forEach(btn => {
    btn.onclick = () => {
      if (el.getAttribute("aria-busy") === "true") return;
      if (btn.dataset.inicio !== ini) vistaOperadores(el, btn.dataset.inicio);
    };
  });

  function pintar() {
    const q = buscar.toLowerCase();
    const vis = ops.filter(o => (!soloSemana || enSemana.has(o.no_empleado)) &&
      (!q || String(o.no_empleado).includes(q) || o.nombre.toLowerCase().includes(q)));
    $('o-info').textContent = `${enSemana.size} en la semana ${semKey.slice(-2)} · ${ops.length} en el catálogo`;
    $('o-tabla').innerHTML = `<thead><tr><th>No.</th><th>Nombre</th><th>Proveedor</th><th>Semana ${esc(semKey.slice(-2))}</th><th>Activo</th></tr></thead><tbody>${
      vis.map(o => `<tr data-no="${o.no_empleado}" class="${enSemana.has(o.no_empleado) ? '' : 'inactivo'}">
        <td class="num">${o.no_empleado}</td>
        <td><input data-c="nombre" value="${esc(o.nombre)}"></td>
        <td><select data-c="proveedor"><option value=""></option>${PROVEEDORES.map(p => `<option${o.proveedor === p ? ' selected' : ''}>${p}</option>`).join('')}</select></td>
        <td><input type="checkbox" data-c="semana"${enSemana.has(o.no_empleado) ? ' checked' : ''}></td>
        <td><input type="checkbox" data-c="activo"${o.activo ? ' checked' : ''}></td></tr>`).join('')}</tbody>`;
    if (futura) $('o-tabla').querySelectorAll('[data-c]:not([data-c="semana"])').forEach(c => c.disabled = true);
  }
  pintar();
  $('o-buscar').oninput = e => { buscar = e.target.value.trim(); pintar(); };
  $('o-solo').onchange = e => { soloSemana = e.target.checked; pintar(); };
  $('o-tabla').addEventListener('change', async e => {
    const c = e.target.dataset.c; if (!c) return;
    const no = Number(e.target.closest('tr').dataset.no);
    if (c === 'semana') {   // meter o sacar a alguien de la semana
      try {
        if (e.target.checked) await agregarASemana([no]);
        else {
          const { error } = await supabaseClient.from('operadores_semana').delete().eq('semana', semKey).eq('no_empleado', no);
          if (error) throw error;
          enSemana.delete(no);
        }
        pintar(); toast(e.target.checked ? `Agregado a la semana ${semKey.slice(-2)}` : `Quitado de la semana ${semKey.slice(-2)}`);
      } catch (err) { toast(err.message, 'err'); pintar(); }
      return;
    }
    const valor = c === 'activo' ? e.target.checked : (e.target.value.trim() || null);
    if (c === 'nombre' && !valor) return pintar();
    const { error } = await supabaseClient.from('operadores').update({ [c]: valor }).eq('no_empleado', no);
    if (error) { toast(error.message, 'err'); return; }
    ops.find(o => o.no_empleado === no)[c] = valor; pintar(); toast('Guardado');
  });
  const guardar = async fn => {
    el.inert = true;
    el.setAttribute("aria-busy", "true");
    try { await fn(); } finally { el.inert = false; el.removeAttribute("aria-busy"); }
  };
  $('o-form').onsubmit = e => {
    e.preventDefault();
    return guardar(async () => {
      const fila = { no_empleado: Number($('o-no').value), nombre: $('o-nom').value.trim().toUpperCase(), proveedor: $('o-prov').value || null, activo: true };
      const { error } = await supabaseClient.from('operadores').upsert(fila, opcionesCatalogo);
      if (error) return toast(error.message, 'err');
      try { await agregarASemana([fila.no_empleado]); } catch (err) { return toast(err.message, 'err'); }
      toast(`Operador agregado a la semana ${numero}`); vistaOperadores(el, ini);
    });
  };
  $('o-subir').onclick = () => guardar(() => conBoton($('o-subir'), 'Importando…', async () => {
    try {
      const f = $('o-file').files[0]; if (!f) throw new Error('Elige un archivo.');
      const reemplazar = $('o-desact').checked;
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      // Se lee como tabla (filas x columnas) para aceptar el Excel tal como sale de nómina:
      // número en «No. empleado» o «clave_empleado»; nombre en «Nombre» o, si esa columna no tiene encabezado,
      // en la columna de junto al número. Las demás columnas (depto, categoría…) se ignoran.
      const tabla = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const norm = h => quitaAcentos(h).replace(/[._\s]+/g, ' ').trim();
      const NUM = ['no empleado', 'clave empleado', 'numero empleado', 'numero de empleado', 'num empleado', 'no', 'numero', 'clave'];
      const NOM = ['nombre', 'nombre completo', 'colaborador', 'empleado', 'nombre del empleado'];
      const iHdr = tabla.findIndex(f => f.some(c => NUM.includes(norm(c))));
      if (iHdr < 0) throw new Error('No encontré la columna del número de empleado (No. empleado o clave_empleado).');
      const hdr = tabla[iHdr].map(norm);
      const iNo = hdr.findIndex(h => NUM.includes(h));
      let iNom = hdr.findIndex(h => NOM.includes(h));
      if (iNom < 0 && hdr[iNo + 1] === '') iNom = iNo + 1;   // nombre sin encabezado, junto al número
      if (iNom < 0) throw new Error('No encontré la columna del nombre (Nombre, o la columna de junto al número).');
      const iProv = hdr.findIndex(h => h === 'proveedor');
      const mapa = new Map();
      for (const f of tabla.slice(iHdr + 1)) {
        const no = parseInt(String(f[iNo] ?? '').trim(), 10);
        const nombre = String(f[iNom] ?? '').trim();
        if (!no || !nombre) continue;
        const p = iProv >= 0 ? String(f[iProv] ?? '').trim() : '';
        const prov = PROVEEDORES.find(x => x.toLowerCase() === p.toLowerCase()) || null;
        mapa.set(no, { no_empleado: no, nombre: nombre.toUpperCase(), proveedor: prov, activo: true });
      }
      if (!mapa.size) throw new Error('No encontré filas válidas. Revisa que haya número de empleado y nombre.');
      const lista = [...mapa.values()];
      for (let i = 0; i < lista.length; i += 300) {
        const { error } = await supabaseClient.from('operadores').upsert(lista.slice(i, i + 300), opcionesCatalogo);
        if (error) throw error;
      }
      await agregarASemana(lista.map(x => x.no_empleado));
      let quitados = 0;
      if (reemplazar) {
        const faltan = [...enSemana].filter(n => !mapa.has(n));
        for (let i = 0; i < faltan.length; i += 200) {
          const { error } = await supabaseClient.from('operadores_semana').delete().eq('semana', semKey).in('no_empleado', faltan.slice(i, i + 200));
          if (error) throw error;
        }
        quitados = faltan.length;
      }
      toast(`${lista.length} en la semana ${semKey.slice(-2)}${quitados ? `, ${quitados} quitados` : ''}`); vistaOperadores(el, ini);
    } catch (e) { errMsg('o-msg', e); }
  }));
}

// ===== Semanas vidusa =====
async function vistaSemanas(el) {
  el.innerHTML = `
    <div class="card">
      <h2>Semana vidusa</h2>
      <p class="hint">Pega filas con <b>fecha</b> y <b>semana</b> separadas por tabulador (copiar y pegar desde Excel). Formato de fecha d/m/aaaa o aaaa-mm-dd. Ejemplo:<br>
      <code>7/5/2026&nbsp;&nbsp;2619</code></p>
      <textarea id="s-txt" rows="10" placeholder="7/5/2026	2619"></textarea>
      <button class="primary" id="s-btn">Guardar</button><p id="s-msg" class="msg"></p>
    </div>
    <div class="card"><h2>Semanas cargadas</h2><div id="s-lista" class="cargando">Cargando…</div></div>`;
  const $ = id => document.getElementById(id);
  async function lista() {
    try {
      const mapa = await cargarSemanas();
      $('s-lista').className = '';
      $('s-lista').innerHTML = [...mapa.entries()].reverse().map(([s, f]) =>
        `<span class="chip">${esc(s)}: ${fmtCorta(f[0])} → ${fmtCorta(f[f.length - 1])} (${f.length})</span>`).join(' ') || 'Ninguna';
    } catch (e) { $('s-lista').textContent = e.message; }
  }
  lista();
  $('s-btn').onclick = () => conBoton($('s-btn'), 'Guardando…', async () => {
    try {
      const filas = new Map();
      for (const linea of $('s-txt').value.split(/\r?\n/)) {
        const m = linea.trim().split(/[\t;,]+|\s{2,}|\s(?=\S+$)/).filter(Boolean);
        if (m.length < 2) continue;
        let f = m[0].trim(), iso;
        if (/^\d{4}-\d{2}-\d{2}$/.test(f)) iso = f;
        else { const p = f.split('/').map(Number); if (p.length !== 3 || p.some(isNaN)) continue; iso = `${p[2]}-${String(p[1]).padStart(2, '0')}-${String(p[0]).padStart(2, '0')}`; }
        filas.set(iso, { fecha: iso, semana: m[1].trim() });
      }
      if (!filas.size) throw new Error('No encontré filas válidas.');
      const { error } = await supabaseClient.from('semanas').upsert([...filas.values()], { onConflict: 'fecha' });
      if (error) throw error;
      okMsg('s-msg', `Guardadas ${filas.size} fechas.`); lista();
    } catch (e) { errMsg('s-msg', e); }
  });
}

// ===== Festivos =====
async function vistaFestivos(el) {
  el.innerHTML = `
    <div class="card">
      <h2>Días festivos</h2>
      <p class="hint">Los festivos que agregues aquí aparecen ya marcados al descargar la semana (DH también puede marcarlos ahí). Ese día sale aparte del CONCENTRADO, en la hoja DIA FESTIVO: jornada normal + horas extra.</p>
      <form id="f-form" class="inline"><input type="date" id="f-fecha" required><input id="f-nom" placeholder="Nombre (ej. Independencia)">
        <button class="primary">Agregar</button></form>
      <div id="f-lista" class="cargando">Cargando…</div>
    </div>`;
  const $ = id => document.getElementById(id);
  async function lista() {
    const { data, error } = await supabaseClient.from('festivos').select('*').order('fecha', { ascending: false });
    if (error) { $('f-lista').textContent = error.message; return; }
    $('f-lista').className = '';
    $('f-lista').innerHTML = data.map(f => `<div class="item"><span>${fmtLarga(f.fecha)} — ${esc(f.nombre || '')}</span>
      <button class="link" data-f="${f.fecha}">Quitar</button></div>`).join('') || 'Sin festivos.';
    $('f-lista').querySelectorAll('button').forEach(b => b.onclick = async () => {
      const { error: e2 } = await supabaseClient.from('festivos').delete().eq('fecha', b.dataset.f);
      if (e2) toast(e2.message, 'err'); else lista();
    });
  }
  lista();
  $('f-form').onsubmit = async e => {
    e.preventDefault();
    const { error } = await supabaseClient.from('festivos').upsert({ fecha: $('f-fecha').value, nombre: $('f-nom').value.trim() || null }, { onConflict: 'fecha' });
    if (error) return toast(error.message, 'err');
    $('f-form').reset(); lista();
  };
}

// ===== Catálogos =====
async function vistaCatalogos(el) {
  el.innerHTML = `<div class="dos"><div class="card" id="k-fr"></div><div class="card" id="k-rs"></div></div>`;
  async function bloque(cont, tabla, titulo) {
    const { data, error } = await supabaseClient.from(tabla).select('nombre').order('nombre');
    if (error) { cont.textContent = error.message; return; }
    cont.innerHTML = `<h2>${titulo}</h2>
      <form class="inline"><input placeholder="Nuevo" required><button class="primary">Agregar</button></form>
      ${data.map(r => `<div class="item"><span>${esc(r.nombre)}</span><button class="link" data-n="${esc(r.nombre)}">Quitar</button></div>`).join('')}`;
    cont.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const v = e.target.querySelector('input').value.trim();
      const { error: e2 } = await supabaseClient.from(tabla).upsert({ nombre: v }, { onConflict: 'nombre' });
      if (e2) return toast(e2.message, 'err'); bloque(cont, tabla, titulo);
    };
    cont.querySelectorAll('button.link').forEach(b => b.onclick = async () => {
      const { error: e2 } = await supabaseClient.from(tabla).delete().eq('nombre', b.dataset.n);
      if (e2) toast(e2.message, 'err'); else bloque(cont, tabla, titulo);
    });
  }
  bloque(document.getElementById('k-fr'), 'fraccionamientos', 'Fraccionamientos');
  bloque(document.getElementById('k-rs'), 'residentes', 'Residentes');
}

// ===== Usuarios =====
async function vistaUsuarios(el) {
  el.innerHTML = '<p class="cargando">Cargando…</p>';
  const { data, error } = await supabaseClient.from('profiles').select('id, correo, nombre, rol, created_at').order('created_at');
  if (error) { el.innerHTML = `<p class="msg err">${esc(error.message)}</p>`; return; }
  el.innerHTML = `<div class="card"><h2>Usuarios</h2><table class="grid"><thead><tr><th>Nombre</th><th>Correo</th><th>Puesto</th></tr></thead><tbody>${
    data.map(u => `<tr><td>${esc(u.nombre)}</td><td>${esc(u.correo)}</td>
      <td><select data-id="${u.id}"${u.id === Auth.getSession().id ? ' disabled' : ''}>
        ${Object.entries(PUESTOS).map(([r, t]) => `<option value="${r}"${u.rol === r ? ' selected' : ''}>${t}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
    <p class="sub">Obra: captura y descarga · DH: da de alta a la gente y descarga para pagos · PMO: todo.</p></div>`;
  el.querySelectorAll('select').forEach(s => s.onchange = async () => {
    const { error: e2 } = await supabaseClient.from('profiles').update({ rol: s.value }).eq('id', s.dataset.id);
    toast(e2 ? e2.message : 'Puesto actualizado', e2 ? 'err' : 'ok');
  });
}
