# 08-nov-2026: muestra de validación, al azar por sección y con semilla fija.
#
#   - Álgebra Lineal 2026-20, Prueba 1: 15 exámenes por sección (4 secciones = 60).
#     Se excluyen los 10 del piloto y los que no tienen las 3 preguntas.
#   - EDO 2026-20, Prueba 1: todos los que tienen nota humana y no estuvieron en el
#     piloto (57; no alcanzan para 60).
#   - Repeticiones: 10 de AL y 10 de EDO, al azar dentro de la muestra, se corrigen
#     dos veces más para medir la consistencia.
#
# Uso: python seleccionar.py <SA/Pruebas/armados> [semilla]
# Escribe <armados>/validacion/seleccion.json y copia los PDF a
# <armados>/validacion/{AL,EDO}_crudo/. Todo eso queda fuera del repo: los nombres
# de archivo y notas_humanas.csv llevan nombre y RUT. Este script no imprime nombres.
import csv, json, os, random, shutil, sys
from collections import defaultdict

ARM = sys.argv[1]
SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 20261108
PER_SECTION, REPEAT_N = 15, 10
rows = list(csv.DictReader(open(os.path.join(ARM, 'notas_humanas.csv'), encoding='utf-8-sig'), delimiter=';'))
pilot = json.load(open(os.path.join(ARM, 'piloto', 'seleccion.json'), encoding='utf-8'))
pilot_files = {os.path.basename(r['archivo']) for k in pilot for r in pilot[k]}
rng = random.Random(SEED)

al = [r for r in rows if r['prueba'] == 'AL1' and r['preguntas'] == 'P1+P2+P3' and r['recorr_final'] and os.path.basename(r['archivo']) not in pilot_files]
by_sec = defaultdict(list)
for r in al: by_sec[r['seccion']].append(r)
al_sel = []
for sec in sorted(by_sec):
    pool = sorted(by_sec[sec], key=lambda r: r['archivo'])
    al_sel += rng.sample(pool, PER_SECTION)
edo_sel = sorted((r for r in rows if r['prueba'] == 'EDO1' and r['nota_final'] and os.path.basename(r['archivo']) not in pilot_files), key=lambda r: r['archivo'])
rep_al = rng.sample(sorted(os.path.basename(r['archivo']) for r in al_sel), REPEAT_N)
rep_edo = rng.sample(sorted(os.path.basename(r['archivo']) for r in edo_sel), REPEAT_N)

out = os.path.join(ARM, 'validacion')
for k, sel in (('AL', al_sel), ('EDO', edo_sel)):
    d = os.path.join(out, f'{k}_crudo'); os.makedirs(d, exist_ok=True)
    for r in sel: shutil.copy(os.path.join(ARM, r['archivo']), d)
json.dump({'semilla': SEED, 'AL': al_sel, 'EDO': edo_sel, 'repetir': {'AL': rep_al, 'EDO': rep_edo}},
          open(os.path.join(out, 'seleccion.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

grade = lambda r, col: float(r[col].replace(',', '.'))
for k, sel, col in (('AL', al_sel, 'recorr_final'), ('EDO', edo_sel, 'nota_final')):
    g = [grade(r, col) for r in sel]
    secs = defaultdict(int)
    for r in sel: secs[r['seccion'] or '—'] += 1
    print(f'{k}: {len(sel)} exámenes, {len(secs)} secciones ({", ".join(str(v) for v in secs.values())}); '
          f'aprueban {sum(x >= 3.95 for x in g)}, nota entre 3,5 y 4,5: {sum(3.5 <= x <= 4.5 for x in g)}; repeticiones: {REPEAT_N}')
