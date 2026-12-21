# Horas Extras Operadores

Captura diaria de horas de los operadores de maquinaria, descarga del Excel semanal para pago y análisis de
quién genera tiempo extra. Objetivo principal: **que nadie sume horas que no trabajó**.

App: https://app-horas-extras-three.vercel.app · Stack: HTML/JS sin build + Supabase (Auth, Postgres, RLS) + Vercel + Resend.

## Puestos
| Puesto | Puede |
|---|---|
| **Obra** | Capturar horas y descargar el Excel |
| **DH** | Cargar el personal de cada semana (Operadores), descargar para pagos (marcando festivos) y ver Análisis |
| **PMO** | Todo: semanas, festivos, catálogos, usuarios, histórico y análisis; corregir semanas cerradas |

Cada usuario elige Obra o DH al registrarse (solo correos @vidusa.com, confirmados por correo). Un PMO lo puede cambiar en Usuarios.
Las mismas reglas viven en la base (RLS y triggers): no dependen de la pantalla.

## Reglas de horas (en la base)
- Semana Vidusa: **jueves a miércoles**; semana 1 = la que contiene el 1 de enero (etiqueta `YYWW`, p. ej. 2641).
- Jornada normal: **L-V 8.5 h, sábado 5.5 h, domingo 0** (todo es extra). Extra = lo que pase de la jornada.
- **Candados**: no se captura un día que no ha llegado; la semana **cierra el jueves siguiente a las 12:00** (Monterrey)
  y después solo PMO la modifica; fin después de inicio; máximo 16 h por día.
- **Bitácora**: todo cambio de asistencia/horario/frente/residente queda registrado (quién, cuándo, antes y después).
- Festivo: DH lo marca al descargar; la hoja DIA FESTIVO separa jornada normal y extra.

## Base de datos (Supabase > SQL Editor, en orden)
1. `supabase/schema.sql`, `supabase/seed_semanas.sql`, `supabase/seed_catalogos.sql` (proyecto nuevo)
2. `supabase/roles_puestos.sql` — puestos Obra/DH/PMO
3. `supabase/jornada_fin_de_semana.sql` — jornada por día
4. `supabase/integridad.sql` — candados y bitácora
5. `supabase/historico_analisis.sql` — histórico y vistas del análisis
6. `supabase/analisis_detalle.sql` — día de la semana y hora de salida
7. `supabase/personal_semana.sql` — personal por semana (Captura solo muestra a quien DH cargó esa semana)
8. `supabase/analisis_rapido.sql` — el Análisis en una sola llamada (rápido)

9. `supabase/edicion.sql` — bloqueo de captura por operador

Para actualizar una instalación existente con personal semanal, ejecutar únicamente `supabase/edicion.sql`, que incluye el ajuste de registro. Ejecutar el archivo completo de roles requiere volver a aplicar `personal_semana.sql`, que redefine `generar_semana`. Revisar los PMO existentes en Usuarios.

En Captura, Editar reserva al operador en todos los días hasta pulsar Terminar, cambiar de operador o día, o dejar de renovar la reserva. Caduca 90 segundos después de la última renovación. La copia del día anterior omite filas reservadas o modificadas.

En Descargar, DH y PMO pueden elegir Semana especial y marcar fechas del calendario, incluso de otra semana. Solo afecta al archivo generado. El calendario, la hora de cierre y el personal de cada semana permanecen iguales.

Todos son idempotentes (se pueden volver a correr). Auth/correo: ver `PASOS.md`.

## Histórico y análisis
PMO > **Histórico**: seleccionar uno o varios libros «T.E OPERADORES DE MAQUINARIA» (hoja «T.E OP»). Cada libro trae todo
el historial: con el más reciente basta. Corrige las fechas con día/mes invertidos usando la columna Semana, deja una fila
por operador y día (gana el libro más reciente) y guarda las horas como se pagaron.
**Análisis** (DH y PMO) junta el histórico con lo capturado en la app (si un día está en ambos, gana la app).

## Desarrollo
- Sin build: abrir con cualquier servidor estático. Librerías fijadas en `js/vendor/` (ver su README).
- Tests: `node tests/reglas.test.mjs` (también corren en GitHub Actions en cada push).
- No se publica: `supabase/`, `tests/`, `.github/`, `*.md`, `*.xlsx` (`.vercelignore`).
