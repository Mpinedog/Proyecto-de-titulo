# Piloto con los datos nuevos (06-nov-2026)

Scripts del primer piloto con las pruebas que llegaron el 6-nov: Álgebra Lineal 2026-20 (Pruebas 1 y 2, un PDF por alumno y por pregunta) y EDO 2026-20 (Prueba 1, fotos JPG). Las correcciones se hicieron en la **corrección rápida** de la app (`/admin/correccion-rapida`, base local), con el mismo pipeline de producción; estos scripts preparan los archivos y leen los resultados.

**Sin datos.** Los exámenes, los PDF armados y `notas_humanas.csv` quedan en `SA/Pruebas/armados/`, fuera del repo: llevan nombre y RUT (en el nombre del archivo y en la planilla). Los scripts no contienen nombres ni RUT; los identificadores de sesión de `comparar.cjs` y `contam.cjs` son de la base local.

Requieren `sharp`, `xlsx` y `@prisma/client` del `package.json` de `sa/` (los cargan con `createRequire`) y `pdfunite`/`pdftoppm` (Poppler) en el PATH. Las rutas absolutas son las del equipo donde se corrieron.

## Orden

| Paso | Script | Qué hace |
|---|---|---|
| 1 | `armar.cjs` | Arma un PDF por alumno. EDO: junta las fotos de cada RUT (incluidas las «(n)», que son páginas de otra pregunta) en un PDF. También une AL por nombre de archivo, pero esa parte la reemplaza el paso 2 |
| 2 | `armar_al.cjs <carpeta temporal>` | AL: empareja cada archivo con la lista de la planilla (similitud de nombres, con margen), une P1+P2+P3 por alumno y escribe `armados/notas_humanas.csv` (nota por pregunta original y recorregida; EDO desde su planilla) y `dudosos_AL_Prueba{1,2}.json` (emparejamientos inseguros, para revisar a mano) |
| 3 | — | Muestra del piloto: 10 alumnos de AL Prueba 1 y 10 de EDO en `armados/piloto/` con `seleccion.json` (sus filas de `notas_humanas.csv`). La selección se hizo a mano en la sesión; el criterio no quedó en un script |
| 4 | corrección rápida | Sesiones «Piloto AL 2026-20 Prueba 1» (dos pasos) y «Piloto EDO 2026-20 Prueba 1» (un paso), con la ruta de la tabla de ruteo |
| 5 | `comparar.cjs [AL=<sesión> EDO=<sesión>]` | Cruza la última corrida de cada examen con la nota humana: error y sesgo por pregunta (puntos sobre 6) y de la nota, preguntas idénticas, coincidencia de aprobación, costo y tiempo |
| 6 | `contam.cjs [<sesión>...]` | Busca en la corrección y en la transcripción señales de que la IA leyó la nota del corrector («coincide con el corrector», «x/6», «en rojo»…) |
| 7 | `color.cjs <carpeta de páginas JPG>` | Diagnóstico: proporción de tinta roja y azul por página, para ver si el borrado por color sirve (falla en las hojas escaneadas en gris) |
| 8 | `limpiar.cjs <carpeta de trabajo>` | Borra la tinta del corrector (tono ≥ 280° o < 25°, con dilatación de 2 px, sin tocar la tinta azul) y rearma los PDF en `armados/piloto_limpio/`. AL lee las páginas rasterizadas en `<carpeta>/raster/AL/<archivo>-<página>.jpg` (`pdftoppm -jpeg`); EDO, las fotos originales. Deja una imagen antes/después en la carpeta de trabajo |
| 9 | corrección rápida + pasos 5 y 6 | Sesiones «Piloto limpio …» y su comparación |

Resultados (06-nov-2026, también en `docs/TODO_DESARROLLO_ExamAI.md` → "Datos nuevos"):

- **EDO, borrado completo.** Error de nota 0,50 (sesgo +0,40), error por pregunta 0,63 y 0,39 de 6 puntos, aprobación coincide 7/10. Ninguna corrección cita al corrector. Es la línea base honesta de EDO.
- **AL, borrado parcial.** Las hojas en gris conservan la nota del corrector, así que el resultado (error 0,31, aprobación 10/10) no vale como validación.
