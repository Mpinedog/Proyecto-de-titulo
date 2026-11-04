# Cruza las correcciones de la IA (A1..A8) con la planilla de notas.
# Los datos de identificación se usan solo para ubicar la fila: la salida
# lleva únicamente los códigos A1..A8.
import json, os, re, unicodedata
import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
XLSX = r'C:\Users\marti\Downloads\Notas Pruebas AL 2026-10.xlsx'

# código -> (dígitos del RUT leídos del encabezado, palabras del nombre)
KEYS = {
    # Datos de identificación eliminados de esta copia. En la corrida original, cada código A1..A8
    # tenía aquí los dígitos del RUT y palabras del nombre leídos del encabezado del examen,
    # usados solo para ubicar la fila en la planilla de notas.
    # 'A1': ('<dígitos del RUT>', ['<nombre>', '<apellido>']),
}
STUDENT_CODE = {
    '62930a65-aeac-465c-a4d6-77a2f1b94913': 'A1', '5c282977-e0a0-4f70-bdf5-6be197647887': 'A2',
    '48773299-a794-4a22-9b14-56f86b1d8b22': 'A3', '5cea9e74-b078-47cf-9310-3a9cee05fcaa': 'A4',
    '4abc2c1a-b03e-4ff5-92a1-6b081a286b5a': 'A5', '3deafd5c-c933-4877-a77b-81dd6b90baaf': 'A6',
    '19cee893-cf95-48c1-8062-a91fd61462e2': 'A7', 'c37f9ed3-40d3-492c-8786-053fc360891e': 'A8',
}


def norm(s):
    s = unicodedata.normalize('NFD', str(s or '').lower())
    return ''.join(c for c in s if unicodedata.category(c) != 'Mn')


def rut_digits(v):
    s = re.sub(r'[^0-9kK]', '', str(v or ''))
    return s[:8] if len(s) >= 9 else s


def dist(a, b):
    if len(a) != len(b):
        return 9
    return sum(x != y for x, y in zip(a, b))


def load(sheet):
    ws = wb[sheet]
    rows = []
    for r in ws.iter_rows(min_row=4, values_only=True):
        if r[3] is None and r[4] is None:
            continue
        rows.append({'rut': rut_digits(r[3]), 'name': norm(r[4]), 'p1': r[5], 'p2': r[6], 'nf': r[7]})
    return rows


def find(rows, key):
    rut, words = key
    best = sorted(rows, key=lambda x: dist(x['rut'], rut))[:1]
    by_rut = [x for x in best if dist(x['rut'], rut) <= 2]
    by_name = [x for x in rows if all(w in re.findall(r'[a-z]+', x['name']) for w in words)]
    if by_rut:
        row = by_rut[0]
        how = f"RUT (difieren {dist(row['rut'], rut)} dígitos; nombre {'coincide' if all(w in re.findall(r'[a-z]+', row['name']) for w in words) else 'NO coincide del todo'})"
        return row, how
    if len(by_name) == 1:
        return by_name[0], f"nombre (RUT difiere en {dist(by_name[0]['rut'], rut)} dígitos)"
    return None, f'sin coincidencia única ({len(by_name)} por nombre)'


wb = openpyxl.load_workbook(XLSX, data_only=True)
orig = load('Prueba 1')
reco = load('Prueba 1 Recorreción')

subs = json.load(open(os.path.join(HERE, 'subs.json'), encoding='utf-8'))['submissions']
ia = {}
for s in subs:
    code = STUDENT_CODE.get(s['studentId'])
    if not code or not s.get('grading'):
        continue
    q = {d['rubricCriteria']['name']: float(d['aiScore']) for d in s['grading']['gradingDetails']}
    ia[code] = q

out = {}
print('Coincidencias en la planilla:')
for code in sorted(KEYS):
    row, how = find(orig, KEYS[code])
    row2, _ = find(reco, KEYS[code])
    print(f'  {code}: {how}')
    q = ia.get(code, {})
    p1 = sum(v for k, v in q.items() if k.startswith('P1'))
    p2 = sum(v for k, v in q.items() if k.startswith('P2'))
    out[code] = {
        'ia': q, 'ia_p1': round(p1, 2), 'ia_p2': round(p2, 2),
        'hum': None if not row else {'p1': row['p1'], 'p2': row['p2'], 'nf': row['nf']},
        'reco': None if not row2 else {'p1': row2['p1'], 'p2': row2['p2'], 'nf': row2['nf']},
    }
json.dump(out, open(os.path.join(HERE, 'cruce.json'), 'w', encoding='utf-8'), indent=1)

names = ['P1.a.i', 'P1.a.ii', 'P1.b.i', 'P1.b.ii', 'P2.a.i', 'P2.a.ii', 'P2.b.i', 'P2.b.ii']
print('\nIA por subpregunta:')
print('     ' + ' '.join(f'{n:>8}' for n in names))
for code in sorted(out):
    print(f'{code:4} ' + ' '.join(f"{out[code]['ia'].get(n, float('nan')):8.2f}" for n in names))

print('\nPuntos por pregunta (humano = nota - 1):')
print('cod | IA P1 | Hum P1 | dif | IA P2 | Hum P2 | dif | IA tot | Hum tot | dif | NF hum | NF IA(1+tot/2) | reco P1/P2/NF')
d1, d2, dt = [], [], []
for code in sorted(out):
    o = out[code]
    h = o['hum']
    if not h or h['p1'] is None:
        print(code, '| sin nota en la planilla |', o['ia_p1'], o['ia_p2'])
        continue
    h1, h2 = float(h['p1']) - 1, float(h['p2']) - 1
    a1, a2 = o['ia_p1'], o['ia_p2']
    d1.append(a1 - h1); d2.append(a2 - h2); dt.append(a1 + a2 - h1 - h2)
    r = o['reco']
    rs = '-' if not r else f"{r['p1']}/{r['p2']}/{r['nf']}"
    print(f"{code} | {a1:.1f} | {h1:.1f} | {a1 - h1:+.1f} | {a2:.1f} | {h2:.1f} | {a2 - h2:+.1f} | {a1 + a2:.1f} | {h1 + h2:.1f} | {a1 + a2 - h1 - h2:+.1f} | {h['nf']} | {1 + (a1 + a2) / 2:.2f} | {rs}")

def stats(d):
    n = len(d)
    return f"n={n} sesgo={sum(d) / n:+.2f} MAE={sum(abs(x) for x in d) / n:.2f} max|dif|={max(abs(x) for x in d):.1f}"
print('\nP1:', stats(d1)); print('P2:', stats(d2)); print('Total:', stats(dt))

r1, r2, rt = [], [], []
for code in sorted(out):
    o = out[code]; r = o['reco']
    if not r or r['p1'] is None: continue
    h1, h2 = float(r['p1']) - 1, float(r['p2']) - 1
    r1.append(o['ia_p1'] - h1); r2.append(o['ia_p2'] - h2); rt.append(o['ia_p1'] + o['ia_p2'] - h1 - h2)
print('Contra recorreccion:'); print('P1:', stats(r1)); print('P2:', stats(r2)); print('Total:', stats(rt))
print('dif total por alumno vs reco:', [round(x, 1) for x in rt])
