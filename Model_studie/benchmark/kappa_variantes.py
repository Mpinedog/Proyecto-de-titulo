# 08-nov-2026: Kappa de Cohen en tres variantes sobre las corridas ya hechas
# (8 exámenes de Álgebra Lineal, un corrector). Sin nombres ni RUT.
#
#   - Binario (el del Hito 2): aprueba con nota ≥ 3,95 (se redondea a 4,0).
#   - Binario con holgura de 3 décimas: aprueba con nota ≥ 3,65 (se redondea a 3,7),
#     para la IA y para el humano por igual.
#   - Ponderado sobre la nota (1,0–7,0, redondeada a un decimal), con pesos
#     cuadráticos y lineales (Cohen, 1968). Es el que anticipaba el Hito 1.
#
# Nota = 1 + total / 2 (escala del curso, 12 puntos), igual que exportar.py.
# Con pesos cuadráticos o lineales la normalización de los pesos se cancela, así
# que el Kappa ponderado no depende de qué categorías se declaren, solo de las notas.
#
# Uso: python kappa_variantes.py <Datos validacion 2026-10> <Datos validacion 2026-11> [--md salida.md]
import csv, json, os, sys
from collections import defaultdict

args = sys.argv[1:]
md_out = None
if '--md' in args:
    i = args.index('--md'); md_out = args[i + 1]; del args[i:i + 2]
OCT, NOV = args[0], args[1]

grade = lambda total: round(1 + total / 2 + 1e-9, 2)
nota1 = lambda total: round(1 + total / 2 + 1e-9, 1)  # nota oficial, un decimal
HUM = {r['examen']: float(r['total_puntos']) for r in csv.DictReader(open(os.path.join(OCT, 'datos', 'humano.csv'), encoding='utf-8-sig'))}
CODES = sorted(HUM)

# etiqueta -> corrida -> examen -> total IA
runs = defaultdict(lambda: defaultdict(dict))
ORDER = []
def add(label, run, code, total):
    if label not in runs: ORDER.append(label)
    runs[label][str(run)][code] = float(total)

for r in csv.DictReader(open(os.path.join(OCT, 'datos', 'correcciones.csv'), encoding='utf-8-sig')):
    if r['config'].startswith('var:b-'): continue  # puntúan otros modelos sobre una transcripción, fuera del Hito 2
    add(r['etiqueta'].replace(' — ', ', '), r['corrida'], r['examen'], r['total'])
JSONL = [
    ('herramientas_app', {'sin': 'Dos pasos app, transcripción fija (18-oct)', 'con': 'Dos pasos app + herramientas, transcripción fija (18-oct)'}),
    ('orden_mensaje', {'antiguo': 'Dos pasos app, orden antiguo, transcripción fija (1-nov)', 'nuevo': 'Dos pasos app, orden nuevo, transcripción fija (1-nov)'}),
    ('orden_mensaje_H', {'nuevo': 'Dos pasos app, orden nuevo, transcripción H por corrida (1-nov)'}),
    ('medicion_costos', {None: 'Dos pasos app, transcripción nueva por corrida (31-oct)'}),
]
for folder, names in JSONL:
    for line in open(os.path.join(OCT, folder, 'resultados.jsonl'), encoding='utf-8'):
        if not line.strip(): continue
        d = json.loads(line)
        label = names.get(d.get('config'))
        if label: add(label, d['run'], d['examen'], d['total'])
for folder, label in [('gemini-3.6-flash', 'Gemini 3.6 Flash, PDF directo (3-nov)'),
                      ('gemini-3.6-flash-dos-pasos', 'Gemini 3.6 Flash, dos pasos (3-nov)'),
                      ('gemini-3.1-pro', 'Gemini 3.1 Pro, razonamiento bajo (3-nov)'),
                      ('gemini-3.1-pro-alto', 'Gemini 3.1 Pro, razonamiento alto (3-nov)')]:
    path = next(os.path.join(NOV, folder, f) for f in os.listdir(os.path.join(NOV, folder)) if f.startswith('bench-'))
    for k, exams in json.load(open(path, encoding='utf-8'))['runs'].items():
        for code, scores in (exams or {}).items():
            add(label, k, code, sum(scores.values()))


def kappa(a, b):
    n = len(a); po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in (True, False))
    return (po - pe) / (1 - pe) if pe < 1 else float('nan')
def wkappa(a, h, p):
    n = len(a)
    obs = sum(abs(x - y) ** p for x, y in zip(a, h)) / n
    exp = sum(abs(x - y) ** p for x in a for y in h) / (n * n)
    return 1 - obs / exp if exp else float('nan')
def f1(a, b):
    tp = sum(x and y for x, y in zip(a, b)); fp = sum(x and not y for x, y in zip(a, b)); fn = sum((not x) and y for x, y in zip(a, b))
    return 2 * tp / (2 * tp + fp + fn) if tp else 0.0

