# Anonimiza los 8 exámenes: tapa el nombre/RUT donde aparece en cada página
# (recuadros en fracciones de página: x0, y0, x1, y1) y reconstruye cada PDF
# desde imágenes para no conservar nada del original.
import glob, io, os, shutil
import pymupdf
from PIL import Image, ImageDraw

SRC = r'C:\Users\marti\Desktop\Computacion\SA\pruebas\Pruebas algebra lineal'
OUT = r'C:\Users\marti\Desktop\Computacion\SA\pruebas\anonimizados'
SCR = os.path.dirname(os.path.abspath(__file__))

# índice de archivo (orden alfabético) -> {página (1..): [recuadros]}
BOXES = {
    0: {1: [(0, 0, 0.66, 0.045)], 3: [(0, 0, 0.52, 0.038)], 4: [(0, 0, 0.45, 0.05)], 5: [(0.25, 0, 0.76, 0.034)]},
    # 12-oct-2026: la página 9 está rotada 90° y el encabezado (nombre y RUT) corre vertical por el borde
    # derecho; no se había tapado. Se detectó al revisar las transcripciones.
    1: {1: [(0, 0, 1, 0.035)], 3: [(0, 0, 1, 0.03)], 5: [(0, 0, 1, 0.03)], 7: [(0, 0, 1, 0.03)], 9: [(0.878, 0, 0.94, 1)]},
    3: {1: [(0.70, 0, 1, 0.085)], 2: [(0.70, 0, 1, 0.085)], 3: [(0.70, 0, 1, 0.085)]},
    4: {1: [(0, 0, 0.45, 0.13)], 3: [(0, 0, 0.42, 0.145)], 4: [(0, 0, 0.40, 0.115)], 6: [(0, 0, 0.40, 0.115)], 7: [(0, 0, 0.42, 0.135)]},
    5: {1: [(0, 0, 0.36, 0.078)], 3: [(0, 0, 0.36, 0.058)], 5: [(0, 0.06, 0.42, 0.162)]},
    6: {1: [(0, 0, 0.85, 0.042)], 2: [(0, 0, 0.85, 0.042)]},
    7: {1: [(0, 0, 0.62, 0.045)], 2: [(0, 0, 0.78, 0.032)]},
}

files = sorted(glob.glob(os.path.join(SRC, 'CamScanner*.pdf')))
os.makedirs(OUT, exist_ok=True)
strips = []
for i, f in enumerate(files):
    dest = os.path.join(OUT, f'A{i + 1}.pdf')
    if i == 2:
        shutil.copyfile(os.path.join(OUT, 'examen_demo_anonimizado.pdf'), dest)
    else:
        d = pymupdf.open(f)
        out = pymupdf.open()
        for j, p in enumerate(d, start=1):
            im = Image.open(io.BytesIO(p.get_pixmap(dpi=170).tobytes('png'))).convert('RGB')
            w, h = im.size
            for (x0, y0, x1, y1) in BOXES[i].get(j, []):
                ImageDraw.Draw(im).rectangle([int(w * x0), int(h * y0), int(w * x1), int(h * y1)], fill=(0, 0, 0))
            buf = io.BytesIO()
            im.save(buf, 'JPEG', quality=80)
            page = out.new_page(width=p.rect.width, height=p.rect.height)
            page.insert_image(page.rect, stream=buf.getvalue())
        out.save(dest, garbage=4, deflate=True)
    d2 = pymupdf.open(dest)
    for j, p in enumerate(d2, start=1):
        r = pymupdf.Rect(0, 0, p.rect.width, p.rect.height * 0.19)
        s = Image.open(io.BytesIO(p.get_pixmap(dpi=60, clip=r).tobytes('png'))).convert('RGB')
        ImageDraw.Draw(s).rectangle([0, 0, 50, 12], fill=(255, 255, 0))
        ImageDraw.Draw(s).text((2, 1), f'A{i + 1}-p{j}', fill=(200, 0, 0))
        strips.append(s)
    print(f'A{i + 1}', d2.page_count, 'págs', round(os.path.getsize(dest) / 1e6, 2), 'MB')

cols = 3
per = 21
for k in range(0, len(strips), per):
    grp = strips[k:k + per]
    w = max(s.width for s in grp) + 6
    h = max(s.height for s in grp) + 6
    rows = (len(grp) + cols - 1) // cols
    sheet = Image.new('RGB', (w * cols, h * rows), '#c00')
    for n, s in enumerate(grp):
        sheet.paste(s, ((n % cols) * w, (n // cols) * h))
    sheet.save(os.path.join(SCR, f'verif_all_{k // per}.png'))
    print(sheet.size)
