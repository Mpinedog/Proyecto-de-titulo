# 08-nov-2026: métricas de la muestra de validación (IA contra la nota humana).
#
# Uso: python analizar.py <seleccion.json> <corridas.json> [--md salida.md]
#   seleccion.json: de seleccionar.py; corridas.json: de exportar.cjs. Ambos fuera del repo.
#
# Corrección principal = la primera corrida válida de cada examen. Las repeticiones solo se
# usan para la consistencia. Puntos por pregunta sobre 6 (nota de la pregunta − 1).
# Notas: IA = la nota de la app (exigencia 50 %); humano = nota final recorregida (AL)
# o nota final (EDO). Aprueba con nota ≥ 3,95. Kappa binario (corte 4,0 y 3,7) y
# ponderado sobre la nota a un decimal (pesos cuadráticos y lineales), con intervalos
# bootstrap del 95 % (2.000 remuestreos, semilla fija). La salida usa códigos, no nombres.
import json, random, re, sys
from collections import defaultdict

args = sys.argv[1:]
md_out = None
if '--md' in args:
    i = args.index('--md'); md_out = args[i + 1]; del args[i:i + 2]
SEL = json.load(open(args[0], encoding='utf-8'))
RUNS = json.load(open(args[1], encoding='utf-8'))
QS = {'AL': ['P1', 'P2', 'P3'], 'EDO': ['P1', 'P2']}
num = lambda s: float(str(s).replace(',', '.'))
mean = lambda x: sum(x) / len(x) if x else float('nan')
r1 = lambda x: round(x + 1e-9, 1)

def kappa(a, b):
    n = len(a); po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in (True, False))
    return (po - pe) / (1 - pe) if pe < 1 else float('nan')
def wkappa(a, h, p):
    n = len(a); obs = sum(abs(x - y) ** p for x, y in zip(a, h)) / n
    exp = sum(abs(x - y) ** p for x in a for y in h) / (n * n)
    return 1 - obs / exp if exp else float('nan')
def f1(a, b):
    tp = sum(x and y for x, y in zip(a, b)); fp = sum(x and not y for x, y in zip(a, b)); fn = sum(y and not x for x, y in zip(a, b))
    return 2 * tp / (2 * tp + fp + fn) if (2 * tp + fp + fn) else float('nan')
def icc(x, y):
    n = len(x); gm = mean(x + y); rws = [(a + b) / 2 for a, b in zip(x, y)]
    msr = 2 * sum((r - gm) ** 2 for r in rws) / (n - 1); msc = n * ((mean(x) - gm) ** 2 + (mean(y) - gm) ** 2)
    mse = sum((a - r - mean(x) + gm) ** 2 + (b - r - mean(y) + gm) ** 2 for a, b, r in zip(x, y, rws)) / (n - 1)
    den = msr + mse + 2 * (msc - mse) / n; return (msr - mse) / den if den else float('nan')

METRICS = {
    'K corte 4,0': lambda ai, hu: kappa([x >= 3.95 for x in ai], [x >= 3.95 for x in hu]),
    'K corte 3,7': lambda ai, hu: kappa([x >= 3.65 for x in ai], [x >= 3.65 for x in hu]),
    'K ponderado cuadrático': lambda ai, hu: wkappa([r1(x) for x in ai], [r1(x) for x in hu], 2),
    'K ponderado lineal': lambda ai, hu: wkappa([r1(x) for x in ai], [r1(x) for x in hu], 1),
    'F1 de aprobado (corte 4,0)': lambda ai, hu: f1([x >= 3.95 for x in ai], [x >= 3.95 for x in hu]),
    'ICC de la nota': icc,
}
def boot(fn, ai, hu, B=2000, seed=7):
    rng = random.Random(seed); n = len(ai); vals = []
    for _ in range(B):
        idx = [rng.randrange(n) for _ in range(n)]
        v = fn([ai[i] for i in idx], [hu[i] for i in idx])
        if v == v: vals.append(v)
    vals.sort(); return vals[int(0.025 * len(vals))], vals[int(0.975 * len(vals)) - 1]

