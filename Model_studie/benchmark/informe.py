# Genera RESULTADOS.md (todas las tablas, calculadas desde los datos) y copia
# los scripts a la carpeta destino. Correr después de exportar.py.
#
#   python informe.py "<carpeta destino>"
import csv, glob, io, json, math, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEST = sys.argv[1]
R = json.load(open(os.path.join(HERE, 'resumen_export.json'), encoding='utf-8'))
S = {s['config']: s for s in R['summary']}
CODES = R['codes']


def n(v, d=2, sign=False):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return '—'
    s = f'{v:+.{d}f}' if sign else f'{v:.{d}f}'
    return s.replace('.', ',').replace('-', '−')


def table(header, rows):
    out = ['| ' + ' | '.join(header) + ' |', '|' + '|'.join(['---'] * len(header)) + '|']
    out += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
    return '\n'.join(out)


def short(label):
    return label.split(' — ')[0]


def row(cfg, name=None):
    s = S[cfg]
    k = n(s['kappa_aprobado'])
    if s['corridas_completas'] > 1:
        k += f" ({n(s['kappa_min'])} a {n(s['kappa_max'])})"
    return [name or short(s['etiqueta']), s['examenes'], s['corridas_completas'] or f"parcial ({s['corridas_con_datos']})",
            n(s['error_abs_pregunta']), f"{n(s['pct_pregunta_dentro_1'], 0)} %", f"{n(s['sesgo_P1'], 2, True)} / {n(s['sesgo_P2'], 2, True)}",
            f"{n(s['sesgo_total'], 2, True)} / {n(s['error_abs_total'])}", n(s['icc_total']), f"{n(s['pct_nota_dentro_0_5'], 0)} %",
            f"{n(s['aprueba_ia'], 1)} (h. {n(s['aprueba_humano'], 0)})", k, n(s['f1_aprobado'])]


HEAD = ['Configuración', 'Pruebas', 'Corridas completas', 'Error por pregunta (6 pts)', 'Por pregunta dentro de ±1', 'Sesgo P1 / P2', 'Total: sesgo / error (12 pts)', 'ICC del total', 'Nota final dentro de ±0,5', 'Aprueba la IA', 'Kappa de aprobado', 'F1 de aprobado']

base_cfgs = ['base:gemini-3.5-flash', 'app:gemini-3.8-flash', 'app:gemini-3.7-flash', 'app:gemini-3-flash-preview', 'app:claude-sonnet-5', 'app:gemini-3.6-flash',
             'app:gpt-6-luna', 'app:gemini-3.5-flash-lite', 'app:claude-sonnet-4-6', 'app:gemini-3.1-flash-lite', 'app:claude-haiku-4-5']
base_cfgs = sorted([c for c in base_cfgs if c in S], key=lambda c: S[c]['error_abs_pregunta'])
cal_cfgs = [c for c in ['base:gemini-3.5-flash', 'var:guia2', 'var:altares', 'var:dospasos', 'var:herramientas'] if c in S]
cal_names = {'base:gemini-3.5-flash': 'Base (PDF directo, una llamada)', 'var:guia2': 'Guía de corrección ajustada', 'var:altares': 'PDF en resolución alta',
             'var:dospasos': 'Dos pasos (transcribir y puntuar)', 'var:herramientas': 'Dos pasos + herramientas'}
bed_cfgs = sorted([c for c in S if c.startswith('var:b-')], key=lambda c: S[c]['error_abs_pregunta'])
tr_cfgs = sorted([c for c in S if c.startswith('var:t-')], key=lambda c: S[c]['error_abs_pregunta'])

var_rows = []
for c in base_cfgs + [x for x in cal_cfgs if x not in base_cfgs]:
    s = S[c]
    if s['corridas_completas'] > 1:
        var_rows.append([cal_names.get(c, short(s['etiqueta'])) if c.startswith('var:') else short(s['etiqueta']), s['corridas_completas'], n(s['cambio_medio_total_entre_corridas']), n(s['cambio_max_total_entre_corridas'], 1),
                         f"{n(s['pct_subpreguntas_identicas'], 0)} %", f"{n(s['error_pregunta_min'])} a {n(s['error_pregunta_max'])}", n(s['error_pregunta_promediando_corridas']), n(s['error_total_promediando_corridas'])])

