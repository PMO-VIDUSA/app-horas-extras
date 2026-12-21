// ---------- Flujo de recuperación (bandera en sessionStorage) ----------
function enFlujoRecuperacion() { try { return sessionStorage.getItem('flujo_recuperacion') === '1'; } catch { return false; } }
function marcarFlujoRecuperacion(on) {
  try { on ? sessionStorage.setItem('flujo_recuperacion', '1') : sessionStorage.removeItem('flujo_recuperacion'); } catch {}
}
const MSG_RESET_EXPIRADO = 'Ese link para restablecer tu contraseña ya expiró o ya se usó. Pide uno nuevo con "¿Olvidaste tu contraseña?".';
const MSG_CONFIRM_EXPIRADO = 'Ese link de confirmación ya expiró o ya se usó. Si ya confirmaste antes, solo inicia sesión.';

const $app = () => document.getElementById('app');

// ---------- Vistas de acceso ----------
const marca = `<span class="marca"><img src="vidusa-logo.jpeg" width="38" height="34" alt="">VIDUSA</span>`;
function tarjeta(html) {
  $app().innerHTML = `<div class="auth-wrap">
    <section class="portada">${marca}
      <div class="titular"><span class="etiqueta">Operadores de maquinaria</span>
      <h2>Control de <br>horas <span>extras</span></h2></div>
      <svg class="obra" viewBox="0 0 640 322" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
        <g opacity=".28" stroke-dasharray="5 6"><path d="M0 56h640M0 248h640M123 0v322M476 0v322M14 293h611"/><circle cx="466" cy="56" r="110"/></g>
        <path d="M0 274l85-44 70 21 42-18 80 26 90-38 35 21 114-55 124 41v65H0" fill="#11271e" stroke="none"/>
        <g stroke="#74dc92" fill="#142620">
          <g class="pluma">
            <path d="M295 189 355 85 466 25l17 8-4 22-103 61-52 91Z" fill="#279a50"/>
            <path d="M341 94l105-61M311 168l37-75" stroke-width="5"/>
            <circle cx="364" cy="99" r="6"/>
            <g class="brazo">
              <path d="m464 41 15-8 51 170-12 13-33-88Z" fill="#3ecf6e"/>
              <path d="m477 47 33 41 15 98" stroke-width="5"/>
              <circle cx="470" cy="43" r="6"/>
              <g class="cucharon">
                <path class="carga" fill="#82b792" stroke="none" d="M448 252l20-22 16 3 16-12 5 27Z"/>
                <path d="m519 200 13 1-2 35-23 17-60-1 25-13 28-37Z"/>
                <circle cx="519" cy="208" r="4"/>
              </g>
            </g>
          </g>
          <path d="M95 223v-43l13-13h113l17-55h65l20 64v47Z" fill="#3ecf6e"/>
          <path d="M226 200v-29l17-54h56l18 60v23Z" fill="#0b1612"/>
          <path d="M265 117v82m-37-26h86M123 182h45m-45 7h45m-45 7h45M93 210h230" stroke="#174f32"/>
          <path d="M148 223h125v16H148Z"/>
          <rect x="85" y="237" width="264" height="55" rx="27"/>
          <rect x="93" y="245" width="248" height="39" rx="20"/>
          ${[114,154,194,234,274,314].map(x => `<circle cx="${x}" cy="265" r="14"/><circle cx="${x}" cy="265" r="4"/>`).join('')}
        </g>
        <path d="M32 293h590M369 293l40-19 35 3 30-8 40 24m18 0 35-15 22 3 25 12" opacity=".6"/>
        <g fill="#82b792" stroke="none" class="descarga-tierra">
          ${[0,1,2,3,4,5,6,7].map(i => `<circle cx="${567+i%3*4}" cy="245" r="${2+i%3}" style="--dx:${i*5-18}px;--retardo:${i*.045}s"/>`).join('')}
        </g>
      </svg>
    </section><div class="card auth">${html}</div></div>`;
}
function setMsg(id, texto, ok = false) {
  const p = document.getElementById(id); if (!p) return;
  p.textContent = texto; p.className = 'msg ' + (ok ? 'ok' : 'err');
}

