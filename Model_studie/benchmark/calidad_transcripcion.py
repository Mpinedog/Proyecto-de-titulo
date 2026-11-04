# Calidad de las transcripciones: busca en cada una los resultados que el
# alumno escribió y que fueron verificados A MANO contra la hoja escaneada.
# No mide la transcripción completa: mide si los resultados clave (matrices
# finales) quedaron copiados exactamente.
#
#   python calidad_transcripcion.py [carpeta_salida_csv]
import csv, glob, io, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))

# Resultados verificados a mano el 11-oct-2026 (lo que el ALUMNO escribió, con sus errores).
# Cada elemento es una fila de la matriz final que el alumno destacó.
CHECKS = {
    'A1': {'P1.b.ii inversa (incorrecta)': [['10', '-5', '1'], ['7/2', '-1/2', '-3/2'], ['-3/2', '1', '-1/2']]},
    'A8': {'P1.b.ii inversa (incorrecta)': [['1', '3/2', '1'], ['5/2', '-1/2', '1/2'], ['-3/2', '0', '-1/2']],
           'P2.a.ii columna (correcta)': [['-3'], ['5'], ['-2']]},
}


def normalize(t):
    t = t.replace('−', '-').replace('–', '-')
    t = re.sub(r'\\[dt]?frac\s*\{\s*(-?\d+)\s*\}\s*\{\s*(\d+)\s*\}', r'\1/\2', t)
    t = re.sub(r'-\s*(\d+/\d+)', r'-\1', t)
    t = re.sub(r'(\d)\s*/\s*(\d)', r'\1/\2', t)
    t = re.sub(r'\\(left|right|begin|end)\b(\{[a-z|*]*\})?(\{[a-z|]*\})?', ' ', t)
    t = t.replace('&', ' ').replace('\\\\', ' ; ').replace('\\', ' ')
    t = re.sub(r'[\[\]\(\)\{\}$,;|]', ' ', t)
    t = re.sub(r'\+(\d)', r'\1', t)
    return re.sub(r'\s+', ' ', t)


def has_row(norm, row):
    pat = r'(?<![\d/.-])' + r'\s+'.join(re.escape(x) for x in row) + r'(?![\d/])'
    return re.search(pat, norm) is not None


def matrix_found(norm, rows):
    if len(rows[0]) == 1:  # vector columna: los valores seguidos, en orden
        return (1 if has_row(norm, [r[0] for r in rows]) else 0), 1
    return sum(1 for r in rows if has_row(norm, r)), len(rows)


def similarity(a, b):
    # Similitud por palabras/números (no por caracteres): rápida y suficiente como referencia.
    import difflib
    return difflib.SequenceMatcher(None, a.split(), b.split(), autojunk=False).ratio()


dirs = {'gemini-3.5-flash': os.path.join(HERE, 'transcripciones')}
for d in sorted(glob.glob(os.path.join(HERE, 'transcripciones-*'))):
    dirs[os.path.basename(d)[len('transcripciones-'):]] = d
ref = {}
for c in [f'A{i}' for i in range(1, 9)]:
    f = os.path.join(dirs['gemini-3.5-flash'], c + '.txt')
    if os.path.exists(f):
        ref[c] = normalize(io.open(f, encoding='utf-8').read())

rows = []
for name, d in dirs.items():
    found = total = 0; detail = []; sims = []; chars = []; marks = 0; n = 0
    for c in [f'A{i}' for i in range(1, 9)]:
        f = os.path.join(d, c + '.txt')
        if not os.path.exists(f):
            continue
        n += 1
        raw = io.open(f, encoding='utf-8').read(); norm = normalize(raw)
        chars.append(len(raw)); marks += raw.count('[ilegible]') + raw.count('[dudoso]')
        if name != 'gemini-3.5-flash' and c in ref:
            sims.append(similarity(norm, ref[c]))
        for label, m in CHECKS.get(c, {}).items():
            a, b = matrix_found(norm, m); found += a; total += b
            detail.append(f'{c} {label}: {a}/{b}')
    use = os.path.join(d, 'uso.json')
    cost = secs = ''
    if os.path.exists(use):
        ex = list(json.load(open(use, encoding='utf-8'))['exams'].values())
        if ex:
            cost = round(sum(e['cost'] for e in ex) / len(ex), 4); secs = round(sum(e['ms'] for e in ex) / len(ex) / 1000, 1)
    elif name == 'gemini-3.5-flash':
        cost, secs = 0.0377, 15.5
    rows.append([name, n, f'{found}/{total}' if total else '', round(100 * found / total) if total else '', round(sum(sims) / len(sims), 3) if sims else '', round(sum(chars) / len(chars)) if chars else '', marks, cost, secs, ' | '.join(detail)])
    print(f'{name:18} exámenes {n} | filas verificadas halladas {found}/{total} | similitud con Gemini {rows[-1][4]} | caracteres {rows[-1][5]} | marcas dudoso/ilegible {marks} | US${cost}/examen {secs} s')
    for x in detail: print('     ', x)

if len(sys.argv) > 1:
    os.makedirs(sys.argv[1], exist_ok=True)
    with open(os.path.join(sys.argv[1], 'transcriptores_calidad.csv'), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f)
        w.writerow(['transcriptor', 'examenes_transcritos', 'filas_verificadas_halladas', 'pct_filas_verificadas', 'similitud_con_gemini_3_5_flash', 'caracteres_medios', 'marcas_dudoso_ilegible', 'costo_medio_usd_por_examen', 'segundos_medios_por_examen', 'detalle'])
        w.writerows(rows)
