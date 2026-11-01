# Consolida TODAS las mediciones del benchmark en archivos para la memoria.
# Lee los JSON de esta carpeta (resultados de la app, variantes de calibración,
# transcripciones) y escribe CSV + un resumen en Markdown en la carpeta destino.
# Sin nombres ni RUT: los exámenes van como A1..A8.
#
#   python exportar.py "<carpeta destino>"
import csv, glob, io, json, math, os, shutil, sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
DEST = sys.argv[1]
NAMES = ['P1.a.i', 'P1.a.ii', 'P1.b.i', 'P1.b.ii', 'P2.a.i', 'P2.a.ii', 'P2.b.i', 'P2.b.ii']
MAXS = dict(zip(NAMES, [1, 1, 2, 2, 1, 1, 2, 2]))


def J(name):
    return json.load(open(os.path.join(HERE, name), encoding='utf-8'))


base = J('cruce.json')
CODES = sorted(base)
HUM = {c: (float(base[c]['hum']['p1']) - 1, float(base[c]['hum']['p2']) - 1) for c in CODES}
RECO = {c: (float(base[c]['reco']['p1']) - 1, float(base[c]['reco']['p2']) - 1) for c in CODES}

# Precios en US$ por millón de tokens: (entrada, salida, lectura de caché, escritura de caché).
# Anthropic, OpenAI y Google: catálogo de la app (src/lib/models.ts). Bedrock: aproximados, sin verificar.
PRICES = {
    'claude-sonnet-4-6': (3, 15, 0.3, 3.75), 'claude-sonnet-5': (2, 10, 0.2, 2.5), 'claude-haiku-4-5': (1, 5, 0.1, 1.25),
    'gpt-6-luna': (0.1, 0.5, 0.01, 0.1), 'gpt-6-sol': (2, 10, 0.2, 2),
    'gemini-3.8-flash': (0.75, 3.75, 0.075, 0.75), 'gemini-3.7-flash': (0.75, 3.75, 0.075, 0.75), 'gemini-3.6-flash': (0.75, 3.75, 0.075, 0.75),
    'gemini-3.5-flash': (1.5, 9, 0.15, 1.5), 'gemini-3.5-flash-lite': (0.3, 2.5, 0.03, 0.3), 'gemini-3.1-flash-lite': (0.25, 1.5, 0.025, 0.25),
    'gemini-3-flash-preview': (0.5, 3, 0.05, 0.5), 'gemini-3.1-pro-preview': (2, 12, 0.2, 2),
}
LABEL = {
    'claude-sonnet-4-6': 'Claude Sonnet 4.6', 'claude-sonnet-5': 'Claude Sonnet 5', 'claude-haiku-4-5': 'Claude Haiku 4.5',
    'gpt-6-luna': 'GPT-6 Luna', 'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-3.7-flash': 'Gemini 3.7 Flash',
    'gemini-3.6-flash': 'Gemini 3.6 Flash', 'gemini-3.5-flash': 'Gemini 3.5 Flash', 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
    'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite', 'gemini-3-flash-preview': 'Gemini 3 Flash (preview)',
}

# ── 1. Reunir todas las correcciones ─────────────────────────────────────────
# Cada corrección: config (clave), etiqueta, modelo, variante, corrida, examen, puntajes, tokens, tiempo.
rows = []


def add(config, label, model, variant, run, code, scores, extra=None):
    if not scores or any(n not in scores for n in NAMES):
        return
    rows.append(dict(config=config, etiqueta=label, modelo=model, variante=variant, corrida=run, examen=code,
                     scores={n: float(scores[n]) for n in NAMES}, **(extra or {})))


# 1a. Correcciones guardadas en la app (cada versión de cada corrección).
bd = J('bd_local.json')
per = defaultdict(list)
for ev in bd['evaluations']:
    if ev['maxTotalScore'] != 12:
        continue
    for v in ev['versions']:
        per[(v['model'], v['code'])].append(v)
for (model, code), vs in per.items():
    vs.sort(key=lambda v: v['createdAt'])
    for i, v in enumerate(vs, 1):
        add(f'app:{model}', f"{LABEL.get(model, model)} — base (PDF directo, una llamada)", model, 'base', i, code, v['scores'],
            dict(fuente='app', fecha=v['createdAt'][:10], tokens_entrada=v['promptTokens'], tokens_salida=v['completionTokens'], ms=v['executionTimeMs'],
                 total_declarado_ia=v['holisticTotalScore'], confianza=v['confidence']))