def metrics(ai_tot, hu_tot):
    ga = [grade(t) for t in ai_tot]; gh = [grade(t) for t in hu_tot]
    na = [nota1(t) for t in ai_tot]; nh = [nota1(t) for t in hu_tot]
    out = {}
    for key, cut in (('k40', 3.95), ('k37', 3.65)):
        pa = [g >= cut - 1e-9 for g in ga]; ph = [g >= cut - 1e-9 for g in gh]
        out[key] = kappa(pa, ph); out['f1' + key[1:]] = f1(pa, ph); out['acu' + key[1:]] = sum(x == y for x, y in zip(pa, ph)) / len(pa)
    out['kq'] = wkappa(na, nh, 2); out['kl'] = wkappa(na, nh, 1)
    return out

rows = []
for label in ORDER:
    full = sorted((k for k, ex in runs[label].items() if all(c in ex for c in CODES)), key=lambda x: int(x) if x.isdigit() else x)
    if not full: continue
    per = [metrics([runs[label][k][c] for c in CODES], [HUM[c] for c in CODES]) for k in full]
    pooled = metrics([runs[label][k][c] for k in full for c in CODES], [HUM[c] for k in full for c in CODES])
    rows.append((label, full, per, pooled))

hp37 = [c for c in CODES if grade(HUM[c]) >= 3.65 - 1e-9]; hp40 = [c for c in CODES if grade(HUM[c]) >= 3.95 - 1e-9]
dec = lambda x: ('−' if x < -0.005 else '') + f'{abs(x):.2f}'.replace('.', ',')
mean = lambda xs: sum(xs) / len(xs)
L = []; P = L.append
P('# Kappa de Cohen: binario, con holgura y ponderado — 8 exámenes de Álgebra Lineal\n')
P('Generado con `sa/Model_studie/benchmark/kappa_variantes.py`. Nota = 1 + total / 2. Solo corridas completas (8 exámenes).\n')
P(f'- **Binario (corte 4,0):** aprueba con nota ≥ 3,95. El corrector aprueba {len(hp40)} de 8 ({", ".join(hp40)}).')
P(f'- **Binario con holgura (corte 3,7):** aprueba con nota ≥ 3,65, para la IA y para el humano. El corrector aprueba {len(hp37)} de 8 ({", ".join(hp37)}).')
P('- **Ponderado:** sobre la nota a un decimal, pesos cuadráticos (KPC) y lineales (KPL).\n')
P('Promedio de las corridas y, entre paréntesis, mínimo y máximo. «Agrupado»: todas las correcciones de la configuración juntas (n = 8 × corridas).\n')
P('| Configuración | Corr. | K corte 4,0 | K corte 3,7 | KPC (cuadrático) | KPL (lineal) | Corridas > 0,61 (4,0 / 3,7 / KPC) | Agrupado (4,0 / 3,7 / KPC) |')
P('|---|---|---|---|---|---|---|---|')
rng = lambda per, k: f"{dec(mean([m[k] for m in per]))}" + (f" ({dec(min(m[k] for m in per))} a {dec(max(m[k] for m in per))})" if len(per) > 1 else '')
tot = {'k40': 0, 'k37': 0, 'kq': 0, 'n': 0}
for label, full, per, pooled in rows:
    over = [sum(m[k] > 0.61 for m in per) for k in ('k40', 'k37', 'kq')]
    for k, o in zip(('k40', 'k37', 'kq'), over): tot[k] += o
    tot['n'] += len(per)
    P(f"| {label} | {len(full)} | {rng(per, 'k40')} | {rng(per, 'k37')} | {rng(per, 'kq')} | {rng(per, 'kl')} | {over[0]} / {over[1]} / {over[2]} | {dec(pooled['k40'])} / {dec(pooled['k37'])} / {dec(pooled['kq'])} |")
P(f"\n**Total:** de {tot['n']} corridas completas, superan 0,61: {tot['k40']} con corte 4,0, {tot['k37']} con corte 3,7 y {tot['kq']} con el Kappa ponderado cuadrático.\n")
P('| Configuración | F1 corte 4,0 | F1 corte 3,7 | Acuerdo corte 4,0 | Acuerdo corte 3,7 |')
P('|---|---|---|---|---|')
for label, full, per, pooled in rows:
    P(f"| {label} | {rng(per, 'f140')} | {rng(per, 'f137')} | {mean([m['acu40'] for m in per]) * 100:.0f} % | {mean([m['acu37'] for m in per]) * 100:.0f} % |")
text = '\n'.join(L) + '\n'
print(text)
if md_out: open(md_out, 'w', encoding='utf-8').write(text)
