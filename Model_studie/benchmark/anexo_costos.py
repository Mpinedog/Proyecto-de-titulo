# 07-nov-2026: anexo de costos por modelo (acuerdo de la reunión del 4-nov).
#
# Compara lo que costaría corregir una prueba con cada modelo del catálogo de la
# app, con la misma tarea (la Prueba 1 de Álgebra Lineal, 8 exámenes escaneados).
# Precios: los del catálogo de la app (sa/src/lib/models.ts), que se leen de ahí
# para no desincronizarse. Tokens: los medidos en el registro de ejecuciones de
# cada modelo; para los modelos que no llegaron a corregir (Opus, GPT-6 Sol y
# Astra) se estiman con los de un modelo del mismo proveedor y se marcan como
# estimados. El costo depende sobre todo de los tokens de salida, que varían
# con cuánto escribe cada modelo, así que los estimados son orientativos.
#
# Uso: python anexo_costos.py <ruta a sa/src/lib/models.ts> [--md salida.md] [--tex salida.tex]
import re, sys

args = sys.argv[1:]
def opt(name):
    if name in args:
        i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
md_out, tex_out = opt('--md'), opt('--tex')
models_ts = open(args[0], encoding='utf-8').read()

PRICES = {}
for m in re.finditer(r'id:\s*"([^"]+)"[\s\S]*?label:\s*"([^"]+)"[\s\S]*?pricing:\s*\{\s*input:\s*([\d.]+),\s*output:\s*([\d.]+)', models_ts):
    PRICES[m.group(1)] = (m.group(2), float(m.group(3)), float(m.group(4)))

# (modelo, tokens de entrada, tokens de salida, origen de los tokens, error por pregunta medido o None, nota)
# Error por pregunta: puntos sobre 6, configuración base (PDF directo), promedio de las corridas.
M10 = 'medido, registro de ejecuciones 3–12 oct'
ROWS = [
    ('gemini-3.6-flash', 4848, 2910, 'medido, 5 corridas del 3-nov', 0.64, ''),
    ('gemini-3.8-flash', 5960, 1547, M10, 0.73, ''),
    ('gemini-3.7-flash', 5880, 1622, M10, 0.81, ''),
    ('gemini-3-flash-preview', 5987, 1067, M10, 0.81, ''),
    ('gemini-3.5-flash-lite', 5962, 860, M10, 1.06, ''),
    ('gemini-3.1-flash-lite', 5682, 2018, M10, 1.29, ''),
    ('gemini-3.1-pro-preview', 5781, 2647, 'medido, 3 corridas del 3-nov (razonamiento bajo)', 0.83, ''),
    ('gemini-3.1-pro-preview', 5781, 10326, 'medido, 3 corridas del 3-nov (razonamiento alto)', 0.88, 'razonamiento alto'),
    ('claude-haiku-4-5', 17605, 3034, M10, 3.02, ''),
    ('claude-sonnet-5', 18420, 3376, M10, 0.86, ''),
    ('claude-sonnet-4-6', 17754, 3511, M10, 1.08, ''),
    ('claude-opus-5', 18420, 3376, 'estimado con los tokens de Sonnet 5', None, ''),
    ('claude-opus-4-8', 18420, 3376, 'estimado con los tokens de Sonnet 5', None, ''),
    ('gpt-6-luna', 18675, 1105, 'medido, 6 correcciones (corridas incompletas)', 0.99, ''),
    ('gpt-6-sol', 18675, 1105, 'estimado con los tokens de GPT-6 Luna', None, ''),
    ('gpt-6-astra', 18675, 1105, 'estimado con los tokens de GPT-6 Luna', None, ''),
]
# Configuración de producción de Álgebra Lineal: dos pasos con Gemini 3.6 Flash
# (medición del 31-oct, MEDICION_COSTOS.md): Ingesta + Grader por prueba.
PROD = [('Ingesta', 4389, 2970), ('Grader', 6499, 2162)]
SIZES = [60, 200, 1000]

cost = lambda model, tin, tout: (tin * PRICES[model][1] + tout * PRICES[model][2]) / 1e6
fmt = lambda x: f'{x:.4f}'.replace('.', ',') if x < 0.1 else f'{x:.3f}'.replace('.', ',')
fmt_total = lambda x: f'{x:,.2f}'.replace(',', 'X').replace('.', ',').replace('X', '.')
num = lambda n: f'{n:,}'.replace(',', '.')
dec = lambda x: f'{x:.2f}'.replace('.', ',')