function renderLogin(aviso = '') {
  tarjeta(`
    <h1>Inicia sesión</h1>
    <p class="sub">Usa tu correo corporativo de Vidusa.</p>
    <form id="f-login">
      <label>Correo <input type="email" id="l-correo" autocomplete="username" required placeholder="usuario@vidusa.com"></label>
      <label>Contraseña <input type="password" id="l-pass" autocomplete="current-password" required></label>
      <button class="primary" type="submit">Iniciar sesión</button>
      <p id="l-msg" class="msg err"></p>
    </form>
    <p class="links"><a href="#" id="a-reg">Crear cuenta</a> · <a href="#" id="a-olv">¿Olvidaste tu contraseña?</a></p>`);
  if (aviso) setMsg('l-msg', aviso);
  document.getElementById('a-reg').onclick = e => { e.preventDefault(); renderRegistro(); };
  document.getElementById('a-olv').onclick = e => { e.preventDefault(); renderOlvide(); };
  document.getElementById('f-login').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const r = await conBoton(btn, 'Entrando…', () => Auth.login(
      document.getElementById('l-correo').value.trim(), document.getElementById('l-pass').value));
    r.ok ? renderApp() : setMsg('l-msg', r.error);
  };
}

function renderRegistro() {
  tarjeta(`
    <h1>Crear cuenta</h1>
    <form id="f-reg">
      <label>Nombre completo <input id="r-nombre" autocomplete="name" required></label>
      <label>Correo @vidusa.com <input type="email" id="r-correo" autocomplete="username" required></label>
      <label>Puesto <select id="r-puesto" required>
        <option value="">Elige tu puesto</option>
        <option value="obra">Obra</option>
        <option value="dh">DH</option>
      </select></label>
      <label>Contraseña (mín. 8) <input type="password" id="r-pass" minlength="8" autocomplete="new-password" required></label>
      <button class="primary" type="submit">Registrarme</button>
      <p id="r-msg" class="msg err"></p>
    </form>
    <p class="links"><a href="#" id="a-log">Volver a iniciar sesión</a></p>`);
  document.getElementById('a-log').onclick = e => { e.preventDefault(); renderLogin(); };
  document.getElementById('f-reg').onsubmit = async e => {
    e.preventDefault();
    const correo = document.getElementById('r-correo').value.trim();
    if (!/@vidusa\.com$/i.test(correo)) return setMsg('r-msg', 'Solo se permiten cuentas con correo @vidusa.com.');
    const puesto = document.getElementById('r-puesto').value;
    if (!puesto) return setMsg('r-msg', 'Elige tu puesto.');
    const btn = e.target.querySelector('button');
    const r = await conBoton(btn, 'Enviando…', () => Auth.registrar(
      correo, document.getElementById('r-pass').value, document.getElementById('r-nombre').value.trim(), puesto));
    if (!r.ok) return setMsg('r-msg', r.error);
    if (r.requiereConfirmacion) {
      tarjeta(`<h1>Revisa tu correo</h1><p>Te enviamos un link para confirmar tu cuenta (revisa también spam).</p>
        <p class="links"><a href="#" id="a-log2">Volver</a></p>`);
      document.getElementById('a-log2').onclick = ev => { ev.preventDefault(); renderLogin(); };
    } else renderApp();
  };
}

function renderOlvide() {
  tarjeta(`
    <h1>Restablecer contraseña</h1>
    <form id="f-olv">
      <label>Correo <input type="email" id="o-correo" autocomplete="username" required></label>
      <button class="primary" type="submit">Enviar link</button>
      <p id="o-msg" class="msg err"></p>
    </form>
    <p class="links"><a href="#" id="a-log">Volver</a></p>`);
  document.getElementById('a-log').onclick = e => { e.preventDefault(); renderLogin(); };
  document.getElementById('f-olv').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const r = await conBoton(btn, 'Enviando…', () => Auth.solicitarRestablecerPassword(document.getElementById('o-correo').value.trim()));
    if (!r.ok && /Demasiados/.test(r.error)) return setMsg('o-msg', r.error);
    // Siempre el mismo mensaje exista o no la cuenta.
    tarjeta(`<h1>Revisa tu correo</h1><p>Si la cuenta existe, te enviamos un link para restablecer tu contraseña (revisa también spam).</p>
      <p class="links"><a href="#" id="a-log2">Volver</a></p>`);
    document.getElementById('a-log2').onclick = ev => { ev.preventDefault(); renderLogin(); };
  };
}