dec = lambda x: ('−' if x < -0.005 else '') + f'{abs(x):.2f}'.replace('.', ',')
L = []; P = L.append
P('# Muestra de validación (8-nov-2026)\n')
P('Generado con `sa/Model_studie/benchmark/validacion_2026-11/analizar.py`. Corrección rápida de la app con la ruta de la tabla de ruteo (Gemini 3.6 Flash; AL en dos pasos con la nota del corrector tapada por detección, EDO en un paso con la tinta del corrector borrada por color). Primera corrida de cada examen; las repeticiones solo para la consistencia. Puntos por pregunta sobre 6. Aprueba con nota ≥ 3,95. Intervalos bootstrap del 95 %.\n')
for k in ('AL', 'EDO'):
    if k not in RUNS: continue
    hum = {}; incons = []; sheet = {}
    for r in SEL[k]:
        name = r['archivo'].split('/')[-1]
        pre = 'recorr' if k == 'AL' else 'nota'
        qn = [num(r[f'{pre}_{q}']) for q in QS[k]]
        # La nota de la prueba es el promedio de las notas por pregunta. La columna
        # final de la planilla no calza con ese promedio en algunas filas (AL
        # recorregida): se usa el promedio y se informa cuántas difieren.
        if abs(mean(qn) - num(r[f'{pre}_final'])) > 0.15: incons.append(name)
        hum[name] = ([x - 1 for x in qn], mean(qn)); sheet[name] = num(r[f'{pre}_final'])
    by = defaultdict(list)
    for c in RUNS[k]['corridas']: by[c['archivo']].append(c)
    codes = {name: f'{k}{i + 1:02d}' for i, name in enumerate(sorted(hum))}
    # La primera corrida válida (si una falló por el proveedor y se retomó, cuenta la siguiente).
    first = {n: next((c for c in cs if c['estado'] == 'ok' and c['nota'] is not None), cs[0]) for n, cs in by.items() if n in hum}
    ok = {n: c for n, c in first.items() if c['estado'] == 'ok' and c['nota'] is not None}
    fails = [codes[n] for n, c in first.items() if n not in ok]
    def ai_q(c):
        return [sum(num(s['score']) for s in (c['puntajes'] or []) if s['name'].split('.')[0] == q) for q in QS[k]]
    names = sorted(ok)
    ai = [ok[n]['nota'] for n in names]; hu = [hum[n][1] for n in names]
    dq = {q: [ai_q(ok[n])[i] - hum[n][0][i] for n in names] for i, q in enumerate(QS[k])}
    allq = [abs(x) for q in QS[k] for x in dq[q]]
    P(f'## {"Álgebra Lineal, Prueba 1 (dos pasos)" if k == "AL" else "EDO, Prueba 1 (un paso)"}\n')
    P(f'- **Exámenes:** {len(hum)} en la muestra, {len(by)} con corrida, {len(ok)} corregidos sin error' + (f' (fallaron: {", ".join(fails)})' if fails else '') + '.')
    P(f'- **Corrector humano:** nota = promedio de las notas por pregunta' + (f' (en {len(incons)} exámenes la nota final de la planilla no calza con ese promedio: ' + ', '.join(codes[n] for n in sorted(incons)) + ')' if incons else '') + '.')
    P(f'- **Aprobación humana:** aprueban {sum(x >= 3.95 for x in hu)} de {len(hu)}; {sum(3.5 <= x <= 4.5 for x in hu)} con nota entre 3,5 y 4,5.')
    P(f'- **Error por pregunta:** {dec(mean(allq))} puntos sobre 6 (' + ', '.join(f'{q} {dec(mean([abs(x) for x in dq[q]]))}, sesgo {dec(mean(dq[q]))}' for q in QS[k]) + f'); dentro de ±1 punto: {100 * sum(x <= 1 + 1e-9 for x in allq) / len(allq):.0f} %.')
    dn = [a - h for a, h in zip(ai, hu)]
    P(f'- **Nota:** error medio {dec(mean([abs(x) for x in dn]))}, sesgo {dec(mean(dn))}; dentro de ±0,5: {100 * sum(abs(x) <= 0.5 + 1e-9 for x in dn) / len(dn):.0f} %.')
    pa = [x >= 3.95 for x in ai]; ph = [x >= 3.95 for x in hu]
    P(f'- **Aprobación (corte 4,0):** coincide en {sum(x == y for x, y in zip(pa, ph))} de {len(pa)}; la IA aprueba de más a {sum(x and not y for x, y in zip(pa, ph))} y reprueba de más a {sum(y and not x for x, y in zip(pa, ph))}.')
    P('')
    P('| Métrica | Valor | IC 95 % |'); P('|---|---|---|')
    for m, fn in METRICS.items():
        v = fn(ai, hu); lo, hi = boot(fn, ai, hu)
        P(f'| {m} | {dec(v)} | {dec(lo)} a {dec(hi)} |')
    if incons:
        hs = [sheet[n] for n in names]
        P(f'\n**Sensibilidad a la referencia:** con la nota final de la planilla en vez del promedio, ' + '; '.join(f'{m} {dec(fn(ai, hs))}' for m, fn in METRICS.items()) + '.')
    # Rango de aprobación dudosa
    flagged = [3.5 <= a <= 4.5 for a in ai]; errs = [x != y for x, y in zip(pa, ph)]
    caught = sum(e and f for e, f in zip(errs, flagged))
    P(f'\n**Rango dudoso 3,5–4,5 (nota IA):** marca {sum(flagged)} de {len(ai)} ({100 * sum(flagged) / len(ai):.0f} %); de {sum(errs)} errores de aprobación, {caught} quedan dentro (los ve el profesor) y {sum(errs) - caught} fuera.' +
      (' Fuera: ' + '; '.join(f'{codes[n]} IA {dec(a)[:-1]} / humano {dec(h)[:-1]}' for n, a, h, e, f in zip(names, ai, hu, errs, flagged) if e and not f) + '.' if sum(errs) - caught else ''))
    # Consistencia
    rep = [n for n, cs in by.items() if len([c for c in cs if c['estado'] == 'ok']) >= 3]
    if rep:
        rngs = []; same = 0
        for n in rep:
            g = [c['nota'] for c in by[n] if c['estado'] == 'ok'][:3]
            rngs.append(max(g) - min(g)); same += len({x >= 3.95 for x in g}) == 1
        P(f'\n**Consistencia ({len(rep)} de {len(SEL["repetir"][k])} exámenes repetidos con 3 corridas válidas):** la nota cambia en promedio {dec(mean(rngs))} entre corridas (máx. {dec(max(rngs))}); la decisión de aprobar es la misma en las 3 corridas en {same} de {len(rep)}.')
    cs_ok = [c for cs in by.values() for c in cs if c['costo'] is not None]
    prov = lambda c: bool(re.search(r'clave de API|tope de gasto|saldo', c['error'] or ''))
    allr = [c for cs in by.values() for c in cs if not prov(c)]; bad = [c for c in allr if c['estado'] != 'ok' or c['nota'] is None]
    nprov = sum(prov(c) for cs in by.values() for c in cs)
    P(f'\n**Fallas:** {len(bad)} de {len(allr)} corridas (contando repeticiones) terminaron en error del modelo' + (': ' + '; '.join(sorted({(c["error"] or "")[:70] for c in bad})) + '…' if bad else '') + '.' + (f' Aparte, {nprov} corridas cortadas por el proveedor (tope de gasto), que se repitieron.' if nprov else ''))
    usd = lambda x, d: f'{x:.{d}f}'.replace('.', ',')
    P(f"\n**Costo y tiempo:** US$ {usd(mean([c['costo'] for c in cs_ok]), 4)} por corrección, {mean([c['segundos'] for c in cs_ok]):.0f} s en promedio; total de la sesión US$ {usd(sum(c['costo'] for c in cs_ok), 2)} ({len(cs_ok)} corridas).\n")
text = '\n'.join(L) + '\n'
print(text)
if md_out: open(md_out, 'w', encoding='utf-8').write(text)