runs = R['runs']
def totals(cfg):
    out = []
    for c in CODES:
        vals = [runs[cfg][r][c]['P1'] + runs[cfg][r][c]['P2'] for r in sorted(runs[cfg], key=int) if c in runs[cfg][r]]
        out.append(' / '.join(n(v, 1) for v in vals) if vals else '—')
    return out
tot_cfgs = [('Corrector humano', None)] + [(short(S[c]['etiqueta']), c) for c in base_cfgs] + [(cal_names[c], c) for c in cal_cfgs if c != 'base:gemini-3.5-flash']
tot_rows = []
for name, c in tot_cfgs:
    tot_rows.append([name] + ([n(sum(R['hum'][x]), 1) for x in CODES] if c is None else totals(c)))

costs = [r for r in R['costs']]
trq = []
qf = os.path.join(DEST, 'datos', 'transcriptores_calidad.csv')
if os.path.exists(qf):
    trq = list(csv.DictReader(open(qf, encoding='utf-8-sig')))

ANTH = n(sum(float(c[8]) for c in costs if c[0].startswith('app') and 'Claude' in str(c[1])) + 0.05 * 4, 1)
hum_rows = [[c, n(R['hum'][c][0], 1), n(R['hum'][c][1], 1), n(sum(R['hum'][c]), 1), n(1 + sum(R['hum'][c]) / 2, 2), n(R['reco'][c][0], 1), n(R['reco'][c][1], 1), n(sum(R['reco'][c]), 1)] for c in CODES]