function renderNuevaPassword() {
  tarjeta(`
    <h1>Nueva contraseña</h1>
    <form id="f-np">
      <label>Nueva contraseña (mín. 8) <input type="password" id="n-pass" minlength="8" autocomplete="new-password" required></label>
      <button class="primary" type="submit">Guardar</button>
      <p id="n-msg" class="msg err"></p>
    </form>`);
  document.getElementById('f-np').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const r = await conBoton(btn, 'Guardando…', () => Auth.actualizarPassword(document.getElementById('n-pass').value));
    if (!r.ok) return setMsg('n-msg', r.error);
    marcarFlujoRecuperacion(false);
    await Auth.sincronizar();
    Auth.getSession() ? renderApp() : renderLogin();
  };
}

// ---------- Shell de la app ----------
// Puestos: Obra captura y descarga; DH da de alta a la gente y descarga para pagos; PMO todo.
// La base (supabase/roles_puestos.sql) aplica las mismas reglas: esto solo decide qué pestañas se ven.
const PUESTOS = { obra: 'Obra', dh: 'DH', pmo: 'PMO' };
const VISTAS = {
  captura:   { titulo: 'Captura',    fn: vistaCaptura,    roles: ['obra', 'pmo'] },
  descarga:  { titulo: 'Descargar',  fn: vistaDescarga,   roles: ['obra', 'dh', 'pmo'] },
  operadores:{ titulo: 'Operadores', fn: vistaOperadores, roles: ['dh', 'pmo'] },
  semanas:   { titulo: 'Semanas',    fn: vistaSemanas,    roles: ['pmo'] },
  festivos:  { titulo: 'Festivos',   fn: vistaFestivos,   roles: ['pmo'] },
  catalogos: { titulo: 'Catálogos',  fn: vistaCatalogos,  roles: ['pmo'] },
  analisis:  { titulo: 'Análisis',   fn: vistaAnalisis,   roles: ['dh', 'pmo'] },
  historico: { titulo: 'Histórico',  fn: vistaHistorico,  roles: ['pmo'] },
  usuarios:  { titulo: 'Usuarios',   fn: vistaUsuarios,   roles: ['pmo'] },
};
let vistaActual = 'captura';

