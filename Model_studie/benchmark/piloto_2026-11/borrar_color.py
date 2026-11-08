# 08-nov-2026: borra la tinta del corrector (rojo, magenta, morado) de exámenes en
# color y rearma el PDF. Es la misma regla de limpiar.cjs, que se validó en el
# piloto de EDO (ninguna corrección citó al corrector), pero sobre una carpeta de
# PDF cualquiera: tono ≥ 280° o < 25° con saturación suficiente, dilatado 2 px,
# sin tocar la tinta azul que lo roza. No sirve para hojas en gris (tapar_nota.py).
#
# Uso: python borrar_color.py <carpeta de PDF> <carpeta de salida>
#   Extrae las imágenes de cada página con pdfimages (Poppler) a su resolución
#   original. Requiere Pillow y numpy. No imprime nombres de archivo.
import os, subprocess, sys, tempfile
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

def clean(im):
    a = np.asarray(im.convert('RGB')).astype(np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1); d = mx - mn
    ok = (mx >= 0.12) & (d >= 0.08) & (d / np.maximum(mx, 1e-6) >= 0.15)
    dd = np.maximum(d, 1e-6)
    h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4))
    h = (h * 60 + 360) % 360
    mask = ok & ((h >= 280) | (h < 25))
    dil = mask.copy()
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            dil |= np.roll(np.roll(mask, dy, 0), dx, 1)
    R, G, B = (a[..., i] * 255 for i in range(3))
    blue = (B > R + 25) & (B > G + 10)
    kill = dil & ~blue
    out = (a * 255).astype(np.uint8); out[kill] = 255
    return Image.fromarray(out), kill.mean()

files = sorted(f for f in os.listdir(SRC) if f.lower().endswith('.pdf'))
tot = []
for idx, f in enumerate(files):
    tmp = tempfile.mkdtemp()
    subprocess.run(['pdfimages', '-j', os.path.join(SRC, f), os.path.join(tmp, 'p')], check=True)
    imgs = sorted(p for p in os.listdir(tmp) if p.lower().endswith(('.jpg', '.png', '.ppm', '.pbm')))
    pages = []
    for p in imgs:
        im, frac = clean(Image.open(os.path.join(tmp, p))); pages.append(im); tot.append(frac)
    pages[0].save(os.path.join(OUT, f), save_all=True, append_images=pages[1:], resolution=206)
    print(f'examen {idx}: {len(pages)} páginas', flush=True)
print(f'listo: {len(files)} exámenes; píxeles borrados en promedio {100 * sum(tot) / len(tot):.2f} %')
