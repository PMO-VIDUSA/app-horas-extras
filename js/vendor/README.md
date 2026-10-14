# Librerías de terceros (fijadas)

Se sirven desde la propia app para no depender de un CDN en tiempo de ejecución ni de versiones flotantes.
Este README no se publica (`*.md` en `.vercelignore`).

| Archivo | Paquete y versión | Origen | sha256 |
|---|---|---|---|
| `supabase.umd.js` (103,398 B) | `@supabase/supabase-js` **2.39.8** | npm `package/dist/umd/supabase.js` (el mismo archivo auditado en Managment Time 2.0) | `d9ad425f7c3c1ae2e5dfdb37296f4eb26711155aa0ace5e26ba64bd62e9e9f48` |
| `xlsx.full.min.js` (951,904 B) | SheetJS **0.20.3** | `https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js` | `cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41` |

ExcelJS **4.4.0** se carga de cdnjs con SRI (`integrity` en `index.html`).

Por qué SheetJS 0.20.3 y no 0.18.5 (la de cdnjs/npm): la 0.18.5 tiene vulnerabilidades publicadas
(prototype pollution CVE-2023-30533 y ReDoS CVE-2024-22363) y la app lee Excel que suben DH y PMO.
SheetJS ya no publica versiones nuevas en npm/cdnjs; su CDN oficial es `cdn.sheetjs.com`.

Verificar: `sha256sum js/vendor/*.js` (PowerShell: `Get-FileHash js/vendor/*.js`). Si un hash no coincide y no hay
una actualización registrada aquí, tratar el cambio como sospechoso.

Actualizar: bajar el archivo nuevo del origen indicado, correr `node tests/reglas.test.mjs`, probar en la app
Operadores (importar Excel), Histórico y Descargar, y actualizar versión, tamaño, hash y fecha en esta tabla.
Última revisión: 2026-10-14.