# 1b. Variantes de calibración y puntuadores de Bedrock (archivos variante-*.json).
VARIANTS = {
    'base35': ('Gemini 3.5 Flash — base (corridas adicionales pagadas)', 'gemini-3.5-flash', 'base'),
    'guia2': ('Gemini 3.5 Flash — guía de corrección ajustada', 'gemini-3.5-flash', 'guia_ajustada'),
    'altares': ('Gemini 3.5 Flash — PDF en resolución alta', 'gemini-3.5-flash', 'resolucion_alta'),
    'dospasos': ('Gemini 3.5 Flash — dos pasos (transcribir y puntuar)', 'gemini-3.5-flash', 'dos_pasos'),
    'herramientas': ('Gemini 3.5 Flash — dos pasos + herramientas', 'gemini-3.5-flash', 'dos_pasos_herramientas'),
    'b-nova-pro': ('Puntúa Amazon Nova Pro (transcripción de Gemini 3.5 Flash)', 'amazon.nova-pro', 'puntuador_bedrock'),
    'b-nova2-lite': ('Puntúa Amazon Nova 2 Lite (transcripción de Gemini 3.5 Flash)', 'amazon.nova-2-lite', 'puntuador_bedrock'),
    'b-nova-lite': ('Puntúa Amazon Nova Lite (transcripción de Gemini 3.5 Flash)', 'amazon.nova-lite', 'puntuador_bedrock'),
    'b-llama4-maverick': ('Puntúa Meta Llama 4 Maverick (transcripción de Gemini 3.5 Flash)', 'meta.llama4-maverick', 'puntuador_bedrock'),
    'b-llama4-scout': ('Puntúa Meta Llama 4 Scout (transcripción de Gemini 3.5 Flash)', 'meta.llama4-scout', 'puntuador_bedrock'),
    'b-gemma3-27b': ('Puntúa Google Gemma 3 27B (transcripción de Gemini 3.5 Flash)', 'google.gemma-3-27b', 'puntuador_bedrock'),
}
tool_rows, usage_rows, variant_cost = [], [], {}
for f in sorted(glob.glob(os.path.join(HERE, 'variante-*.json'))):
    key = os.path.basename(f)[9:-5]
    d = json.load(open(f, encoding='utf-8'))
    if key in VARIANTS:
        label, model, variant = VARIANTS[key]
    elif key.startswith('t-'):
        label, model, variant = f"Transcribe {d.get('transcriber', key[2:])}, puntúa Gemini 3.5 Flash + herramientas", 'gemini-3.5-flash', 'transcriptor_bedrock'
    else:
        label, model, variant = key, d.get('model', '?'), key
    variant_cost[key] = (label, d.get('costUsd', 0), d.get('usage', []), len(d.get('errors', [])))
    use = {(u['run'], u['code']): u for u in d.get('usage', [])}
    for r, run in d['runs'].items():
        for code, scores in run.items():
            u = use.get((int(r), code), {})
            add(f'var:{key}', label, model, variant, int(r), code, scores,
                dict(fuente='experimento', fecha='', tokens_entrada=u.get('in'), tokens_salida=u.get('out'), ms=u.get('ms'), costo_usd=u.get('cost'),
                     llamadas_herramientas=u.get('toolCalls'), turnos=u.get('turns')))
    for r, per_code in d.get('tools', {}).items():
        for code, calls in per_code.items():
            for i, t in enumerate(calls, 1):
                res = t['result']
                outcome = 'error' if 'error' in res else ('igual' if res.get('iguales') or res.get('coincide') else 'distinto')
                tool_rows.append([label, r, code, i, t['name'], outcome, json.dumps(t['args'], ensure_ascii=False)[:1500], json.dumps(res, ensure_ascii=False)[:1500]])

# ── 2. Métricas ──────────────────────────────────────────────────────────────
def mean(x): return sum(x) / len(x) if x else float('nan')
def sd(x):
    if len(x) < 2: return 0.0
    m = mean(x); return math.sqrt(sum((v - m) ** 2 for v in x) / (len(x) - 1))
