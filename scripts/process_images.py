#!/usr/bin/env python3
"""Resize/compress raw WhatsApp photos into web assets (1600px max + 640px thumbs, WebP; plus a JPG cover for social previews)."""
import glob, json, os
from PIL import Image, ImageOps
RAW = '/workspace/khan/raw'
OUT = '/workspace/khan/site/public/img'
def files(prefix):
    return sorted(f for f in glob.glob(os.path.join(RAW, prefix + '*')))
P = {k: files(v) for k, v in {'P1': 'P1_', 'P23': 'P2-3_', 'P4': 'P4_', 'P5': 'P5_', 'P7': 'P6_studio_'}.items()}
# order[0] is the cover image (chosen after viewing the photos)
PLAN = {
  'pitsmoor-road-one-bed': ('P1', [1, 0, 2, 3, 4, 5, 6]),
  'studio-a-s3-7he':       ('P23', [1, 0, 2, 3, 4]),
  'studio-b-s3-7he':       ('P23', [6, 5, 7, 8]),
  's11-8de-rooms':         ('P4', [6, 0, 1, 2, 3, 4, 5, 7, 8, 9]),
  's3-9pe-studio-flat':    ('P5', [6, 4, 1, 3, 5, 7, 0, 2]),
  'pitsmoor-studio':       ('P7', [3, 1, 5, 0, 2, 4]),
}
manifest = {}
for slug, (key, order) in PLAN.items():
    d = os.path.join(OUT, slug); os.makedirs(d, exist_ok=True)
    items = []
    for n, idx in enumerate(order, 1):
        im = ImageOps.exif_transpose(Image.open(P[key][idx])).convert('RGB')
        big = im.copy(); big.thumbnail((1600, 1600), Image.LANCZOS)
        big.save(f'{d}/{n:02d}.webp', 'WEBP', quality=78, method=6)
        th = im.copy(); th.thumbnail((640, 640), Image.LANCZOS)
        th.save(f'{d}/{n:02d}_t.webp', 'WEBP', quality=72, method=6)
        if n == 1:
            og = im.copy(); og.thumbnail((1200, 1200), Image.LANCZOS)
            og.save(f'{d}/cover.jpg', 'JPEG', quality=80, optimize=True, progressive=True)
        items.append({'src': f'/img/{slug}/{n:02d}.webp', 'thumb': f'/img/{slug}/{n:02d}_t.webp', 'w': big.width, 'h': big.height,
                      'source': os.path.basename(P[key][idx])})
    manifest[slug] = items
json.dump(manifest, open('/workspace/khan/site/data_photos.json', 'w'), indent=1)
print({k: len(v) for k, v in manifest.items()})
