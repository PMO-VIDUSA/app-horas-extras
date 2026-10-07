// ---------- Flujo de recuperación (bandera en sessionStorage) ----------
function enFlujoRecuperacion() { try { return sessionStorage.getItem('flujo_recuperacion') === '1'; } catch { return false; } }
function marcarFlujoRecuperacion(on) {
  try { on ? sessionStorage.setItem('flujo_recuperacion', '1') : sessionStorage.removeItem('flujo_recuperacion'); } catch {}
}
const MSG_RESET_EXPIRADO = 'Ese link para restablecer tu contraseña ya expiró o ya se usó. Pide uno nuevo con "¿Olvidaste tu contraseña?".';
const MSG_CONFIRM_EXPIRADO = 'Ese link de confirmación ya expiró o ya se usó. Si ya confirmaste antes, solo inicia sesión.';

const $app = () => document.getElementById('app');

// ---------- Vistas de acceso ----------
function tarjeta(html) { $app().innerHTML = `<div class="auth-wrap"><div class="card auth">${html}</div></div>`; }
function setMsg(id, texto, ok = false) {
  const p = document.getElementById(id); if (!p) return;
  p.textContent = texto; p.className = 'msg ' + (ok ? 'ok' : 'err');
}

function renderLogin(aviso = '') {
  tarjeta(`
    <h1>Horas Extras Operadores</h1>
    <p class="sub">Inicia sesión con tu correo @vidusa.com</p>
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
    const btn = e.target.querySelector('button');
    const r = await conBoton(btn, 'Enviando…', () => Auth.registrar(
      correo, document.getElementById('r-pass').value, document.getElementById('r-nombre').value.trim()));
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
const VISTAS = {
  captura:   { titulo: 'Captura',       fn: vistaCaptura },
  descarga:  { titulo: 'Descargar',     fn: vistaDescarga },
  operadores:{ titulo: 'Operadores',    fn: vistaOperadores, admin: true },
  semanas:   { titulo: 'Semanas',       fn: vistaSemanas, admin: true },
  festivos:  { titulo: 'Festivos',      fn: vistaFestivos, admin: true },
  catalogos: { titulo: 'Catálogos',     fn: vistaCatalogos, admin: true },
  usuarios:  { titulo: 'Usuarios',      fn: vistaUsuarios, admin: true },
};
let vistaActual = 'captura';

function renderApp(vista) {
  const s = Auth.getSession(); if (!s) return renderLogin();
  if (vista) vistaActual = vista;
  if (VISTAS[vistaActual]?.admin && s.rol !== 'admin') vistaActual = 'captura';
  const tabs = Object.entries(VISTAS).filter(([, v]) => !v.admin || s.rol === 'admin')
    .map(([k, v]) => `<button class="tab${k === vistaActual ? ' on' : ''}" data-v="${k}">${v.titulo}</button>`).join('');
  $app().innerHTML = `
    <header class="top">
      <strong>Horas Extras Operadores</strong>
      <nav>${tabs}</nav>
      <span class="who">${esc(s.nombre || s.correo)} · ${esc(s.rol)} <button id="b-out" class="link">Salir</button></span>
    </header>
    <main id="main"></main>`;
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => renderApp(b.dataset.v));
  document.getElementById('b-out').onclick = async () => { await Auth.logout(); renderLogin(); };
  VISTAS[vistaActual].fn(document.getElementById('main'));
}

// ---------- Arranque ----------
const Router = {
  async init() {
    const q = new URLSearchParams(location.search);
    const tokenHash = q.get('token_hash'), tipo = q.get('type');
    if (tokenHash && (tipo === 'recovery' || tipo === 'signup')) {
      const esReset = tipo === 'recovery';
      if (esReset) marcarFlujoRecuperacion(true);
      const { error } = await supabaseClient.auth.verifyOtp({ token_hash: tokenHash, type: tipo });
      history.replaceState(null, '', location.pathname);
      if (error) { marcarFlujoRecuperacion(false); renderLogin(esReset ? MSG_RESET_EXPIRADO : MSG_CONFIRM_EXPIRADO); }
      else if (esReset) renderNuevaPassword();
      else { await Auth.sincronizar(); renderApp(); }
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
  if (event === 'SIGNED_OUT') { marcarFlujoRecuperacion(false); sesionActual = null; renderLogin(); }
});