def pearson(x, y):
    if len(x) < 3: return float('nan')
    mx, my = mean(x), mean(y)
    den = math.sqrt(sum((a - mx) ** 2 for a in x) * sum((b - my) ** 2 for b in y))
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / den if den else float('nan')
def icc(x, y):
    n = len(x)
    if n < 3: return float('nan')
    gm = mean(x + y); rws = [(a + b) / 2 for a, b in zip(x, y)]
    msr = 2 * sum((r - gm) ** 2 for r in rws) / (n - 1)
    msc = n * ((mean(x) - gm) ** 2 + (mean(y) - gm) ** 2)
    mse = sum((a - r - mean(x) + gm) ** 2 + (b - r - mean(y) + gm) ** 2 for a, b, r in zip(x, y, rws)) / (n - 1)
    den = msr + mse + 2 * (msc - mse) / n
    return (msr - mse) / den if den else float('nan')
def kappa(a, b):
    n = len(a); po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in set(a) | set(b))
    return (po - pe) / (1 - pe) if pe < 1 else float('nan')
def f1(a, b):
    tp = sum(x and y for x, y in zip(a, b)); fp = sum(x and not y for x, y in zip(a, b)); fn = sum((not x) and y for x, y in zip(a, b))
    return 2 * tp / (2 * tp + fp + fn) if tp else float('nan')
def p1(s): return sum(v for k, v in s.items() if k.startswith('P1'))
def p2(s): return sum(v for k, v in s.items() if k.startswith('P2'))


def metrics(run, ref=HUM):
    codes = [c for c in CODES if c in run]
    a1 = [p1(run[c]) for c in codes]; a2 = [p2(run[c]) for c in codes]; at = [x + y for x, y in zip(a1, a2)]
    h1 = [ref[c][0] for c in codes]; h2 = [ref[c][1] for c in codes]; ht = [x + y for x, y in zip(h1, h2)]
    d1 = [x - y for x, y in zip(a1, h1)]; d2 = [x - y for x, y in zip(a2, h2)]; dt = [x - y for x, y in zip(at, ht)]
    dq = [abs(x) for x in d1 + d2]
    nia = [1 + t / 2 for t in at]; nh = [1 + t / 2 for t in ht]
    ai = [int(round(n, 2) >= 3.95) for n in nia]; ah = [int(round(n, 2) >= 3.95) for n in nh]
    return dict(n_examenes=len(codes), error_abs_pregunta=mean(dq), pct_pregunta_dentro_1=100 * sum(x <= 1 + 1e-9 for x in dq) / len(dq),
                sesgo_P1=mean(d1), error_abs_P1=mean([abs(x) for x in d1]), sesgo_P2=mean(d2), error_abs_P2=mean([abs(x) for x in d2]),
                sesgo_total=mean(dt), error_abs_total=mean([abs(x) for x in dt]), rmse_total=math.sqrt(mean([x * x for x in dt])),
                pearson_total=pearson(at, ht), icc_total=icc(at, ht), icc_pregunta=icc(a1 + a2, h1 + h2),
                pct_nota_dentro_0_5=100 * sum(abs(x - y) <= 0.5 + 1e-9 for x, y in zip(nia, nh)) / len(nia),
                acuerdo_aprobado_pct=100 * sum(x == y for x, y in zip(ai, ah)) / len(ai), kappa_aprobado=kappa(ai, ah), f1_aprobado=f1(ai, ah),
                aprueba_ia=sum(ai), aprueba_humano=sum(ah))


by_config = defaultdict(lambda: defaultdict(dict))  # config -> corrida -> examen -> scores
meta = {}
for r in rows:
    by_config[r['config']][r['corrida']][r['examen']] = r['scores']
    meta[r['config']] = (r['etiqueta'], r['modelo'], r['variante'])

# "Gemini 3.5 Flash base" = la corrida guardada en la app + las dos pagadas del 11-oct (misma configuración).
if 'app:gemini-3.5-flash' in by_config and 'var:base35' in by_config:
    merged = defaultdict(dict)
    merged[1] = by_config['app:gemini-3.5-flash'][1]
    for i, r in enumerate(sorted(by_config['var:base35']), 2):
        merged[i] = by_config['var:base35'][r]
    by_config['base:gemini-3.5-flash'] = merged
    meta['base:gemini-3.5-flash'] = ('Gemini 3.5 Flash — base (3 corridas completas: 1 de la app + 2 del 11-oct)', 'gemini-3.5-flash', 'base')

