# Variación de la transcripción del Agente de Ingesta entre corridas (18-oct-2026).
#
# Lee las transcripciones de variacion_transcripcion/<set><corrida>/A#.txt, hechas
# con transcribeExam() de la app sobre los PDF de Pruebas/anonimizados:
#   L1..L3  resolución por defecto (como la app hoy)
#   H1..H3  resolución alta (MEDIA_RESOLUTION_HIGH, solo en el experimento)
#   B0      la transcripción del benchmark del 12-oct (transcripciones/gemini-3.5-flash),
#           hecha en resolución alta sobre los PDF subidos el 10-oct
#
# Mide, por examen:
#   - fidelidad: resultados verificados a mano encontrados (mismos que calidad_transcripcion.py)
#   - variación entre corridas del mismo PDF: similitud de los números escritos
#   - si las lecturas que cambian entre corridas caen junto a una marca [dudoso]/[ilegible]
#
#   python variacion_transcripcion.py
import csv, difflib, glob, io, itertools, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
VAR = os.path.join(BASE, 'variacion_transcripcion')
CODES = [f'A{i}' for i in range(1, 9)]

CHECKS = {
    'A1': [['10', '-5', '1'], ['7/2', '-1/2', '-3/2'], ['-3/2', '1', '-1/2']],
    'A8': [['1', '3/2', '1'], ['5/2', '-1/2', '1/2'], ['-3/2', '0', '-1/2'], ['-3', '5', '-2']],
}
MARK = re.compile(r'\[(dudoso|ilegible)\]', re.I)


def normalize(t):
    t = t.replace('\u2212', '-').replace('\u2013', '-')
    t = re.sub(r'\\[dt]?frac\s*\{\s*(-?\d+)\s*\}\s*\{\s*(\d+)\s*\}', r'\1/\2', t)
    t = re.sub(r'-\s*(\d+/\d+)', r'-\1', t)
    t = re.sub(r'(\d)\s*/\s*(\d)', r'\1/\2', t)
    t = re.sub(r'\\(left|right|begin|end)\b(\{[a-z|*]*\})?(\{[a-z|]*\})?', ' ', t)
    t = t.replace('&', ' ').replace('\\\\', ' ; ').replace('\\', ' ')
    t = re.sub(r'\[(dudoso|ilegible|tachado)\]', r' @\1@ ', t, flags=re.I)
    t = re.sub(r'[\[\]\(\)\{\}$,;|]', ' ', t)
    t = re.sub(r'\+(\d)', r'\1', t)
    return re.sub(r'\s+', ' ', t)


def has_row(norm, row):
    pat = r'(?<![\d/.-])' + r'\s+'.join(re.escape(x) for x in row) + r'(?![\d/])'
    return re.search(pat, norm) is not None


def tokens(text):
    """Números y marcas de duda, en orden: lo que importa para corregir."""
    out = []
    for m in re.finditer(r'@(dudoso|ilegible)@|-?\d+(?:/\d+)?(?:\.\d+)?', normalize(text)):
        out.append('@DUDA@' if m.group(1) else m.group(0))
    return out


def numbers(toks):
    return [t for t in toks if t != '@DUDA@']


def changes_near_doubt(a, b, window=3):
    """Bloques de números que difieren entre dos corridas, y cuántos tienen una marca de duda cerca."""
    na, nb = numbers(a), numbers(b)
    # posición de cada número dentro de la secuencia con marcas, para mirar la vecindad
    ia = [i for i, t in enumerate(a) if t != '@DUDA@']
    ib = [i for i, t in enumerate(b) if t != '@DUDA@']
    changed = near = 0
    for op, a1, a2, b1, b2 in difflib.SequenceMatcher(None, na, nb, autojunk=False).get_opcodes():
        if op == 'equal':
            continue
        changed += 1
        def doubt(seq, idx, s, e):
            if s < e:
                lo, hi = idx[s], idx[e - 1]
            elif idx:
                lo = hi = idx[min(s, len(idx) - 1)]
            else:
                return False
            return '@DUDA@' in seq[max(0, lo - window):hi + window + 1]
        if doubt(a, ia, a1, a2) or doubt(b, ib, b1, b2):
            near += 1
    return changed, near


def read(path):
    return io.open(path, encoding='utf-8').read() if os.path.exists(path) else None


runs = {}
for d in sorted(glob.glob(os.path.join(VAR, '[LH][0-9]'))):
    runs[os.path.basename(d)] = {c: read(os.path.join(d, c + '.txt')) for c in CODES}
runs['B0'] = {c: read(os.path.join(BASE, 'transcripciones', 'gemini-3.5-flash', c + '.txt')) for c in CODES}
SETS = {s: sorted(k for k in runs if k.startswith(s)) for s in ('L', 'H', 'B')}

rows = []
for code in CODES:
    for set_name, names in SETS.items():
        texts = [(n, runs[n][code]) for n in names if runs[n][code]]
        if not texts:
            continue
        toks = {n: tokens(t) for n, t in texts}
        found = []
        for n, t in texts:
            if code in CHECKS:
                norm = normalize(t)
                found.append(f"{n}:{sum(has_row(norm, r) for r in CHECKS[code])}/{len(CHECKS[code])}")
        sims, changed, near = [], 0, 0
        for (n1, _), (n2, _) in itertools.combinations(texts, 2):
            sims.append(difflib.SequenceMatcher(None, numbers(toks[n1]), numbers(toks[n2]), autojunk=False).ratio())
            c, nr = changes_near_doubt(toks[n1], toks[n2])
            changed += c
            near += nr
        rows.append({
            'examen': code,
            'set': set_name,
            'corridas': len(texts),
            'resultados_verificados': ' '.join(found),
            'numeros_por_corrida': round(sum(len(numbers(v)) for v in toks.values()) / len(toks)),
            'marcas_duda_por_corrida': round(sum(v.count('@DUDA@') for v in toks.values()) / len(toks), 1),
            'similitud_numeros_min': round(min(sims), 3) if sims else '',
            'similitud_numeros_media': round(sum(sims) / len(sims), 3) if sims else '',
            'cambios_entre_corridas': changed,
            'cambios_junto_a_duda': near,
        })

# Entre sets: cada corrida de L contra cada una de H (efecto de la resolución,
# a comparar con la variación dentro de cada set).
cross = []
for code in CODES:
    sims = [difflib.SequenceMatcher(None, numbers(tokens(runs[a][code])), numbers(tokens(runs[b][code])), autojunk=False).ratio()
            for a in SETS['L'] for b in SETS['H'] if runs[a][code] and runs[b][code]]
    if sims:
        cross.append({'examen': code, 'similitud_L_vs_H_media': round(sum(sims) / len(sims), 3)})

os.makedirs(os.path.join(BASE, 'datos'), exist_ok=True)
with io.open(os.path.join(BASE, 'datos', 'transcripcion_variacion.csv'), 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

for r in rows:
    print(r)
print()
for c in cross:
    print(c)
for s in ('L', 'H'):
    sel = [r for r in rows if r['set'] == s and r['similitud_numeros_media'] != '']
    if sel:
        ch = sum(r['cambios_entre_corridas'] for r in sel)
        nr = sum(r['cambios_junto_a_duda'] for r in sel)
        print(f"set {s}: similitud media {sum(r['similitud_numeros_media'] for r in sel) / len(sel):.3f}, "
              f"mínima {min(r['similitud_numeros_min'] for r in sel):.3f}, cambios {ch}, junto a duda {nr} ({100 * nr / ch if ch else 0:.0f} %)")
