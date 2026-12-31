#!/usr/bin/env python3
"""
Cut Rockstar's official Leonida map into map tiles for the "Official map" style.

  python3 scripts/build-official-tiles.py [--from <file or dir>] [--out public/tiles/official]

Uses the same pinned image as scripts/trace-official.py (downloaded to
.cache/official/ unless --from is given; the SHA-256 is checked). Writes
256 px WebP tiles for zoom levels -3 to 2 on VCT's map grid ({z}/{x}/{y}.webp,
Leaflet CRS.Simple, one map unit = 2^z px), and meta.json, which the site
build reads to offer the style. The tiles are not committed: CI makes them
for every build (the image is cached). Needs Pillow (scripts/requirements-tiles.txt).

The image is Rockstar Games' artwork, shown as released and credited on the
map and in the About page; see NOTICE.md.
"""
import argparse
import hashlib
import importlib.util
import json
import math
import os
import shutil
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('trace_official', os.path.join(HERE, 'trace-official.py'))
trace = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trace)

TILE = 256
MIN_ZOOM, MAX_ZOOM = -3, 2
QUALITY = 74


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='src')
    ap.add_argument('--out', default='public/tiles/official')
    args = ap.parse_args()
    im = trace.load_image(args.src).convert('RGB')
    W, H = im.size
    S, (ox, oy) = trace.SCALE, trace.ORIGIN
    # the image in map units
    ux0, uy0, ux1, uy1 = -ox / S, -oy / S, (W - ox) / S, (H - oy) / S
    version = hashlib.sha256(f"{trace.SOURCE['sha256']}|{S}|{ox},{oy}|{TILE}|{QUALITY}|{MIN_ZOOM}..{MAX_ZOOM}".encode()).hexdigest()[:10]
    shutil.rmtree(args.out, ignore_errors=True)
    count = 0
    size = 0
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        k = 2.0 ** z                     # tile px per map unit at this zoom
        tx0, ty0 = math.floor(ux0 * k / TILE), math.floor(uy0 * k / TILE)
        tx1, ty1 = math.floor(ux1 * k / TILE), math.floor(uy1 * k / TILE)
        # the whole image at this zoom, placed on a canvas that starts at tile (tx0, ty0)
        lw, lh = round(W * k / S), round(H * k / S)
        level = im.resize((lw, lh), Image.LANCZOS)
        cw, ch = (tx1 - tx0 + 1) * TILE, (ty1 - ty0 + 1) * TILE
        canvas = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        canvas.paste(level, (round(ux0 * k - tx0 * TILE), round(uy0 * k - ty0 * TILE)))
        del level
        for ty in range(ty0, ty1 + 1):
            for tx in range(tx0, tx1 + 1):
                x, y = (tx - tx0) * TILE, (ty - ty0) * TILE
                tile = canvas.crop((x, y, x + TILE, y + TILE))
                if tile.getextrema()[3][1] == 0:
                    continue
                d = os.path.join(args.out, str(z), str(tx))
                os.makedirs(d, exist_ok=True)
                path = os.path.join(d, f'{ty}.webp')
                opaque = tile.getextrema()[3][0] == 255
                (tile.convert('RGB') if opaque else tile).save(path, 'WEBP', quality=QUALITY, method=6)
                count += 1
                size += os.path.getsize(path)
        print(f'zoom {z}: tiles {tx0}..{tx1} x {ty0}..{ty1}', file=sys.stderr)
    meta = {
        'version': version,
        'minZoom': MIN_ZOOM,
        'maxNativeZoom': MAX_ZOOM,
        'tile': TILE,
        'bounds': [[round(ux0, 1), round(uy0, 1)], [round(ux1, 1), round(uy1, 1)]],
        'attribution': 'Map: Rockstar Games',
    }
    with open(os.path.join(args.out, 'meta.json'), 'w') as f:
        json.dump(meta, f)
    print(f'{count} tiles, {size // 1024} KB, version {version}', file=sys.stderr)


if __name__ == '__main__':
    main()
