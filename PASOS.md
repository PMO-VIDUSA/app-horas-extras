# Puesta en marcha — Horas Extras Operadores

## 1. Supabase (proyecto nuevo)
1. supabase.com → New project. Anota la URL y la *publishable key* (Project Settings → API).
2. SQL Editor → correr en este orden: `supabase/schema.sql`, `supabase/seed_semanas.sql`, `supabase/seed_catalogos.sql`.
   En un proyecto que ya existía, correr además `supabase/roles_puestos.sql` y `supabase/jornada_fin_de_semana.sql`
   (jornada L-V 8.5 h, sábado 5.5 h, domingo todo extra).
3. Pegar URL y key en `config.js`. Cambiar `TU-PROJECT-REF` en `vercel.json` (connect-src) por el mismo project ref.

## 2. Correos (login / registro / reset) — skill auth-supabase-resend
Authentication → SMTP Settings: `smtp.resend.com`, puerto 465, usuario `resend`, password = API key de Resend (dominio verificado).
Authentication → Email Templates: pegar `confirm-signup.html` y `reset-password.html` de
`~/.claude/skills/auth-supabase-resend/assets/email-templates/`.
Authentication → URL Configuration: Site URL `https://TU-APP.vercel.app` (sin `/**`); Redirect URLs `https://TU-APP.vercel.app/**`.
Authentication → Providers → Email: Confirm email activado.

## 3. Vercel
Subir esta carpeta (sin build). Es HTML/JS estático; `vercel.json` ya trae CSP y no-cache.

## 4. Primer uso
1. Registrarte en la app con tu correo @vidusa.com y confirmar.
2. En Supabase SQL Editor: correr `supabase/roles_puestos.sql` (puestos Obra / DH / PMO). Al registrarse cada quien elige su puesto; si hace falta corregirlo:
   `update public.profiles set rol = 'pmo' where correo = 'tu.correo@vidusa.com';`
   Desde ahí, los demás puestos se asignan en la pestaña **Usuarios** (solo PMO).
3. Pestaña **Operadores** → importar `operadores_inicial.xlsx` (o tu Excel maestro).
4. Pestaña **Festivos** → agregar los festivos del año.
5. Listo: Captura → elegir semana (se generan solos los 7 días de todo el personal activo).

Las semanas de 2027 en adelante se pegan en la pestaña **Semanas**.
