# 07-nov-2026: rango de aprobación dudosa (acuerdo de la reunión del 4-nov).
#
# En vez de un corte fijo en 4,0, las correcciones cuya nota IA cae en un rango
# alrededor del corte se marcan para que el profesor las revise. Este script
# mide, con las corridas ya hechas (8 exámenes de Álgebra Lineal, un corrector):
#   - cuántas correcciones quedan marcadas (carga de revisión),
#   - cuántos errores de aprobado/reprobado (IA ≠ humano) caen dentro del rango
#     y por lo tanto los ve el profesor, y cuántos quedan fuera (los riesgosos),
#   - el acuerdo en las que no se marcan (las que se aceptarían sin revisar).
# Mismas definiciones que exportar.py: nota = 1 + total / 2 (escala del curso,
# 12 puntos), aprueba con nota ≥ 3,95 (se redondea a 4,0). Sin nombres ni RUT.
#
# Uso: python rango_dudoso.py <correcciones.csv> <humano.csv> [etiqueta=bench.json ...] [--md salida.md]
#   correcciones.csv y humano.csv: Memoria/Datos validacion 2026-10/datos/ (fuera del repo)
#   bench.json: resultados de bench_alto.tmp.test.ts (Memoria/Datos validacion 2026-11/<config>/)
import csv, json, sys
from collections import defaultdict

BANDS = [(3.5, 4.5), (3.75, 4.25), (3.0, 5.0)]
MAIN_BAND = BANDS[0]
PASS = 3.95

args = [a for a in sys.argv[1:]]
md_out = None
if '--md' in args:
    i = args.index('--md'); md_out = args[i + 1]; del args[i:i + 2]
corr_csv, hum_csv, extra = args[0], args[1], args[2:]

grade = lambda total: round(1 + total / 2, 2)
passes = lambda g: g >= PASS
HUM = {r['examen']: grade(float(r['total_puntos'])) for r in csv.DictReader(open(hum_csv, encoding='utf-8-sig'))}
CODES = sorted(HUM)

# config -> corrida -> examen -> nota IA
runs = defaultdict(lambda: defaultdict(dict))
labels = {}
for r in csv.DictReader(open(corr_csv, encoding='utf-8-sig')):
    runs[r['config']][r['corrida']][r['examen']] = grade(float(r['total']))
    labels[r['config']] = r['etiqueta']
for spec in extra:
    label, path = spec.split('=', 1)
    d = json.load(open(path, encoding='utf-8'))
    key = f'nov:{label}'
    labels[key] = label
    for k, exams in d['runs'].items():
        for code, scores in (exams or {}).items():
            runs[key][k][code] = grade(sum(scores.values()))


def kappa(a, b):
    n = len(a)
    if n == 0: return float('nan')
    po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in (True, False))
    return (po - pe) / (1 - pe) if pe < 1 else float('nan')


def analyze(config, band):
    lo, hi = band
    pairs = []  # (examen, corrida, nota IA, nota humana)
    for k, exams in runs[config].items():
        if len(exams) < len(CODES): continue  # solo corridas completas
        pairs += [(c, k, exams[c], HUM[c]) for c in CODES]
    if not pairs: return None
    flagged = [p for p in pairs if lo <= p[2] <= hi]
    errors = [p for p in pairs if passes(p[2]) != passes(p[3])]
    caught = [p for p in errors if lo <= p[2] <= hi]
    rest = [p for p in pairs if not (lo <= p[2] <= hi)]
    ai_all = [passes(p[2]) for p in pairs]; hu_all = [passes(p[3]) for p in pairs]
    ai_rest = [passes(p[2]) for p in rest]; hu_rest = [passes(p[3]) for p in rest]
    return dict(
        corridas=len({p[1] for p in pairs}), correcciones=len(pairs),
        marcadas=len(flagged), pct_marcadas=100 * len(flagged) / len(pairs),
        errores=len(errors), capturados=len(caught), no_capturados=len(errors) - len(caught),
        # Fuera del rango: la IA aprueba a quien el humano reprueba / al revés.
        falso_aprobado_fuera=sum(passes(p[2]) and not passes(p[3]) for p in errors if p not in caught),
        falso_reprobado_fuera=sum(passes(p[3]) and not passes(p[2]) for p in errors if p not in caught),
        detalle_no_capturados=[f'{p[0]}: IA {p[2]:.2f} / humano {p[3]:.2f}' for p in errors if p not in caught],
        kappa_todas=kappa(ai_all, hu_all),
        acuerdo_sin_marcar=100 * sum(x == y for x, y in zip(ai_rest, hu_rest)) / len(rest) if rest else float('nan'),
    )


lo, hi = MAIN_BAND
hum_in = [c for c in CODES if lo <= HUM[c] <= hi]
lines = []
P = lines.append
P(f'# Rango de aprobación dudosa ({lo:.2f}–{hi:.2f}) — 8 exámenes de Álgebra Lineal\n')
P(f'Notas del corrector humano: {", ".join(f"{c} {HUM[c]:.2f}" for c in CODES)}.')
P(f'**{len(hum_in)} de {len(CODES)} exámenes** tienen nota humana dentro del rango ({", ".join(hum_in)}): la muestra está concentrada en el corte.\n')

order = sorted((c for c in runs if analyze(c, MAIN_BAND)), key=lambda c: analyze(c, MAIN_BAND)['no_capturados'] / analyze(c, MAIN_BAND)['correcciones'])
P('| Configuración | Corridas | Correcciones | Marcadas | Errores de aprobación | Los ve el profesor | Quedan fuera (aprueba de más / reprueba de más) | Acuerdo en las no marcadas | Kappa (todas) |')
P('|---|---|---|---|---|---|---|---|---|')
for c in order:
    m = analyze(c, MAIN_BAND)
    P(f"| {labels[c]} | {m['corridas']} | {m['correcciones']} | {m['marcadas']} ({m['pct_marcadas']:.0f} %) | {m['errores']} | {m['capturados']} | {m['no_capturados']} ({m['falso_aprobado_fuera']} / {m['falso_reprobado_fuera']}) | {m['acuerdo_sin_marcar']:.0f} % | {m['kappa_todas']:.2f} |")

P('\n## Errores que quedan fuera del rango\n')
for c in order:
    m = analyze(c, MAIN_BAND)
    if m['detalle_no_capturados']: P(f"- {labels[c]}: {'; '.join(m['detalle_no_capturados'])}")

P('\n## Sensibilidad al ancho del rango (configuraciones con 3 o más corridas completas)\n')
P('| Configuración | Rango | Marcadas | Errores de aprobación | Los ve el profesor | Quedan fuera |')
P('|---|---|---|---|---|---|')
for c in [c for c in order if analyze(c, MAIN_BAND)['corridas'] >= 3]:
    for band in BANDS:
        m = analyze(c, band)
        P(f"| {labels[c]} | {band[0]:.2f}–{band[1]:.2f} | {m['marcadas']}/{m['correcciones']} ({m['pct_marcadas']:.0f} %) | {m['errores']} | {m['capturados']} | {m['no_capturados']} |")

text = '\n'.join(lines) + '\n'
print(text)
if md_out:
    open(md_out, 'w', encoding='utf-8').write(text)