function renderApp(vista) {
  const s = Auth.getSession(); if (!s) return renderLogin();
  if (vista) vistaActual = vista;
  const permitidas = Object.keys(VISTAS).filter(k => VISTAS[k].roles.includes(s.rol));
  if (!permitidas.length) {   // puesto viejo/desconocido (p. ej. 'admin' antes de correr roles_puestos.sql)
    tarjeta(`<h1>Sin acceso</h1><p>Tu cuenta no tiene un puesto válido (${esc(s.rol)}). Pide a un PMO que te asigne Obra, DH o PMO.</p>
      <p class="links"><a href="#" id="a-out">Salir</a></p>`);
    document.getElementById('a-out').onclick = async e => { e.preventDefault(); await Auth.logout(); renderLogin(); };
    return;
  }
  if (!permitidas.includes(vistaActual)) vistaActual = permitidas[0];   // DH arranca en Descargar
  const iconos = {
    captura:'M9 4H5v17h14V4h-4M9 2h6v5H9zM8 14l3 3 5-6',
    descarga:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    operadores:'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a8 7 0 0 1 16 0M19 5q6 4 0 7',
    semanas:'M3 5h18v16H3zM7 3v5m10-5v5M3 11h18',
    festivos:'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
    catalogos:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z',
    analisis:'M4 20V9m8 11V3m8 17v-7M2 21h20',
    historico:'M3 5v6h6M3 11a9 9 0 1 1 2 7M12 7v6l4 2',
    usuarios:'M12 2l9 4v6q0 6-9 10-9-4-9-10V6zM8 12l3 3 5-6'
  };
  const tabs = permitidas.map(k => `<button class="tab${k === vistaActual ? ' on' : ''}" data-v="${k}" aria-current="${k === vistaActual ? 'page' : 'false'}">
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${iconos[k]}"/></svg>${VISTAS[k].titulo}</button>`).join('');
  $app().innerHTML = `
    <header class="top">
      ${marca}<strong>Horas extras</strong>
      <nav aria-label="Secciones">${tabs}</nav>
      <span class="who">${esc(s.nombre || s.correo)} · ${esc(PUESTOS[s.rol] || s.rol)} <button id="b-out" class="link">Salir</button></span>
    </header>
    <div class="seccion"><h1>${vistaActual === 'captura' ? 'Captura diaria' : VISTAS[vistaActual].titulo}</h1><span>${fmtLarga(hoyIso())}</span></div>
    <main id="main"></main>`;
  document.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => renderApp(b.dataset.v));
  document.getElementById('b-out').onclick = async () => { await Auth.logout(); renderLogin(); };
  VISTAS[vistaActual].fn(document.getElementById('main'));
  // DH y PMO: el análisis se calcula en segundo plano al entrar, para que al abrir la pestaña ya esté
  if ((s.rol === 'dh' || s.rol === 'pmo') && !renderApp._precargado) {
    renderApp._precargado = true;
    datosAnalisis().catch(() => {}); cargarChart().catch(() => {});
  }
}

// ---------- Arranque ----------
const Router = {
  async init() {
    const q = new URLSearchParams(location.search);
    const tokenHash = q.get('token_hash'), tipo = q.get('type');
    if (tokenHash && (tipo === 'recovery' || tipo === 'signup')) {
      // Abrir el link NO lo gasta: los escáneres de correo lo abren solos. Se canjea solo con el clic en «Continuar».
      const esReset = tipo === 'recovery';
      tarjeta(`<h1>${esReset ? 'Restablece tu contraseña' : 'Confirma tu cuenta'}</h1>
        <p>${esReset ? 'Da clic en continuar para elegir tu contraseña nueva.' : 'Da clic en continuar para confirmar tu correo y entrar.'}</p>
        <button class="primary" id="b-cont">Continuar</button><p id="c-msg" class="msg err"></p>`);
      document.getElementById('b-cont').onclick = e => conBoton(e.target, 'Verificando…', async () => {
        if (esReset) marcarFlujoRecuperacion(true);
        const { error } = await supabaseClient.auth.verifyOtp({ token_hash: tokenHash, type: tipo });
        history.replaceState(null, '', location.pathname);
        if (error) { marcarFlujoRecuperacion(false); renderLogin(esReset ? MSG_RESET_EXPIRADO : MSG_CONFIRM_EXPIRADO); }
        else if (esReset) renderNuevaPassword();
        else { await Auth.sincronizar(); renderApp(); }
      });
      return;
    }
    if (enFlujoRecuperacion()) { renderNuevaPassword(); return; }

    const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (hash.get('type') === 'recovery') { marcarFlujoRecuperacion(true); renderNuevaPassword(); return; }
    if (hash.get('error')) {
      const d = (hash.get('error_description') || '').replace(/\+/g, ' ');
      renderLogin(/expired|invalid/.test(d) ? MSG_RESET_EXPIRADO : (d || 'El link ya no es válido.'));
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    await Auth.sincronizar();
    Auth.getSession() ? renderApp() : renderLogin();
  },
};
document.addEventListener('DOMContentLoaded', () => Router.init());

supabaseClient.auth.onAuthStateChange(async (event) => {
  if (event === 'PASSWORD_RECOVERY') { marcarFlujoRecuperacion(true); renderNuevaPassword(); return; }
  if (enFlujoRecuperacion() && event !== 'SIGNED_OUT') return;
  if (event === 'SIGNED_OUT') { marcarFlujoRecuperacion(false); sesionActual = null; memoAnalisis = null; renderApp._precargado = false; renderLogin(); }
});