lines = []
P = lines.append
prod_cost = sum(cost('gemini-3.6-flash', i, o) for _, i, o in PROD)
P('# Anexo — costo por modelo de corregir una prueba\n')
P('Generado con `sa/Model_studie/benchmark/anexo_costos.py`. Tarea: la Prueba 1 de Álgebra Lineal (2 preguntas, 12 puntos), exámenes escaneados de 2 a 9 páginas. Precios en US$ por millón de tokens, del catálogo de la aplicación al 07-nov-2026. «Error por pregunta»: diferencia media con el corrector, en puntos sobre 6, con la configuración base (PDF directo, una llamada), sobre los mismos 8 exámenes; es una medida de calibración, no de validación.\n')
P(f'**Configuración de producción (Álgebra Lineal): dos pasos con Gemini 3.6 Flash**: US$ {fmt(prod_cost)} por prueba (Ingesta {num(PROD[0][1])} / {num(PROD[0][2])} tokens + Grader {num(PROD[1][1])} / {num(PROD[1][2])}), error por pregunta 0,47; {fmt_total(prod_cost * 60)} por 60 pruebas, {fmt_total(prod_cost * 200)} por 200 y {fmt_total(prod_cost * 1000)} por 1.000. El precio de Gemini 3.6 Flash es promocional hasta el 31-dic-2026; desde el 1-ene-2027 se duplica (US$ 1,50 / 7,50) y la misma prueba costaría US$ {fmt(2 * prod_cost)}.\n')
P('| Modelo | Precio entrada / salida | Tokens entrada / salida por prueba | Origen de los tokens | US$ por prueba | ' + ' | '.join(f'{n} pruebas' for n in SIZES) + ' | Veces el costo de Gemini 3.6 Flash | Error por pregunta |')
P('|---|---|---|---|---|' + '---|' * len(SIZES) + '---|---|')
base = cost('gemini-3.6-flash', 4848, 2910)
tex_rows = []
for model, tin, tout, src, err, note in ROWS:
    label, pin, pout = PRICES[model]
    c = cost(model, tin, tout)
    name = label + (f' ({note})' if note else '')
    P(f"| {name} | {dec(pin)} / {dec(pout)} | {num(tin)} / {num(tout)} | {src} | {fmt(c)} | " + ' | '.join(fmt_total(c * n) for n in SIZES) + f" | {c / base:.1f}".replace('.', ',') + f" | {dec(err) if err is not None else '—'} |")
    star = '$^{*}$' if src.startswith('estimado') else ''
    ratio = f'{c / base:.1f}'.replace('.', ',')
    err_tex = dec(err) if err is not None else '---'
    tex_rows.append(f"{name}{star} & {dec(pin)} / {dec(pout)} & {fmt(c)} & {fmt_total(c * 200)} & {ratio} & {err_tex} " + r"\\")
P('\nLectura:\n')
P('- Con la misma tarea, Claude Sonnet 5 cuesta unas 5 veces lo que Gemini 3.6 Flash, Sonnet 4.6 unas 7, y Opus 5 o GPT-6 Astra entre 12 y 17 veces. Ninguno de los otros modelos medidos corrigió más cerca del corrector que Gemini 3.6 Flash: el más cercano, Gemini 3.8 Flash (0,73), cuesta parecido y queda más lejos. Gemini 3.5 Flash, que Google atiende con 3.6 Flash, midió 0,49 en las corridas del 10 al 12 de octubre; la diferencia con el 0,64 del 3-nov es la variación entre corridas del mismo modelo.')
P('- Los modelos de Anthropic y OpenAI cobran unas 3 a 4 veces más tokens de entrada por el mismo PDF escaneado (unos 18.000 frente a unos 5.000 a 6.000 de Gemini), y eso pesa tanto como el precio por token.')
P('- Más razonamiento no compensa: Gemini 3.1 Pro con razonamiento alto escribe 4 veces más tokens de salida y cuesta 3 veces más que con razonamiento bajo, y queda más lejos del corrector.')
P('- Los más baratos que Gemini 3.6 Flash (Gemini 3.8 y 3.7 Flash, los Lite, Gemini 3 Flash preview y GPT-6 Luna) corrigen peor, con errores de 0,73 a 1,29. Además, en octubre Gemini 3.8 Flash falló en 66 de 90 intentos (38 por cuota, 28 por saturación) y GPT-6 Luna en 18 de 24 (límite de tokens por minuto). Desde el 7-nov la app reintenta la saturación y el límite por minuto, pero no la cuota.')
P('- Con PDF directo, 200 pruebas con Gemini 3.6 Flash cuestan unos US$ 2,9; en dos pasos, que es como corrige hoy Álgebra Lineal, unos US$ 5,5 (US$ 11 desde 2027).\n')
P('A esto se suma una lectura de la pauta por evaluación (Agente de pauta), del orden de US$ 0,01–0,05, y no se incluyen la caché ni la API de lotes (50 % de descuento, no implementada).')
text = '\n'.join(lines) + '\n'
print(text)
if md_out: open(md_out, 'w', encoding='utf-8').write(text)
if tex_out:
    tex = r'''% Generado con sa/Model_studie/benchmark/anexo_costos.py (07-nov-2026). No editar a mano.
\begin{tablafija}
\centering
\caption{Costo estimado por prueba con cada modelo del catálogo}\label{tab:anexo-costos}
{\small\setstretch{1.0}
\begin{tabularx}{\textwidth}{>{\raggedright\arraybackslash}Xrrrrr}
\toprule
Modelo & Precio (US\$/M, entrada / salida) & US\$ por prueba & 200 pruebas (US\$) & Veces Gemini 3.6 Flash & Error por pregunta \\
\midrule
''' + '\n'.join(tex_rows) + r'''
\bottomrule
\end{tabularx}}
\fuente{Elaboración propia. Precios del catálogo de la aplicación al 7 de noviembre de 2026; tokens del registro de ejecuciones, con la configuración base (PDF directo, una llamada) sobre los 8 exámenes de la Prueba 1 de Álgebra Lineal. $^{*}$Tokens estimados con los de un modelo del mismo proveedor, porque estos modelos no llegaron a corregir (sin saldo o sin cuota). Error por pregunta: diferencia media con el corrector, en puntos sobre 6. La configuración de producción (dos pasos con Gemini 3.6 Flash) cuesta US\$''' + fmt(prod_cost) + r''' por prueba, con un error por pregunta de 0,47.}
\end{tablafija}
'''
    open(tex_out, 'w', encoding='utf-8').write(tex)
