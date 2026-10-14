// node tests/reglas.test.mjs — reglas de negocio que no deben romperse:
// semana Vidusa (jueves a miércoles), jornada por día, y la corrección de fechas del histórico (día/mes invertidos).
// La app son scripts clásicos (sin módulos): se cargan en un contexto aislado con stubs de lo que piden al arrancar.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const raiz = new URL('..', import.meta.url);
const leer = f => readFileSync(new URL(f, raiz), 'utf8');
const ctx = vm.createContext({ console, Date, Math, Number, String, Object, Array, Map, Set, JSON, parseInt, parseFloat, isNaN, Intl });
vm.runInContext(leer('js/vendor/xlsx.full.min.js'), ctx);   // define XLSX en el contexto
const codigo = [
  "const SUPABASE_URL = 'https://x.supabase.co', SUPABASE_ANON_KEY = 'x';",
  "const supabase = { createClient: () => ({ auth: {} }) };",
  leer('js/core.js'), leer('js/admin.js'), leer('js/historico.js'),
  '({ semanaVidusa, inicioSemanaVidusa, jornadaNormal, fechaCorregida, horaCelda })',
].join('\n');
const { semanaVidusa, inicioSemanaVidusa, jornadaNormal, fechaCorregida, horaCelda } = vm.runInContext(codigo, ctx);

// ---- semana Vidusa: semana 1 = la de jueves a miércoles que contiene el 1 de enero ----
for (const [f, s] of [['2025-11-20', '2548'], ['2025-12-11', '2551'], ['2025-12-31', '2553'], ['2026-01-01', '2601'],
  ['2026-01-07', '2601'], ['2026-10-07', '2640'], ['2026-10-08', '2641'], ['2026-10-13', '2641'], ['2026-12-30', '2652'], ['2026-12-31', '2701']])
  assert.equal(semanaVidusa(f), s, `semana de ${f}`);
assert.equal(inicioSemanaVidusa('2026-10-13'), '2026-10-08', 'la semana empieza en jueves');
assert.equal(inicioSemanaVidusa('2026-10-08'), '2026-10-08');

// ---- jornada normal: L-V 8.5, sábado 5.5, domingo 0 (todo extra) ----
assert.equal(jornadaNormal('2026-10-12'), 8.5, 'lunes');
assert.equal(jornadaNormal('2026-10-16'), 8.5, 'viernes');
assert.equal(jornadaNormal('2026-10-17'), 5.5, 'sábado');
assert.equal(jornadaNormal('2026-10-18'), 0, 'domingo');

// ---- histórico: fechas con día y mes invertidos se corrigen con la semana ----
assert.deepEqual({ ...fechaCorregida('10/01/2026', 2640) }, { iso: '2026-10-01', corregida: true }, 'texto invertido');
assert.deepEqual({ ...fechaCorregida('13/04/2026', 2615) }, { iso: '2026-04-13', corregida: false }, 'texto correcto');
const serie = d => (Date.UTC(...d) - Date.UTC(1899, 11, 30)) / 864e5;   // número de serie de Excel
assert.equal(fechaCorregida(serie([2026, 0, 10]), 2640).iso, '2026-10-01', 'serie Excel invertida (10-ene -> 1-oct)');
assert.equal(fechaCorregida(serie([2026, 8, 24]), 2639).iso, '2026-09-24', 'serie Excel correcta');
assert.equal(fechaCorregida('24/09/2027', 2639).iso, '2026-09-24', 'año equivocado: manda la semana');
assert.equal(fechaCorregida('10/01/2026', null), null, 'sin semana no se adivina');
assert.equal(horaCelda(1 / 3), '08:00');
assert.equal(horaCelda(0.729166667), '17:30');
assert.equal(horaCelda('7:45'), '07:45');

console.log('reglas: OK');
