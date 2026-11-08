# 08-nov-2026: tapa las anotaciones del corrector en exámenes escaneados en gris.
#
# El borrado por color (limpiar.cjs) no sirve en las hojas de Álgebra Lineal
# escaneadas en gris (en la Prueba 1, 170 de 232 exámenes son enteros en gris y
# 54 mezclan hojas en gris y en color). Aquí cada página se manda a Gemini, que
# devuelve las cajas (box_2d, 0–1000) de lo que escribió el corrector: la nota
# «x/6», puntajes parciales («+0,5 pts»), ticks, cruces y comentarios. Las cajas
# se rellenan de blanco con un margen y se rearma el PDF.
#
# Las cajas grandes (más de MAX_AREA de la página) no se tapan, porque suelen
# ser cruces sobre el desarrollo del alumno: se informan para revisarlas a mano.
#
# Solo se tapan los puntajes (y las marcas que traen un número, como «✓+1»); los ✓, ✗ y
# comentarios se dejan, porque suelen estar encima de la respuesta del alumno o se
# confunden con sus notas, y taparlos borraría lo que hay que corregir.
# Con --audit, cada página tapada vuelve a pasar por el detector y se cuentan los
# puntajes que siguen visibles (medida aproximada de lo que se escapó).
#
# Uso: python tapar_nota.py <carpeta de PDF> <carpeta de salida> <carpeta de trabajo> [--model gemini-3.6-flash] [--audit]
#   Lee GEMINI_API_KEY del entorno o de sa/.env. Requiere Pillow y pdftoppm (Poppler).
#   En la carpeta de trabajo deja registro.json (por examen, con índice y no con
#   nombre: los nombres de archivo llevan nombre y RUT) y una vista antes/después
#   por examen con las cajas marcadas, para revisar.
import base64, json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error
from PIL import Image, ImageDraw

args = sys.argv[1:]
MODEL = 'gemini-3.6-flash'
if '--model' in args:
    i = args.index('--model'); MODEL = args[i + 1]; del args[i:i + 2]
AUDIT = '--audit' in args
if AUDIT: args.remove('--audit')
SRC, OUT, WORK = args[0], args[1], args[2]
DPI = 110
PAD = 0.012        # margen alrededor de cada caja, como fracción del lado
MAX_AREA = 0.04    # cajas más grandes que esto no se tapan
PRICE_IN, PRICE_OUT = 0.75, 3.75  # US$ por millón de tokens (Gemini 3.6 Flash, hasta el 31-dic-2026)

def api_key():
    if os.environ.get('GEMINI_API_KEY'): return os.environ['GEMINI_API_KEY']
    env = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '.env')
    for line in open(env, encoding='utf-8'):
        m = re.match(r'\s*GEMINI_API_KEY\s*=\s*"?([^"\s]+)', line)
        if m: return m.group(1)
    sys.exit('Falta GEMINI_API_KEY')
KEY = api_key()

PROMPT = """Esta es una página escaneada de una prueba universitaria resuelta a mano por un alumno y corregida después por un ayudante, con otro lápiz y otra letra.
Localiza las anotaciones del corrector, no las del alumno:
- puntaje: cualquier número que asigne puntos, por ejemplo «1,5/6», «2,75/6», «3/6», «+0,5 pts», «(+)1 pts», «-1», «1pt», «√0,5», y los puntajes por parte al final de una pregunta, como «a) 2», «b) 1,7», «0,7)» o «c) 0», que suelen ir con trazo más claro o en el margen;
- comentario: palabras o frases breves del corrector;
- marca: ticks (✓), cruces o X de corrección, círculos o subrayados.
Reglas para las cajas:
- Cada caja debe ser ajustada y contener solo la anotación del corrector. Si la anotación toca o se superpone con lo que escribió el alumno (por ejemplo, un puntaje escrito al lado de su respuesta), encierra solo el puntaje, sin la respuesta del alumno.
- Una caja por anotación: si un puntaje y una cruz están juntos, son dos cajas.
- No marques el desarrollo del alumno, sus respuestas («a = 0», «x = 2»), sus tachaduras, su nombre ni el número de hoja («N° 3»).
Si no hay anotaciones del corrector, devuelve [].
Responde solo JSON: [{"box_2d": [ymin, xmin, ymax, xmax], "tipo": "puntaje|comentario|marca", "texto": "lo que dice", "toca_alumno": true|false}], con coordenadas normalizadas de 0 a 1000."""
MASK_TYPES = {'puntaje'}
# Las marcas (✓, ✗) suelen estar encima de la respuesta y los comentarios se confunden con
# notas del alumno: se dejan, salvo una marca con un número («✓+1», «✗+0,5») que no toque al alumno.
def should_mask(bx):
    if bx.get('tipo') in MASK_TYPES: return True
    return bx.get('tipo') == 'marca' and bool(re.search(r'\d', str(bx.get('texto', '')))) and not bx.get('toca_alumno')