MKEYS = list(metrics({c: {n: 0 for n in NAMES} for c in CODES}).keys())
run_rows, summary_rows = [], []
for config in sorted(by_config):
    label, model, variant = meta[config]
    runs = by_config[config]
    ms_h, ms_r = {}, {}
    for r in sorted(runs):
        if len(runs[r]) < 3:
            continue
        ms_h[r] = metrics(runs[r]); ms_r[r] = metrics(runs[r], RECO)
        run_rows.append([config, label, model, variant, r] + [round(ms_h[r][k], 4) if isinstance(ms_h[r][k], float) else ms_h[r][k] for k in MKEYS]
                        + [round(ms_r[r]['error_abs_pregunta'], 4), round(ms_r[r]['error_abs_total'], 4), round(ms_r[r]['kappa_aprobado'], 4)])
    full = [r for r in sorted(runs) if len(runs[r]) == len(CODES)]
    use = full if full else [max(runs, key=lambda r: len(runs[r]))]
    use = [r for r in use if r in ms_h]
    if not use:
        continue
    agg = {k: mean([ms_h[r][k] for r in use]) for k in MKEYS}
    var_rng = var_max = same = avg_err_q = avg_err_t = float('nan')
    if len(full) > 1:
        tot = lambda r, c: p1(runs[r][c]) + p2(runs[r][c])
        rng = [max(tot(r, c) for r in full) - min(tot(r, c) for r in full) for c in CODES]
        var_rng, var_max = mean(rng), max(rng)
        same = 100 * mean([1.0 if len({runs[r][c][n] for r in full}) == 1 else 0.0 for c in CODES for n in NAMES])
        avg = {c: {n: mean([runs[r][c][n] for r in full]) for n in NAMES} for c in CODES}
        m = metrics(avg); avg_err_q, avg_err_t = m['error_abs_pregunta'], m['error_abs_total']
    summary_rows.append(dict(config=config, etiqueta=label, modelo=model, variante=variant, corridas_completas=len(full), corridas_con_datos=len(ms_h),
                             examenes=int(agg['n_examenes']), **{k: agg[k] for k in MKEYS if k != 'n_examenes'},
                             error_pregunta_min=min(ms_h[r]['error_abs_pregunta'] for r in use), error_pregunta_max=max(ms_h[r]['error_abs_pregunta'] for r in use),
                             kappa_min=min(ms_h[r]['kappa_aprobado'] for r in use), kappa_max=max(ms_h[r]['kappa_aprobado'] for r in use),
                             cambio_medio_total_entre_corridas=var_rng, cambio_max_total_entre_corridas=var_max, pct_subpreguntas_identicas=same,
                             error_pregunta_promediando_corridas=avg_err_q, error_total_promediando_corridas=avg_err_t))

# ── 3. Escribir archivos ─────────────────────────────────────────────────────
D = os.path.join(DEST, 'datos'); os.makedirs(D, exist_ok=True)