md = f"""# Resultados del benchmark de corrección con IA — Prueba 1 de Álgebra Lineal

Mediciones hechas entre el 3 y el 12 de octubre de 2026 para el objetivo específico 7 (validación) del Proyecto de Título. Todas las tablas de este archivo se calculan desde los archivos de `datos/` con `scripts/exportar.py` e `scripts/informe.py`; si se agregan corridas, se regeneran.

**Estado de estos datos: calibración, no validación.** Son 8 pruebas, una sola evaluación y un solo corrector humano, y las decisiones (modelo, escala, variantes) se tomaron mirando estas mismas pruebas. Sirven para elegir qué probar y para describir el método; el resultado que se reporte como validación debe salir de un conjunto de pruebas no visto.

## 1. Datos y método

- **Pruebas:** 8 exámenes reales de la Prueba 1 de Álgebra Lineal (semestre 2026-10), escaneados con celular, de 2 a 9 páginas. Se anonimizaron tapando nombre y RUT en cada página; se identifican como A1…A8. Ningún archivo de esta carpeta contiene nombres ni RUT.
- **Incidente de anonimización (detectado el 12 de octubre):** la última página del examen A2 está rotada 90° y su encabezado, con nombre y RUT, corre vertical por el borde; no quedó tapado en la primera versión anonimizada. Esa página se envió así a los proveedores de IA (Anthropic, OpenAI, Google y Amazon Bedrock) en todas las corridas del 3 al 12 de octubre, y quedó en las copias del examen subidas al almacenamiento. Se detectó al revisar las transcripciones (dos modelos copiaron el encabezado). Se corrigió el archivo anonimizado y se eliminó el dato de las transcripciones, de la base local y de esta carpeta. Lección para el método: revisar cada página después de tapar, también las rotadas, y buscar automáticamente nombres y RUT en lo que devuelve la IA.
- **Pauta:** la oficial del curso, con 8 subpreguntas (P1.a.i, P1.a.ii, P1.b.i, P1.b.ii, P2.a.i, P2.a.ii, P2.b.i, P2.b.ii) y 12 puntos: 6 por pregunta.
- **Referencia humana:** la planilla de notas del curso, que trae una nota de 1 a 7 por P1 y por P2 (no por subpregunta). Se pasó a puntos como nota − 1. La hoja "Recorrección" es una segunda referencia, no independiente de la primera.
- **Nota final:** escala del curso, nota = 1 + total / 2 (equivale a exigencia del 50 %). Aprobado: nota ≥ 4,0.
- **Corrección con IA:** el flujo de la app (Agente de pauta → Router → Grader). El Grader devuelve un puntaje por subpregunta; el puntaje de P1 y de P2 es la suma de sus subpreguntas. Una "corrida" es corregir las 8 pruebas una vez.
- **Unidad de análisis:** la pregunta (P1 y P2 por separado, 16 observaciones por corrida), porque el total esconde errores de signo contrario que se compensan.

### Medidas

| Medida | Qué mide |
|---|---|
| Error por pregunta | Promedio de la diferencia absoluta IA − humano en P1 y en P2, en puntos (cada pregunta vale 6) |
| Por pregunta dentro de ±1 | Porcentaje de preguntas en que la IA quedó a 1 punto o menos del humano |
| Sesgo | Promedio de IA − humano con signo: positivo = la IA pone más puntaje |
| Total: sesgo / error | Lo mismo sobre el puntaje total (12 puntos) |
| ICC del total | Correlación intraclase de acuerdo absoluto, ICC(2,1), entre el total de la IA y el del humano |
| Nota final dentro de ±0,5 | Porcentaje de pruebas en que la nota de la IA quedó a 0,5 o menos de la del humano |
| Kappa y F1 de aprobado | Acuerdo en la decisión aprobado/reprobado. Con 8 pruebas y 2 aprobados reales, un solo cambio lo mueve mucho |
| Cambio entre corridas | Diferencia entre el total más alto y el más bajo que el mismo modelo dio a la misma prueba, promediada sobre las 8 pruebas |

### Referencia humana

{table(['Examen', 'P1 (pts)', 'P2 (pts)', 'Total (pts)', 'Nota final', 'Recorrección P1', 'Recorrección P2', 'Recorrección total'], hum_rows)}

Entre la hoja original y la recorrección cambiaron 3 de las 8 pruebas; la diferencia media del total es de 0,30 puntos.

## 2. Comparación de modelos (configuración base: PDF directo, una llamada)

Promedio de las corridas completas de cada modelo. Ordenado por error por pregunta.

{table(HEAD, [row(c) for c in base_cfgs])}

Notas:
- GPT-6 Luna corrigió 6 de 8 pruebas (cuota gratuita de OpenAI agotada): sus cifras no son comparables directamente con las de 8 pruebas.
- Gemini 3.1 Pro y GPT-6 Sol no se pudieron correr (sin cuota gratuita o sin crédito).
- La fila de Gemini 3.5 Flash reúne 3 corridas completas con la misma configuración: una guardada en la app y dos del 11 de octubre.

## 3. Variación entre corridas del mismo modelo

{table(['Configuración', 'Corridas completas', 'Cambio medio del total (pts)', 'Cambio máximo (pts)', 'Subpreguntas con el mismo puntaje en todas las corridas', 'Error por pregunta (mín. a máx.)', 'Error por pregunta promediando corridas', 'Error del total promediando corridas'], var_rows)}

## 4. Total por prueba y por corrida (puntos sobre 12)

{table(['Configuración'] + CODES, tot_rows)}

## 5. Calibración con Gemini 3.5 Flash (11 y 12 de octubre)

Variantes probadas sobre las mismas 8 pruebas para acercar la IA al corrector.

{table(HEAD, [row(c, cal_names[c]) for c in cal_cfgs])}

| Variante | En qué consiste |
|---|---|
| Base | El flujo de la app: una llamada con la pauta y el examen en PDF |
| Guía de corrección ajustada | Dos reglas nuevas en la guía de la asignatura: resultado final incorrecto no da más de un cuarto del puntaje; el arrastre de error se descuenta una sola vez (`crudos/guia_al_v2.txt`) |
| PDF en resolución alta | La misma llamada pidiendo a Gemini leer el PDF con más detalle de imagen |
| Dos pasos | Una llamada transcribe el examen a texto sin corregir; otra puntúa la transcripción con la pauta |
| Dos pasos + herramientas | Como la anterior, y el modelo puede llamar funciones de cálculo exacto (comparar matrices, verificar un producto, aplicar operaciones entre filas) |

### Revisión manual de dos casos (A1 y A8, pregunta P1.b.ii: inversa de una matriz)

- **A1:** el resultado del alumno coincide con la pauta en 4 de 9 elementos (solo la tercera fila completa). Una corrida de la IA lo describió como "desarrollo impecable y resultado correcto" (2 de 2) y otra como "múltiples errores aritméticos" (0,5 de 2). El corrector humano dio 0,3 puntos en toda la P1.
- **A8:** el alumno usa el valor correcto del parámetro, pero la columna central de su inversa está mal (6 de 9 elementos correctos), aunque él mismo "verifica" que el producto da la identidad. Una corrida de la IA dijo "calcula la inversa para otro valor del parámetro" y otra "cálculo perfecto". El 3,5 del corrector en P1 calza con 1 + 1 + 1 + 0,5.
- Con herramientas, el modelo comparó la inversa de A8 con la de la pauta, recibió "6 de 9 elementos iguales, columna 2 distinta" y puntuó 0,5 de 2.

### Uso de las herramientas (una corrida, 8 pruebas)

11 llamadas en total, una o dos por prueba: 7 a `comparar_matrices` y 4 a `verificar_producto`; ninguna a `aplicar_operaciones_fila`; ninguna dio error. Detalle en `datos/herramientas_llamadas.csv`.

## 6. Modelos baratos y abiertos como puntuadores (Amazon Bedrock, 12 de octubre)

Cada modelo recibió exactamente la misma entrada: las 8 transcripciones hechas con Gemini 3.5 Flash y la pauta como texto, con las herramientas disponibles. Una corrida por modelo.

{table(HEAD, [row('var:herramientas', 'Gemini 3.5 Flash (referencia)')] + [row(c, S[c]['etiqueta'].replace('Puntúa ', '').split(' (')[0]) for c in bed_cfgs])}

Notas:
- Llama 4 Maverick devolvió la plantilla vacía (puntaje 0, sin desglose) en 5 de 8 pruebas; la fila usa solo las 3 que sí puntuó.
- Nova Pro y Nova 2 Lite quedaron con 6 pruebas: en las otras la respuesta no traía un JSON utilizable.
- Gemma 3 27B no admite herramientas; Llama 4 Scout y Maverick las tenían disponibles y no las llamaron. Nova Lite las llamó 38 veces y aun así sobrepuntuó.

## 7. Modelos baratos y abiertos como transcriptores (12 de octubre)

Cada modelo transcribió las 8 pruebas, una página por llamada (los modelos de Bedrock leen imágenes, no PDF). La fidelidad se midió buscando en cada transcripción los resultados que el alumno escribió y que se verificaron a mano contra la hoja: las tres filas de la inversa de A1, las tres de la inversa de A8 y la columna final de A8 (7 comprobaciones).

{table(['Transcriptor', 'Exámenes transcritos', 'Resultados verificados hallados', 'Similitud con la transcripción de Gemini 3.5 Flash', 'Costo por examen (US$)', 'Segundos por examen'],
       [[t['transcriptor'], t['examenes_transcritos'], t['filas_verificadas_halladas'] or '—', (t['similitud_con_gemini_3_5_flash'] or '—').replace('.', ','), str(t['costo_medio_usd_por_examen']).replace('.', ','), str(t['segundos_medios_por_examen']).replace('.', ',')] for t in trq]) if trq else '(sin datos)'}

Lectura: solo Gemini 3.5 Flash copió exactos los 7 resultados verificados. Los demás cambian números (por ejemplo, Llama 4 Maverick transcribió para A8 una inversa completamente distinta de la que escribió el alumno). Con esa calidad de lectura no se corrió el puntaje sobre esas transcripciones. La comprobación cubre solo dos pruebas y los resultados finales, no la transcripción completa. {('Con el puntaje de Gemini 3.5 Flash sobre esas transcripciones:' + chr(10) + chr(10) + table(HEAD, [row(c, S[c]['etiqueta']) for c in tr_cfgs])) if tr_cfgs else ''}

## 8. Costos y tiempos

{table(['Origen', 'Configuración', 'Correcciones', 'Fallidas', 'Tokens de entrada (media)', 'Tokens de salida (media)', 'Segundos (media)', 'Costo medio (US$)', 'Costo total (US$)', 'Nota'],
       [[c[0], c[1], c[2], c[3], c[4], c[5], str(c[6]).replace('.', ','), str(c[7]).replace('.', ','), str(c[8]).replace('.', ','), c[9]] for c in costs])}

- Las filas "app (registro de ejecuciones)" cuentan todas las llamadas al Grader que quedaron en el registro de la base local. La de Gemini 3.5 Flash incluye también las corridas de calibración y las transcripciones del 11 y 12 de octubre, que aparecen además en las filas "experimento": no sumar ambas.
- Agente de pauta (una vez por evaluación): US$0,05 con Sonnet 4.6, unos 21 a 27 segundos.
- Corrección en dos pasos con herramientas: US$0,04 de transcripción más US$0,067 de puntaje, unos US$0,11 por prueba.
- Sección de 60 alumnos, una evaluación (estimación a partir del costo medido por prueba): Gemini 3.8 Flash US$0,6; Gemini 3.5 Flash US$2; Sonnet 5 US$3,2; Sonnet 4.6 US$5,4; dos pasos con herramientas US$6,5.
- Gasto total de las mediciones, según el registro: Anthropic US${ANTH} (27 de septiembre al 4 de octubre, hasta agotar el saldo), Gemini con facturación US$2,9 (11 y 12 de octubre) y Bedrock unos US$0,5 (12 de octubre, precios sin verificar). Las corridas del 10 de octubre y parte de las del 11 usaron el nivel gratuito de Gemini. Detalle en `datos/costos_y_tiempos.csv` y `datos/ejecuciones.csv`.

## 9. Hallazgos

1. **El total esconde errores que se compensan.** Con Sonnet 4.6, la prueba A3 calza exacto en el total (5,6 contra 5,6) con +2,0 en P1 y −2,0 en P2. La comparación debe hacerse por pregunta.
2. **La mayoría de los modelos sobrepuntúa P1** (entre +0,6 y +1,5 puntos). La familia Gemini 3.5 a 3.8 Flash no. La revisión manual de A1 y A8 mostró que el corrector humano tenía razón: la IA da por bueno un resultado sin compararlo con el de la pauta.
3. **Gemini 3.5 Flash es el modelo más cercano al corrector** en la configuración base (error por pregunta 0,49), por delante de modelos más nuevos y más baratos de su misma familia y de los Claude Sonnet.
4. **El modelo discrepa consigo mismo casi tanto como con el corrector.** Con Gemini 3.5 Flash el total de una misma prueba cambia 1,2 puntos en promedio entre corridas, y el error contra el humano es de 0,8. Promediar tres corridas baja el error por pregunta de 0,49 a 0,43.
5. **Cambiar las reglas de puntaje o la resolución no ayudó.** La guía ajustada quedó dentro del ruido y la resolución alta empeoró el resultado.
6. **Separar leer de juzgar, y darle herramientas al juicio, es lo único que redujo el error del total** (0,47 contra 0,78 de la base) y dejó el sesgo en cero en P1 y P2. Es una sola corrida: falta medir su variación.
7. **El Kappa de aprobado no discrimina con esta muestra.** Sonnet 4.6 obtuvo 0,71 en una corrida y 0,20 en otra. Con 8 pruebas y 2 aprobados reales no se puede afirmar la meta de Kappa > 0,61.
8. **Barato no es bueno.** Haiku 4.5, los Gemini Flash Lite, Llama 4, Gemma 3 y Amazon Nova sobrepuntúan entre 1,3 y 5,9 puntos de 12 y aprueban a casi todos; como transcriptores cambian los números que escribió el alumno.
9. **El total que declara la IA no coincide con la suma de su propio desglose** (en la demo: 8,4 declarado contra 5,6 sumado). La nota debe salir de la suma por pregunta.
10. **La escala del curso no era la de la app:** el curso usa nota = 1 + puntos por pregunta; la app usaba exigencia del 60 %. Se cambió el valor por defecto a 50 %.

## 10. Limitaciones

- 8 pruebas, una evaluación, una asignatura, un corrector humano. Sin puntaje humano por subpregunta.
- Varias configuraciones tienen una sola corrida, y algunas quedaron incompletas por cuotas, saldo o errores del proveedor (indicado en cada tabla).
- Las decisiones se tomaron mirando estas pruebas: los números son optimistas respecto de pruebas nuevas.
- La recorrección no es un segundo corrector independiente; no hay medida del acuerdo entre dos humanos.
- Los precios de Bedrock son aproximados y no se verificaron contra la lista de AWS.
- Una página de un examen (A2) se envió a los proveedores con el nombre y RUT del alumno visibles, por un error de anonimización corregido el 12 de octubre (ver sección 1).
- El nivel gratuito de Gemini, usado el 10 de octubre, puede usar los datos enviados; los exámenes iban anonimizados.

## 11. Cronología

| Fecha | Qué se midió |
|---|---|
| 27-sep | Demostración del Hito 1: una prueba, tres correcciones con Sonnet 4.6 (5,9 / 5,6 / 5,6) |
| 03-oct | Primera comparación con el corrector: 8 pruebas con Sonnet 4.6 y Sonnet 5. Escala de notas del curso. Primeros costos medidos |
| 03 y 04-oct | GPT-6 Luna (6 pruebas) y Gemini 3.8 Flash. Repeticiones de Sonnet 5 y Sonnet 4.6. Haiku 4.5. Saldo de Anthropic agotado |
| 10-oct | Seis modelos Gemini en el nivel gratuito; tercera corrida de Gemini 3.8 Flash |
| 11-oct | Repeticiones de los Gemini Flash. Con crédito: ruido de Gemini 3.5 Flash, guía ajustada, resolución alta, dos pasos. Revisión manual de A1 y A8 |
| 12-oct | Dos pasos con herramientas. Modelos de Bedrock como puntuadores y como transcriptores |
"""
io.open(os.path.join(DEST, 'RESULTADOS.md'), 'w', encoding='utf-8', newline='\n').write(md)
print('RESULTADOS.md', len(md), 'caracteres')