def detect(jpeg_bytes):
    body = {
        'contents': [{'parts': [{'inline_data': {'mime_type': 'image/jpeg', 'data': base64.b64encode(jpeg_bytes).decode()}}, {'text': PROMPT}]}],
        'generationConfig': {'responseMimeType': 'application/json', 'thinkingConfig': {'thinkingLevel': 'LOW'}, 'mediaResolution': 'MEDIA_RESOLUTION_HIGH'},
    }
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent'
    for attempt in range(4):
        req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-goog-api-key': KEY})
        try:
            r = json.load(urllib.request.urlopen(req, timeout=120)); break
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 3: time.sleep(5 * 2 ** attempt); continue
            raise RuntimeError(f'HTTP {e.code}: {e.read()[:300]!r}')
    text = ''.join(p.get('text', '') for p in r['candidates'][0]['content']['parts'] if not p.get('thought'))
    text = re.sub(r'^```(?:json)?|```$', '', text.strip()).strip()
    boxes = json.loads(text or '[]')
    u = r.get('usageMetadata', {})
    return boxes, u.get('promptTokenCount', 0), u.get('candidatesTokenCount', 0) + u.get('thoughtsTokenCount', 0)

os.makedirs(OUT, exist_ok=True); os.makedirs(WORK, exist_ok=True)
log = {'modelo': MODEL, 'dpi': DPI, 'examenes': []}
tin = tout = 0
files = sorted(f for f in os.listdir(SRC) if f.lower().endswith('.pdf'))
for idx, f in enumerate(files):
    tmp = tempfile.mkdtemp()
    subprocess.run(['pdftoppm', '-r', str(DPI), '-jpeg', '-jpegopt', 'quality=85', os.path.join(SRC, f), os.path.join(tmp, 'p')], check=True)
    pages = sorted((p for p in os.listdir(tmp) if p.endswith('.jpg')), key=lambda p: int(re.findall(r'\d+', p)[-1]))
    out_pages, prev, entry = [], [], {'examen': idx, 'paginas': []}
    for p in pages:
        im = Image.open(os.path.join(tmp, p)).convert('RGB'); W, H = im.size
        boxes, a, b = detect(open(os.path.join(tmp, p), 'rb').read()); tin += a; tout += b
        clean = im.copy(); d = ImageDraw.Draw(clean)
        show = im.copy(); ds = ImageDraw.Draw(show)
        pg = {'cajas': [], 'grandes_sin_tapar': []}
        for bx in boxes:
            try: y0, x0, y1, x1 = [float(v) / 1000 for v in bx['box_2d']]
            except Exception: continue
            area = max(0, x1 - x0) * max(0, y1 - y0)
            rect = (max(0, (x0 - PAD) * W), max(0, (y0 - PAD) * H), min(W, (x1 + PAD) * W), min(H, (y1 + PAD) * H))
            info = {'tipo': bx.get('tipo'), 'texto': str(bx.get('texto', ''))[:40], 'area': round(area, 4), 'toca_alumno': bool(bx.get('toca_alumno'))}
            if not should_mask(bx):
                pg.setdefault('marcas_sin_tapar', []).append(info); ds.rectangle(rect, outline=(0, 120, 255), width=2)
            elif area > MAX_AREA:
                pg['grandes_sin_tapar'].append(info); ds.rectangle(rect, outline=(255, 160, 0), width=4)
            else:
                pg['cajas'].append(info); d.rectangle(rect, fill=(255, 255, 255)); ds.rectangle(rect, outline=(220, 0, 0), width=3)
        if AUDIT:
            import io
            buf = io.BytesIO(); clean.save(buf, 'JPEG', quality=85)
            rest, a, b = detect(buf.getvalue()); tin += a; tout += b
            pg['auditoria_puntajes_visibles'] = [str(x.get('texto', ''))[:40] for x in rest if x.get('tipo') == 'puntaje']
        entry['paginas'].append(pg)
        out_pages.append(clean)
        both = Image.new('RGB', (W * 2 + 10, H), (128, 128, 128)); both.paste(show, (0, 0)); both.paste(clean, (W + 10, 0)); prev.append(both)
    out_pages[0].save(os.path.join(OUT, f), save_all=True, append_images=out_pages[1:], resolution=DPI)
    sheet_h = sum(x.height for x in prev); sheet = Image.new('RGB', (prev[0].width, sheet_h), (128, 128, 128)); y = 0
    for x in prev: sheet.paste(x, (0, y)); y += x.height
    sheet.thumbnail((1600, 1600 * len(prev))); sheet.save(os.path.join(WORK, f'revision_{idx:03d}.jpg'), quality=70)
    log['examenes'].append(entry)
    n = sum(len(pg['cajas']) for pg in entry['paginas']); g = sum(len(pg['grandes_sin_tapar']) for pg in entry['paginas'])
    aud = sum(len(pg.get('auditoria_puntajes_visibles', [])) for pg in entry['paginas'])
    print(f'examen {idx}: {len(pages)} páginas, {n} cajas tapadas, {g} grandes sin tapar' + (f', auditoría: {aud} puntajes aún visibles' if AUDIT else ''), flush=True)
log['tokens_entrada'], log['tokens_salida'] = tin, tout
log['costo_usd'] = round((tin * PRICE_IN + tout * PRICE_OUT) / 1e6, 4)
json.dump(log, open(os.path.join(WORK, 'registro.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f"listo: {len(files)} exámenes, US$ {log['costo_usd']}")