def W(name, header, data):
    with open(os.path.join(D, name), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(header); w.writerows(data)
    print(f'{name}: {len(data)} filas')


fmt = lambda v: '' if v is None or (isinstance(v, float) and math.isnan(v)) else (round(v, 4) if isinstance(v, float) else v)

W('humano.csv', ['examen', 'P1_puntos', 'P2_puntos', 'total_puntos', 'nota_P1', 'nota_P2', 'nota_final', 'reco_P1_puntos', 'reco_P2_puntos', 'reco_total_puntos', 'reco_nota_final'],
  [[c, HUM[c][0], HUM[c][1], round(sum(HUM[c]), 2), base[c]['hum']['p1'], base[c]['hum']['p2'], base[c]['hum']['nf'],
    RECO[c][0], RECO[c][1], round(sum(RECO[c]), 2), base[c]['reco']['nf']] for c in CODES])

extra_cols = ['fuente', 'fecha', 'tokens_entrada', 'tokens_salida', 'ms', 'costo_usd', 'llamadas_herramientas', 'turnos', 'total_declarado_ia', 'confianza']
W('correcciones.csv', ['config', 'etiqueta', 'modelo', 'variante', 'corrida', 'examen'] + NAMES + ['P1', 'P2', 'total', 'nota_escala_curso', 'humano_P1', 'humano_P2', 'humano_total', 'dif_P1', 'dif_P2', 'dif_total'] + extra_cols,
  [[r['config'], r['etiqueta'], r['modelo'], r['variante'], r['corrida'], r['examen']] + [r['scores'][n] for n in NAMES]
   + [round(p1(r['scores']), 2), round(p2(r['scores']), 2), round(p1(r['scores']) + p2(r['scores']), 2), round(1 + (p1(r['scores']) + p2(r['scores'])) / 2, 2),
      HUM[r['examen']][0], HUM[r['examen']][1], round(sum(HUM[r['examen']]), 2),
      round(p1(r['scores']) - HUM[r['examen']][0], 2), round(p2(r['scores']) - HUM[r['examen']][1], 2), round(p1(r['scores']) + p2(r['scores']) - sum(HUM[r['examen']]), 2)]
   + [fmt(r.get(k)) for k in extra_cols]
   for r in sorted(rows, key=lambda r: (r['config'], r['corrida'], r['examen']))])

W('puntajes_largos.csv', ['config', 'etiqueta', 'modelo', 'variante', 'corrida', 'examen', 'subpregunta', 'puntaje', 'puntaje_maximo'],
  [[r['config'], r['etiqueta'], r['modelo'], r['variante'], r['corrida'], r['examen'], n, r['scores'][n], MAXS[n]]
   for r in sorted(rows, key=lambda r: (r['config'], r['corrida'], r['examen'])) for n in NAMES])

W('metricas_por_corrida.csv', ['config', 'etiqueta', 'modelo', 'variante', 'corrida'] + MKEYS + ['reco_error_abs_pregunta', 'reco_error_abs_total', 'reco_kappa_aprobado'],
  [[fmt(v) for v in r] for r in run_rows])

SK = [k for k in summary_rows[0].keys()]
W('metricas_resumen.csv', SK, [[fmt(s[k]) for k in SK] for s in sorted(summary_rows, key=lambda s: s['error_abs_pregunta'])])

W('herramientas_llamadas.csv', ['configuracion', 'corrida', 'examen', 'orden', 'herramienta', 'resultado', 'argumentos', 'respuesta'], tool_rows)

W('ejecuciones.csv', ['fecha_hora_utc', 'evaluacion', 'agente', 'modelo', 'estado', 'examen', 'razonamiento', 'esfuerzo', 'tokens_entrada', 'tokens_salida', 'tokens_cache_escritura', 'tokens_cache_lectura', 'ms', 'costo_usd', 'error'],
  [[t['createdAt'], t['evaluation'], t['agent'], t['model'], t['status'], t['code'] or '', t['thinking'] or '', t['effort'] or '', t['promptTokens'], t['completionTokens'], t['cacheCreationTokens'], t['cacheReadTokens'], t['executionTimeMs'],
    fmt((t['promptTokens'] * PRICES[t['model']][0] + t['completionTokens'] * PRICES[t['model']][1] + t['cacheReadTokens'] * PRICES[t['model']][2] + t['cacheCreationTokens'] * PRICES[t['model']][3]) / 1e6) if t['model'] in PRICES and t['status'] == 'ok' else '',
    t['error'] or ''] for t in bd['traces']])

cost_rows = []
g = defaultdict(lambda: dict(ok=0, fail=0, cin=0, cout=0, ms=0, cost=0.0))
for t in bd['traces']:
    if t['agent'] != 'Grader':
        continue
    x = g[t['model']]
    if t['status'] != 'ok':
        x['fail'] += 1; continue
    x['ok'] += 1; x['cin'] += t['promptTokens'] + t['cacheReadTokens'] + t['cacheCreationTokens']; x['cout'] += t['completionTokens']; x['ms'] += t['executionTimeMs']
    if t['model'] in PRICES:
        pr = PRICES[t['model']]
        x['cost'] += (t['promptTokens'] * pr[0] + t['completionTokens'] * pr[1] + t['cacheReadTokens'] * pr[2] + t['cacheCreationTokens'] * pr[3]) / 1e6
for model, x in sorted(g.items()):
    if x['ok']:
        cost_rows.append(['app (registro de ejecuciones)', LABEL.get(model, model), x['ok'], x['fail'], round(x['cin'] / x['ok']), round(x['cout'] / x['ok']), round(x['ms'] / x['ok'] / 1000, 1), round(x['cost'] / x['ok'], 4), round(x['cost'], 2), 'precios del catálogo de la app'])
    else:
        cost_rows.append(['app (registro de ejecuciones)', LABEL.get(model, model), 0, x['fail'], '', '', '', '', 0, 'sin correcciones exitosas (cuota o saldo)'])
for key, (label, cost, usage, nerr) in sorted(variant_cost.items()):
    if usage:
        cost_rows.append(['experimento', label, len(usage), nerr, round(mean([u['in'] for u in usage])), round(mean([u['out'] for u in usage])), round(mean([u['ms'] for u in usage]) / 1000, 1), round(mean([u['cost'] for u in usage]), 4), round(cost, 2),
                          'precios aproximados de Bedrock, sin verificar' if key.startswith('b-') else 'precios del catálogo de la app'])
for d in sorted(glob.glob(os.path.join(HERE, 'transcripciones-*'))):
    u = os.path.join(d, 'uso.json')
    if os.path.exists(u):
        uj = json.load(open(u, encoding='utf-8')); ex = list(uj['exams'].values())
        if ex:
            cost_rows.append(['transcripción (Bedrock)', uj['model'], len(ex), 8 - len(ex), round(mean([e['in'] for e in ex])), round(mean([e['out'] for e in ex])), round(mean([e['ms'] for e in ex]) / 1000, 1), round(mean([e['cost'] for e in ex]), 4), round(sum(e['cost'] for e in ex), 2), 'precios aproximados de Bedrock, sin verificar; una llamada por página'])
cost_rows.append(['transcripción (Gemini)', 'Gemini 3.5 Flash, resolución alta', 8, 0, 5547, 3268, 15.5, 0.0377, 0.30, 'medido el 11-oct-2026; una llamada por examen'])
W('costos_y_tiempos.csv', ['origen', 'configuracion', 'correcciones_ok', 'fallidas', 'tokens_entrada_medios', 'tokens_salida_medios', 'segundos_medios', 'costo_medio_usd', 'costo_total_usd', 'nota'], cost_rows)

# ── 4. Crudos ────────────────────────────────────────────────────────────────
C = os.path.join(DEST, 'crudos'); os.makedirs(C, exist_ok=True)
for pat in ['cruce.json', 'bd_local.json', 'bench-*.json', 'variante-*.json', 'flujo-*.json', 'pauta_texto.txt', 'guia_al.txt', 'guia_al_v2.txt', 'lote-resultado.json']:
    for f in glob.glob(os.path.join(HERE, pat)):
        shutil.copy2(f, C)
cat = os.path.join(os.path.dirname(HERE), 'or_models.json')
if os.path.exists(cat):
    shutil.copy2(cat, os.path.join(C, 'catalogo_openrouter_2026-10-05.json'))
for d in glob.glob(os.path.join(HERE, 'transcripciones*')):
    dst = os.path.join(DEST, 'transcripciones', os.path.basename(d).replace('transcripciones-', '').replace('transcripciones', 'gemini-3.5-flash'))
    os.makedirs(dst, exist_ok=True)
    for f in glob.glob(os.path.join(d, '*.txt')) + glob.glob(os.path.join(d, 'uso.json')):
        shutil.copy2(f, dst)

json.dump(dict(summary=summary_rows, codes=CODES, hum={c: HUM[c] for c in CODES}, reco={c: RECO[c] for c in CODES},
               runs={cfg: {str(r): {c: dict(P1=round(p1(s), 2), P2=round(p2(s), 2)) for c, s in run.items()} for r, run in runs.items()} for cfg, runs in by_config.items()},
               meta=meta, costs=cost_rows),
          open(os.path.join(HERE, 'resumen_export.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print('configuraciones:', len(summary_rows), '| correcciones:', len(rows))
