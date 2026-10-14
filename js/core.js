// ---------- Cliente Supabase (storage resistente a SecurityError) ----------
const storageSeguro = {
  getItem(k) { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem(k, v) { try { window.localStorage.setItem(k, v); } catch {} },
  removeItem(k) { try { window.localStorage.removeItem(k); } catch {} },
};
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storage: storageSeguro },
});

// ---------- Auth ----------
let sesionActual = null; // { id, correo, nombre, rol } | null

async function cargarPerfilEnCache(userId) {
  const { data, error } = await supabaseClient
    .from('profiles').select('correo, nombre, rol').eq('id', userId).single();
  sesionActual = (error || !data) ? null : { id: userId, ...data };
}

function traducirErrorAuth(error) {
  const msg = error?.message || '';
  if (msg.includes('Invalid login credentials')) return 'Correo o contraseña incorrectos.';
  if (msg.includes('already registered'))
    return 'No se pudo crear la cuenta con esos datos. Si ya tienes una, usa "¿Olvidaste tu contraseña?".';
  if (msg.includes('@vidusa.com')) return 'Solo se permiten cuentas con correo @vidusa.com.';
  if (msg.toLowerCase().includes('password should be')) return 'La contraseña es muy corta.';
  if (msg.includes('rate limit')) return 'Demasiados intentos. Espera unos minutos.';
  if (msg.includes('Email not confirmed')) return 'Falta confirmar tu correo. Revisa tu bandeja (y spam).';
  return msg || 'Ocurrió un error, intenta de nuevo.';
}

const Auth = {
  async login(correo, password) {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email: correo, password });
    if (error) return { ok: false, error: traducirErrorAuth(error) };
    await cargarPerfilEnCache(data.user.id);
    if (!sesionActual) return { ok: false, error: 'No se encontró tu perfil. Contacta al Admin.' };
    return { ok: true, session: sesionActual };
  },
  // puesto: obra | dh | pmo, lo elige quien se registra; el trigger manejar_nuevo_usuario lo valida.
  async registrar(correo, password, nombre, puesto) {
    const { data, error } = await supabaseClient.auth.signUp({
      email: correo, password,
      options: { data: { nombre, puesto }, emailRedirectTo: window.location.origin + window.location.pathname },
    });
    if (error) return { ok: false, error: traducirErrorAuth(error) };
    if (data.session) { await cargarPerfilEnCache(data.user.id); return { ok: true, session: sesionActual }; }
    return { ok: true, session: null, requiereConfirmacion: true };
  },
  async solicitarRestablecerPassword(correo) {
    const { error } = await supabaseClient.auth.resetPasswordForEmail(correo, {
      redirectTo: window.location.origin + window.location.pathname,
    });
    if (error) return { ok: false, error: traducirErrorAuth(error) };
    return { ok: true };
  },
  async actualizarPassword(nueva) {
    const { error } = await supabaseClient.auth.updateUser({ password: nueva });
    return error ? { ok: false, error: traducirErrorAuth(error) } : { ok: true };
  },
  async logout() { await supabaseClient.auth.signOut(); sesionActual = null; },
  getSession() { return sesionActual; },
  async sincronizar() {
    const { data } = await supabaseClient.auth.getSession();
    if (data.session) await cargarPerfilEnCache(data.session.user.id); else sesionActual = null;
    return sesionActual;
  },
};

// ---------- Utilidades ----------
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
// Las fechas viajan como 'YYYY-MM-DD' (texto) para evitar problemas de zona horaria.
function fechaObj(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function isoDe(dt) { return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; }
function sumaDias(iso, n) { const d = fechaObj(iso); d.setDate(d.getDate() + n); return isoDe(d); }
function fmtCorta(iso) { const d = fechaObj(iso); return `${String(d.getDate()).padStart(2, '0')}-${MESES[d.getMonth()]}`; }
function fmtLarga(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }
function diaSemana(iso) { return DIAS[fechaObj(iso).getDay()]; }
function hoyIso() { return isoDe(new Date()); }
// Semana Vidusa (jueves a miercoles), igual que public.semana_vidusa / semana_cerrada en la base.
function inicioSemanaVidusa(iso) { const d = fechaObj(iso); return sumaDias(iso, -(((d.getDay() || 7) - 4 + 7) % 7)); }
function semanaVidusa(iso) {
  const ini = inicioSemanaVidusa(iso), y = fechaObj(sumaDias(ini, 6)).getFullYear();
  const n = Math.round((fechaObj(ini) - fechaObj(inicioSemanaVidusa(`${y}-01-01`))) / 864e5 / 7) + 1;
  return String(y % 100).padStart(2, '0') + String(n).padStart(2, '0');
}
// Cierre: jueves siguiente a las 12:00. La base aplica la regla de verdad (hora de Monterrey); esto solo avisa.
function semanaCerrada(iso) {
  const [y, m, d] = sumaDias(inicioSemanaVidusa(iso), 7).split('-').map(Number);
  return new Date() >= new Date(y, m - 1, d, 12, 0);
}
// Jornada normal del dia (igual que public.jornada_normal en la base): L-V 8.5 h, sabado 5.5 h, domingo 0 h.
function jornadaNormal(iso) { const d = fechaObj(iso).getDay(); return d === 6 ? 5.5 : d === 0 ? 0 : 8.5; }
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

// Lee todas las filas de una consulta (PostgREST corta en 1000).
async function leerTodo(armarConsulta) {
  const out = []; const paso = 1000;
  for (let desde = 0; ; desde += paso) {
    const { data, error } = await armarConsulta().range(desde, desde + paso - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < paso) break;
  }
  return out;
}

async function cargarSemanas() {
  const filas = await leerTodo(() => supabaseClient.from('semanas').select('fecha, semana').order('fecha'));
  const mapa = new Map(); // semana -> [fechas]
  for (const f of filas) { if (!mapa.has(f.semana)) mapa.set(f.semana, []); mapa.get(f.semana).push(f.fecha); }
  return mapa;
}
function semanaDeHoy(mapa) {
  const h = hoyIso();
  for (const [s, fechas] of mapa) if (fechas.includes(h)) return s;
  return [...mapa.keys()].pop() || '';
}
function opcionesSemana(mapa, sel) {
  return [...mapa.keys()].reverse().map(s => {
    const f = mapa.get(s);
    return `<option value="${esc(s)}"${s === sel ? ' selected' : ''}>${esc(s)}  (${fmtCorta(f[0])} → ${fmtCorta(f[f.length - 1])})</option>`;
  }).join('');
}

function toast(msg, tipo = 'ok') {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = 'show ' + tipo;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = ''; }, 3500);
}

async function conBoton(btn, textoMientras, fn) {
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = textoMientras;
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = original; }
}
