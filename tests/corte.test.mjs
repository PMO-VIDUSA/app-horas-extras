import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const fechas = ['2026-12-20', '2026-12-21', '2026-12-22'];
const registros = [
  { no_empleado: 1, fecha: fechas[0], asistencia: 'Si', hrs_extra: 3 },
  { no_empleado: 1, fecha: fechas[1], asistencia: null },
  { no_empleado: 1, fecha: fechas[2], asistencia: 'Si', hrs_dia: 10 },
  { no_empleado: 1, fecha: '2026-12-23', asistencia: 'Si', hrs_extra: 9 },
  { no_empleado: 2, fecha: fechas[1], asistencia: null },
];
let libro;
const consulta = {
  select() { return this; },
  in(campo, dias) { this.filas = registros.filter(r => dias.includes(r[campo])); return this; },
  order() { return this; },
};
const ctx = vm.createContext({
  supabaseClient: { from: () => consulta },
  leerTodo: fn => fn().filas,
  fmtCorta: d => d, fmtLarga: d => d, jornadaNormal: () => 8.5,
});
vm.runInContext(readFileSync(new URL('../js/descarga.js', import.meta.url), 'utf8'), ctx);
ctx.escribirLibro = (...args) => { libro = args; };
await ctx.generarExcelSemana('2651', fechas, [fechas[2], '2026-12-24']);
const [, filas, festivos] = libro;
assert.equal(filas[0].extras, 3);
assert.equal(filas[0].faltas, fechas[1]);
assert.equal(filas[1].faltas, fechas[1]);
assert.equal(filas[1].dias, 0);
assert.equal(festivos.length, 1);
assert.equal(festivos[0].extra, 1.5);
console.log('Corte especial, faltas y festivo OK');