# ── Scripts ──────────────────────────────────────────────────────────────────
SC = os.path.join(DEST, 'scripts'); os.makedirs(SC, exist_ok=True)
for f in ['anonimizar.py', 'flujo.mjs', 'reps.mjs', 'lote.mjs', 'demo.mjs', 'stats.py', 'bench.py', 'variantes.py', 'comparar.py', 'tres.py', 'cuatro.py',
          'calidad_transcripcion.py', 'transcribir_bedrock.mjs', 'volcar_bd.cjs', 'exportar.py', 'informe.py']:
    p = os.path.join(HERE, f)
    if os.path.exists(p):
        shutil.copy2(p, SC)
# cruce.py trae los datos con que se ubicó a cada alumno en la planilla: se copia sin ellos.
s = io.open(os.path.join(HERE, 'cruce.py'), encoding='utf-8').read()
s = re.sub(r"KEYS = \{.*?\n\}\n", "KEYS = {\n    # Datos de identificación eliminados de esta copia. En la corrida original, cada código A1..A8\n    # tenía aquí los dígitos del RUT y palabras del nombre leídos del encabezado del examen,\n    # usados solo para ubicar la fila en la planilla de notas.\n    # 'A1': ('<dígitos del RUT>', ['<nombre>', '<apellido>']),\n}\n", s, flags=re.S)
assert not re.search(r"\d{8}", s.split('STUDENT_CODE')[0]), 'quedaron dígitos de RUT'
io.open(os.path.join(SC, 'cruce.py'), 'w', encoding='utf-8', newline='\n').write(s)
REPO = r'C:\Users\marti\Desktop\Computacion\SA\sa\src\lib'
for f in ['bench.tmp.test.ts', 'variantes.tmp.test.ts', 'transcribe.tmp.test.ts', 'herramientas.tmp.test.ts', 'bedrock.tmp.test.ts']:
    p = os.path.join(REPO, f)
    if os.path.exists(p):
        shutil.copy2(p, os.path.join(SC, f))
print('scripts:', len(os.listdir(SC)))
