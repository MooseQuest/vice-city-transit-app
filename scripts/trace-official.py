#!/usr/bin/env python3
"""
Trace Rockstar's official Leonida map into VCT map data.

  python3 scripts/trace-official.py [--from <file or dir>] [--out data/official]

Reads the official map image (pinned by SHA-256 below), sorts every pixel into
land cover (sea, shallow water, sand, green, urban, road, rail), removes the
printed labels, route shields and grid, and writes vector features in VCT map
units to data/official/basemap.json. Nothing of the image itself is written.

The output is committed, so the app build never needs Python. Rerunning this on
the same image gives the same file byte for byte. Needs numpy, scipy, Pillow,
opencv-python-headless and scikit-image (scripts/requirements-trace.txt).

Map units: one unit is 5.1 image pixels; image pixel (6438, 6175) is unit
(0, 0). See DATA.md ("The official map") for how the rest of the network is
fitted onto these units.
"""
import argparse
import hashlib
import json
import os
import sys
import urllib.request

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage
from skimage.morphology import skeletonize

SOURCE = {
    'name': 'Official Leonida map (Rockstar Games, released November 19, 2026), HD copy',
    'url': 'https://assets.leonidaverse.com/tools/map-download/gta-6-map-leonida-rockstar-hd-v1.jpg',
    'sha256': 'f299b854c50cf6285d5407fbe3f02bc2532b28825f7dc0bb2bde8fcc7b2eeff5',
    'size': [11738, 16384],
}
SCALE = 5.1                       # image px per map unit
ORIGIN = (6438.0, 6175.0)         # image px of map unit (0, 0)
STEP = 2                          # work at half size: 2 image px per pixel here

# 16 colour centres (OpenCV 8-bit Lab) found by k-means on the quarter-size image,
# and what each one is on this map
CENTRES = np.array([
    [174.9, 100.3, 105.1], [138.6, 98.5, 136.8], [251.9, 127.1, 127.6], [170.1, 124.2, 122.2],
    [188.6, 124.1, 122.2], [116.4, 125.3, 116.5], [82.3, 127.8, 124.7], [146.6, 104.5, 106.9],
    [185.3, 103.9, 110.8], [164.6, 101.9, 103.0], [187.9, 126.2, 148.0], [151.4, 102.5, 131.7],
    [210.8, 126.3, 123.6], [116.9, 100.3, 135.8], [36.7, 133.6, 120.5], [241.6, 119.2, 144.0],
], np.float32)
SEA, DEEP, SEA2, SHALLOW = 0, 7, 9, 8
WATER = [0, 7, 8, 9]
GREEN = [1, 11, 13]
URBAN = [3, 4]
SAND = [10]
ROADISH = [12, 2]
INK = [14, 15]
DARK = [5, 6]


def log(*a):
    print(*a, file=sys.stderr)


def load_image(src):
    path = src
    if src is None or os.path.isdir(src):
        d = src or os.path.join('.cache', 'official')
        os.makedirs(d, exist_ok=True)
        path = os.path.join(d, os.path.basename(SOURCE['url']))
        if not os.path.exists(path):
            log('downloading', SOURCE['url'])
            req = urllib.request.Request(SOURCE['url'], headers={'User-Agent': 'vct-trace'})
            with urllib.request.urlopen(req, timeout=120) as r, open(path + '.part', 'wb') as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
            os.replace(path + '.part', path)
    h = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    if h != SOURCE['sha256']:
        sys.exit(f'{path}: SHA-256 {h} is not the pinned {SOURCE["sha256"]}')
    Image.MAX_IMAGE_PIXELS = None
    im = Image.open(path)
    if list(im.size) != SOURCE['size']:
        sys.exit(f'unexpected image size {im.size}')
    return im


def classify(rgb):
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    h, w = lab.shape[:2]
    out = np.empty((h, w), np.uint8)
    for y in range(0, h, 512):
        blk = lab[y:y + 512].reshape(-1, 3)
        d = ((blk[:, None, :] - CENTRES[None]) ** 2).sum(-1)
        out[y:y + 512] = d.argmin(1).reshape(-1, w).astype(np.uint8)
    return out


def grid_mask(shape, light):
    """The printed grid: lines every 1312 image px, from image px (1276, 968)."""
    h, w = shape
    g = np.zeros(shape, bool)
    period = 1312 // STEP
    for c in range(1276 // STEP, w, period):
        g[:, max(0, c - 2):c + 3] = True
    for r in range(968 // STEP, h, period):
        g[max(0, r - 2):r + 3, :] = True
    return g & light


def rail_lines(im):
    """Railways (thin dark red double lines), found at full size and pooled to working size."""
    W, H = im.size
    out = np.zeros((H // STEP, W // STEP), bool)
    strip = 1024
    for y in range(0, H, strip):
        a = np.asarray(im.crop((0, y, W, min(H, y + strip)))).astype(np.int16)
        R, G, B = a[..., 0], a[..., 1], a[..., 2]
        m = (R - G > 25) & (R - B > 15) & (R < 200) & (G < 130)
        h = (m.shape[0] // STEP) * STEP
        w = (m.shape[1] // STEP) * STEP
        pooled = m[:h, :w].reshape(h // STEP, STEP, w // STEP, STEP).any(axis=(1, 3))
        out[y // STEP:y // STEP + pooled.shape[0], :pooled.shape[1]] = pooled
    return out


def clean(rgb, L, red):
    """Classes with labels, shields and the grid filled in from their surroundings."""
    a = rgb.astype(np.int16)
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    redish = red | ((R - G > 35) & (R - B > 25) & (R < 230) & (G < 150))
    blobs = ndimage.binary_dilation(ndimage.binary_opening(redish, iterations=3), iterations=3)
    rail = redish & ~blobs
    shield = redish | ((B - G > 35) & (G < 140)) | ((B - G > 25) & (R < 60) & (G < 120))
    light = np.isin(L, [2, 12, 8, 4]) | (a.sum(-1) > 520)
    grid = grid_mask(L.shape, light)
    ink = np.isin(L, [14]) | (np.isin(L, DARK) & ~rail)
    barrier = ndimage.binary_closing(ink, iterations=2) | (ndimage.binary_dilation(ink, iterations=2) & ~light) | grid
    holes = ndimage.binary_fill_holes(barrier) & ~barrier
    lab, n = ndimage.label(holes)
    idx = np.arange(1, n + 1)
    area = ndimage.sum(np.ones_like(holes), lab, index=idx)
    lightish = np.isin(L, [2, 15, 12]) | shield
    frac = ndimage.mean(lightish, lab, index=idx)
    keep = np.zeros(n + 1, bool)
    keep[1:] = (area < 30000 * 4) & (frac > 0.55)
    # The dark edges of the metro lines are not label ink: they help close a letter's outline above,
    # but masking them would cut every street the lines run along.
    rail_zone = ndimage.binary_dilation(rail, iterations=2)
    labels = ndimage.binary_dilation((ink & ~rail_zone) | keep[lab] | np.isin(L, [15]) | (shield & ~rail), iterations=2)
    near_lab = ndimage.distance_transform_edt(~labels) <= 28
    unknown = labels | grid | np.isin(L, DARK + INK) | (near_lab & (L == DEEP))
    ix = ndimage.distance_transform_edt(unknown, return_distances=False, return_indices=True)
    return L[ix[0], ix[1]], labels, grid, rail


# --------------------------------------------------------------- vectorising
def to_units(pts):
    p = np.asarray(pts, float) * STEP + STEP / 2.0
    return (p - np.array(ORIGIN)) / SCALE


def q(v):
    """Round to 0.1 unit: about 0.7 m, finer than anything on screen."""
    return float(np.round(v * 10) / 10)


def ring(c, eps):
    """An OpenCV contour as a smoothed, simplified ring in map units."""
    pts = c[:, 0, :].astype(float)
    if len(pts) >= 7:
        k = 5
        pad = np.r_[pts[-(k // 2):], pts, pts[:k // 2]]
        ker = np.ones(k) / k
        pts = np.c_[np.convolve(pad[:, 0], ker, 'valid'), np.convolve(pad[:, 1], ker, 'valid')]
    approx = cv2.approxPolyDP(pts.astype(np.float32).reshape(-1, 1, 2), eps, True)[:, 0, :]
    if len(approx) < 3:
        return None
    u = to_units(approx)
    return [[q(x), q(y)] for x, y in u]


def polygons(mask, min_area, min_hole, eps):
    """Outer rings with their holes, largest first."""
    m = mask.astype(np.uint8)
    cs, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    if hier is None:
        return out
    hier = hier[0]
    for i, c in enumerate(cs):
        if hier[i][3] != -1:
            continue
        a = cv2.contourArea(c)
        if a < min_area:
            continue
        outer = ring(c, eps)
        if not outer:
            continue
        holes = []
        j = hier[i][2]
        while j != -1:
            if cv2.contourArea(cs[j]) >= min_hole:
                h = ring(cs[j], eps)
                if h:
                    holes.append(h)
            j = hier[j][0]
        out.append((a, {'outer': outer, 'holes': holes}))
    out.sort(key=lambda t: -t[0])
    return [p for _, p in out]


def tidy(mask, close=1, open_=1):
    if close:
        mask = ndimage.binary_closing(mask, iterations=close)
    if open_:
        mask = ndimage.binary_opening(mask, iterations=open_)
    return mask


# ------------------------------------------------------------------- roads
NB = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def skeleton_paths(skel):
    """Split a one-pixel skeleton into paths between ends and junctions."""
    sk = skel.astype(np.uint8)
    deg = cv2.filter2D(sk, -1, np.ones((3, 3), np.float32), borderType=cv2.BORDER_CONSTANT) - sk
    deg = deg * sk
    node = (sk == 1) & (deg != 2)
    h, w = sk.shape
    seen = np.zeros_like(sk, bool)
    paths = []
    ys, xs = np.nonzero(node)

    def nbrs(y, x):
        for dy, dx in NB:
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and sk[yy, xx]:
                yield yy, xx

    used_edge = set()
    for y0, x0 in zip(ys, xs):
        for y1, x1 in nbrs(y0, x0):
            key = (min((y0, x0), (y1, x1)), max((y0, x0), (y1, x1)))
            if key in used_edge:
                continue
            path = [(y0, x0)]
            py, px = y0, x0
            cy, cx = y1, x1
            while True:
                used_edge.add((min((py, px), (cy, cx)), max((py, px), (cy, cx))))
                path.append((cy, cx))
                if node[cy, cx]:
                    break
                seen[cy, cx] = True
                nxt = [(yy, xx) for yy, xx in nbrs(cy, cx) if (yy, xx) != (py, px) and not (seen[yy, xx] and not node[yy, xx])]
                if not nxt:
                    break
                py, px = cy, cx
                cy, cx = nxt[0]
            paths.append(path)
    # loops with no node at all
    rest = (sk == 1) & ~seen & ~node
    lab, n = ndimage.label(rest, structure=np.ones((3, 3)))
    for k in range(1, n + 1):
        yy, xx = np.nonzero(lab == k)
        if len(yy) < 12:
            continue
        start = (yy[0], xx[0])
        path = [start]
        prev = None
        cur = start
        for _ in range(len(yy) + 1):
            nxt = [p for p in nbrs(*cur) if p != prev and lab[p] == k and p not in path[-3:]]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            if cur == start:
                path.append(cur)
                break
            path.append(cur)
        paths.append(path)
    return paths


def road_network(rgb, C, labels, grid, water, rail):
    # The metro lines are drawn on top of the streets they run along: paint them out from what is
    # either side first, so a street under one reads as street (and a line across a block as block).
    rz = ndimage.binary_dilation(rail, iterations=1).astype(np.uint8)
    rgb = cv2.inpaint(np.ascontiguousarray(rgb), rz, 3, cv2.INPAINT_TELEA)
    a = rgb.astype(np.int16)
    mx, mn = a.max(-1), a.min(-1)
    G = a[..., 1]
    Y = (0.3 * a[..., 0] + 0.59 * a[..., 1] + 0.11 * a[..., 2]).astype(np.float32)
    bright = (mx >= 196) & (mx - mn <= 40) & (G >= 185)
    se = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
    top = Y - cv2.morphologyEx(Y, cv2.MORPH_OPEN, se)
    thin = (top > 22) & (mx - mn <= 48) & (mx >= 150)
    road = (bright | thin) & ~labels & ~grid
    road &= ~(water & ~bright)          # light water is not a road; a white bridge over water is
    road = ndimage.binary_opening(road, structure=np.ones((2, 2)))
    white = mn >= 228
    dt = ndimage.distance_transform_edt(road)
    skel = skeletonize(road)
    paths = skeleton_paths(skel)
    # Where streets meet, the centre lines meet in a small cluster of pixels, and each path starts
    # on its own pixel of it: a junction is the cluster, so streets that meet share it.
    sk = skel.astype(np.uint8)
    deg = (cv2.filter2D(sk, -1, np.ones((3, 3), np.float32), borderType=cv2.BORDER_CONSTANT) - sk) * sk
    nodes, _ = ndimage.label((sk == 1) & (deg != 2), structure=np.ones((3, 3)))
    eid = lambda e: int(nodes[e]) if nodes[e] else ('px', e)
    ends = {}
    for p in paths:
        for e in (p[0], p[-1]):
            ends[eid(e)] = ends.get(eid(e), 0) + 1
    # Drop short spurs and specks. A street that ends where a label or the grid cut it is not a
    # spur, however short: it is carried on across the label later (extend_across).
    cut = ndimage.binary_dilation(labels | grid, iterations=3)
    out, ids = [], []
    for p in paths:
        n = len(p)
        loose = [e for e in (p[0], p[-1]) if ends.get(eid(e), 0) == 1]
        free = [e for e in loose if not cut[e]]
        if n < 3 or (free and n < 14):
            continue
        arr = np.array(p)
        width = float(np.median(dt[arr[:, 0], arr[:, 1]])) * 2 * STEP / SCALE   # map units
        wfrac = float(white[arr[:, 0], arr[:, 1]].mean())
        out.append((arr[:, ::-1].astype(float), width, wfrac))
        ids.append((eid(p[0]), eid(p[-1])))
    return out, ids, road


def bridge_gaps(paths, masked, max_gap=70):
    """Join road ends across label or grid gaps when both ends point at each other."""
    ends = []
    for i, (p, w, f) in enumerate(paths):
        if len(p) < 8:
            continue
        for at_start in (True, False):
            seg = p[:8] if at_start else p[-8:][::-1]
            d = seg[0] - seg[-1]
            n = np.hypot(*d)
            if n == 0:
                continue
            ends.append((i, at_start, seg[0], d / n))
    if not ends:
        return []
    pts = np.array([e[2] for e in ends])
    from scipy.spatial import cKDTree
    tree = cKDTree(pts)
    joins = []
    used = set()
    for a, (i, sa, pa, da) in enumerate(ends):
        if a in used:
            continue
        best = None
        for b in tree.query_ball_point(pa, max_gap):
            if b == a or b in used:
                continue
            j, sb, pb, db = ends[b]
            if j == i:
                continue
            gap = pb - pa
            L = np.hypot(*gap)
            if L < 1.5:
                continue
            g = gap / L
            if g @ da < 0.94 or -(g @ db) < 0.94:
                continue
            # a long gap must run through masked (label or grid) pixels; a short one may be anywhere
            k = max(2, int(L))
            line = (pa[None] + gap[None] * (np.arange(k + 1)[:, None] / k)).round().astype(int)
            inside = masked[np.clip(line[:, 1], 0, masked.shape[0] - 1), np.clip(line[:, 0], 0, masked.shape[1] - 1)].mean()
            if L > 14 and inside < 0.6:
                continue
            score = L * (2 - g @ da - (-(g @ db)))
            if best is None or score < best[0]:
                best = (score, b, pb, min(paths[i][1], paths[j][1]), min(paths[i][2], paths[j][2]))
        if best:
            used.add(a)
            used.add(best[1])
            joins.append((np.array([pa, best[2]]), best[3], best[4]))
    return joins


def extend_across(paths, ids, road, masked, water, max_len=300):
    """
    A street that runs into a label carries on straight under it, to the street that carries on
    at its far side. (Labels as big as "VICE CITY" hide whole blocks.) A street's direction comes
    from its last stretch; for a stub too short to have one (a street that shows only between a
    cross street and the label) it is square to the cross street, as in a street grid. A crossing
    counts when a street end at the far side points straight back, or when the gap is short.
    """
    h, w = masked.shape
    at = lambda x, y: (min(h - 1, max(0, int(round(y)))), min(w - 1, max(0, int(round(x)))))
    touching = lambda pt: masked[max(0, at(*pt)[0] - 3):at(*pt)[0] + 4, max(0, at(*pt)[1] - 3):at(*pt)[1] + 4].any()
    # the junction (or loose end) at each end of each street
    end_id = lambda i, e: ids[i][0 if e == 0 else 1]
    incident = {}
    for i in range(len(paths)):
        for e in (0, -1):
            incident.setdefault(end_id(i, e), []).append((i, e))
    degree = lambda i, e: len(incident.get(end_id(i, e), []))

    def tangent(p, from_start, n=12):
        seg = p[:n] if from_start else p[-n:][::-1]
        d = seg[-1] - seg[0]
        L = np.hypot(*d)
        return d / L if L > 0 else None

    # The main street directions around each place (a street grid has two, square to each other):
    # the length-weighted angle, folded into a quarter turn, in 96 px cells, smoothed over their neighbours.
    CELL = 96
    gh, gw = h // CELL + 1, w // CELL + 1
    acc = np.zeros((gh, gw, 2))
    for p, _, _ in paths:
        if len(p) < 12:
            continue
        for k in range(0, len(p) - 6, 6):
            v = p[k + 6] - p[k]
            L = np.hypot(*v)
            if L < 4:
                continue
            ang = np.arctan2(v[1], v[0]) * 4      # four-fold: a grid's streets all agree
            cy, cx = int(p[k][1]) // CELL, int(p[k][0]) // CELL
            acc[cy, cx] += L * np.array([np.cos(ang), np.sin(ang)])
    acc = ndimage.uniform_filter(acc, size=(3, 3, 1))
    strength = np.hypot(acc[..., 0], acc[..., 1])
    main = np.arctan2(acc[..., 1], acc[..., 0]) / 4

    def snap(d, pt):
        """
        A direction turned onto the local street grid, when it is within 20 degrees of it. Where
        the streets clearly make a grid, one that runs across it (a path through a park, a ramp)
        is not carried under a label: None.
        """
        cy, cx = min(gh - 1, int(pt[1]) // CELL), min(gw - 1, int(pt[0]) // CELL)
        if strength[cy, cx] < 40:
            return d
        a = np.arctan2(d[1], d[0])
        q = main[cy, cx] + np.round((a - main[cy, cx]) / (np.pi / 2)) * (np.pi / 2)
        return np.array([np.cos(q), np.sin(q)]) if abs(np.angle(np.exp(1j * (a - q)))) < np.radians(20) else None

    def direction(i, at_start):
        """Unit direction a street leaves its end in, or None."""
        p = paths[i][0]
        seg = p[:14] if at_start else p[-14:][::-1]
        end = seg[0]
        d = seg[0] - seg[-1]
        n = np.hypot(*d)
        if n >= 6:
            d = d / n
            off = np.abs((seg - end) @ np.array([-d[1], d[0]]))
            return snap(d, end) if off.max() <= 2.5 else None
        # a stub: square to the longest street at its other end
        other = p[-1] if at_start else p[0]
        best = None
        for j, e in incident.get(end_id(i, -1 if at_start else 0), []):
            if j == i or len(paths[j][0]) < 12:
                continue
            t = tangent(paths[j][0], e == 0)
            if t is not None and (best is None or len(paths[j][0]) > best[0]):
                best = (len(paths[j][0]), t)
        if best is None:
            return None
        d = np.array([-best[1][1], best[1][0]])
        v = end - other
        if np.hypot(*v) < 1:
            return None
        return snap(d if d @ v > 0 else -d, end)

    def street(i):
        """Interstates and their ramps are not carried under labels: under one they need not run straight."""
        return paths[i][2] <= 0.5

    # every loose end that touches a label (a crossing can end at any of them); those with a direction can start one
    targets, ends = [], []
    for i, (p, _, _) in enumerate(paths):
        if len(p) < 2:
            continue
        # a scrap of street loose at both ends (between the grid and a label, say) is part of a gap, not a street
        if len(p) < 14 and degree(i, 0) == 1 and degree(i, -1) == 1:
            continue
        for at_start in (True, False):
            e = p[0] if at_start else p[-1]
            if degree(i, 0 if at_start else -1) != 1 or not touching(e):
                continue
            d = direction(i, at_start)
            targets.append((i, np.asarray(e, float), d))
            if d is not None and street(i):
                ends.append((len(targets) - 1, i, np.asarray(e, float), d))
    from scipy.spatial import cKDTree
    tree = cKDTree(np.array([t[1] for t in targets])) if targets else None
    joins, used = [], set()
    for ti, i, end, d in ends:
        if ti in used:
            continue
        side = np.array([-d[1], d[0]])
        entered, under, wet = False, 0, 0
        for t in range(1, max_len):
            pt = end + d * t
            if not (0 <= pt[0] < w and 0 <= pt[1] < h):
                break
            if masked[at(*pt)]:
                entered = True
                under += 1
                wet += water[at(*pt)]
                continue
            if not entered:
                if t > 6:
                    break  # it never went under a label
                continue
            if wet > under * 0.3 or under < t * 0.5:
                break
            # a street end here, on the same line (pointing back, if it has a direction)
            match = None
            for b in tree.query_ball_point(pt, 4 + under * 0.04):
                j, e2, d2 = targets[b]
                if b == ti or b in used or j == i:
                    continue
                if abs((e2 - end) @ side) > 3 + under * 0.04 or (d2 is not None and d @ d2 > -0.8):
                    continue
                if match is None or np.hypot(*(e2 - pt)) < np.hypot(*(match[1] - pt)):
                    match = (b, e2)
            if match is not None:
                used.update((ti, match[0]))
                joins.append((np.array([end, match[1]]), paths[i][1], paths[i][2]))
                break
            # the masks go on a little farther (the grid, the rest of the label): keep going
            if any(masked[at(*(pt + d * s))] for s in range(1, 11)):
                continue
            # a long way under a label, only a street that carries straight on at the far side will do
            if under > 80:
                side = np.array([-d[1], d[0]])
                for o in (0, 1, -1, 2, -2, 3, -3):
                    q = pt + side * o
                    if sum(road[at(*(q + d * s))] for s in range(0, 9)) >= 7:
                        used.add(ti)
                        joins.append((np.array([end, q]), paths[i][1], paths[i][2]))
                        break
                break
            # out the far side: on to the street there (straight on, or a cross street just beyond)
            for s in range(0, 15):
                q = pt + d * s
                if road[at(*q)]:
                    used.add(ti)
                    joins.append((np.array([end, q]), paths[i][1], paths[i][2]))
                    break
            break
    return joins


def rail_network(rail, hidden, water, spur=10, keep_len=280):
    """
    The railway as centre lines, in pixels here (x, y), whole across what hides it.

    The thin dark red double lines are found by colour (rail_lines, clean). They are lost where a
    label, a road or the grid is printed over them, where they go into a tunnel, and where two
    tracks part at a shallow switch; and the dark edge of a shore passes for rail here and there.
    So: short pieces that keep to the water's edge go; each loose end is joined to the end that
    lines up with it across the gap (a smooth bend where the gap is long), else to a line close
    ahead of it (a branch); pieces that nearly touch are joined; and what is still on its own,
    too short to be a railway (a shield's outline, a runway's end), goes. A line that a join
    meets partway along is split there, so that the lines meet end to end.
    """
    from scipy.spatial import cKDTree
    H, W = rail.shape
    sk = skeletonize(ndimage.binary_closing(rail, iterations=2))
    near_w = ndimage.distance_transform_edt(~water) <= 3
    lab, n = ndimage.label(sk, structure=np.ones((3, 3)))
    idx = np.arange(1, n + 1)
    size = ndimage.sum(sk, lab, idx)
    wet = ndimage.mean(near_w, lab, idx)
    keep = np.zeros(n + 1, bool)
    keep[1:] = (size >= 15) & ~((size < 80) & (wet > 0.4))
    sk = keep[lab]

    def graph(sk):
        paths = skeleton_paths(sk)
        s8 = sk.astype(np.uint8)
        deg = (cv2.filter2D(s8, -1, np.ones((3, 3), np.float32), borderType=cv2.BORDER_CONSTANT) - s8) * s8
        nodes, _ = ndimage.label((s8 == 1) & (deg != 2), structure=np.ones((3, 3)))
        eid = lambda e: int(nodes[e]) if nodes[e] else ('px', e)
        count = {}
        for p in paths:
            for e in (p[0], p[-1]):
                count[eid(e)] = count.get(eid(e), 0) + 1
        return paths, eid, count

    # short spurs off a line (the rungs a double line leaves, a platform's bump): twice over
    for _ in range(2):
        paths, eid, count = graph(sk)
        for p in paths:
            loose = [e for e in (p[0], p[-1]) if count.get(eid(e), 0) == 1]
            if len(loose) == 1 and len(p) < spur:
                for y, x in p:
                    if count.get(eid((y, x)), 0) <= 1:
                        sk[y, x] = False
        sk = skeletonize(sk)
    paths, eid, count = graph(sk)
    arrs = [np.array(p, float)[:, ::-1] for p in paths if len(p) >= 2]
    paths = [p for p in paths if len(p) >= 2]

    def tangent(a, at_start, n=14):
        seg = a[:n] if at_start else a[::-1][:n]
        if len(seg) < 5:
            return None
        d = seg[0] - seg[-1]
        L = np.hypot(*d)
        return d / L if L > 3 else None

    def cover(a, b):
        """How much of the straight line a-b is hidden (labels, roads, grid), and how much is water."""
        L = max(2, int(np.hypot(*(b - a))))
        t = np.linspace(0, 1, L)[:, None]
        q = (a[None] + (b - a)[None] * t).round().astype(int)
        x, y = q[:, 0].clip(0, W - 1), q[:, 1].clip(0, H - 1)
        return hidden[y, x].mean(), water[y, x].mean()

    def bend(a, da, b, db):
        """A join from end a to end b (each heading outward): straight when short, else a smooth bend."""
        L = np.hypot(*(b - a))
        if L < 20:
            return np.array([a, b])
        t = np.linspace(0, 1, max(3, int(L / 6)))[:, None]
        m0, m1 = da * L * 0.7, -db * L * 0.7
        return ((2 * t**3 - 3 * t**2 + 1) * a + (t**3 - 2 * t**2 + t) * m0
                + (-2 * t**3 + 3 * t**2) * b + (t**3 - t**2) * m1)

    ends = []   # (path, point, outward direction)
    for i, (p, a) in enumerate(zip(paths, arrs)):
        for at_start, e in ((True, p[0]), (False, p[-1])):
            if count.get(eid(e), 0) == 1:
                ends.append((i, a[0] if at_start else a[-1], tangent(a, at_start)))
    tree = cKDTree(np.array([e[1] for e in ends]))
    cands = []
    for k, (i, e, d) in enumerate(ends):
        if d is None:
            continue
        for j in sorted(tree.query_ball_point(e, 260)):
            if j <= k or ends[j][2] is None:
                continue
            i2, e2, d2 = ends[j]
            if i2 == i and len(paths[i]) < 60:
                continue
            v = e2 - e
            L = np.hypot(*v)
            if L < 1:
                continue
            c1, c2 = d @ v / L, -(d2 @ v) / L           # each end pointing at the other
            hid, wet = cover(e, e2)
            if L <= 30:
                ok = c1 > 0.7 and c2 > 0.7
            elif L <= 90:
                ok = c1 > 0.85 and c2 > 0.85 and wet < 0.5
            elif hid > 0.45 and L <= 220:               # under a label or a road: it may bend there
                ok = min(c1, c2) > 0.72 and c1 + c2 > 1.65
            else:                                       # a tunnel: a long way, so lined up closely
                ok = c1 > 0.95 and c2 > 0.95 and wet < 0.2
            if ok:
                cands.append((L * (1 + 3 * (2 - c1 - c2)), k, j))
                continue
            # the two ends heading for a corner hidden under a label (the line turns there)
            den = d[0] * d2[1] - d[1] * d2[0]
            if abs(den) > 0.3:
                t1, t2 = (v[0] * d2[1] - v[1] * d2[0]) / den, (v[0] * d[1] - v[1] * d[0]) / den
                if 5 < t1 < 220 and 5 < t2 < 220 and t1 + t2 < 320:
                    x = e + d * t1
                    (h1, w1), (h2, w2) = cover(e, x), cover(x, e2)
                    if (h1 * t1 + h2 * t2) / (t1 + t2) > 0.6 and max(w1, w2) < 0.3:
                        cands.append(((t1 + t2) * 1.5, k, j))
    cands.sort()
    used, joins, cuts = set(), [], {}
    for _, k, j in cands:
        if k in used or j in used:
            continue
        used |= {k, j}
        joins.append(bend(ends[k][1], ends[k][2], ends[j][1], ends[j][2]))
    # a loose end that runs into another line close ahead of it: a branch meeting the main line
    pts = np.concatenate(arrs)
    owner = np.concatenate([np.full(len(a), i) for i, a in enumerate(arrs)])
    at = np.concatenate([np.arange(len(a)) for a in arrs])
    ptree = cKDTree(pts)
    for k, (i, e, d) in enumerate(ends):
        if k in used or d is None:
            continue
        best = None
        for h in sorted(ptree.query_ball_point(e, 110)):
            if owner[h] == i:
                continue
            v = pts[h] - e
            L = np.hypot(*v)
            if L < 1:
                continue
            c = d @ v / L
            if c < 0.72 or (L > 50 and cover(e, pts[h])[0] < 0.5):
                continue
            score = L * (1 + 2 * (1 - c))
            if best is None or score < best[0]:
                best = (score, h)
        if best is not None and cover(e, pts[best[1]])[1] < 0.5:
            h = best[1]
            joins.append(np.array([e, pts[h]]))
            cuts.setdefault(int(owner[h]), set()).add(int(at[h]))
            used.add(k)
    # Two pieces that run side by side (the airport link beside the main line through a station)
    # are joined where they come closest, if each is long enough to keep.
    par = list(range(len(arrs)))

    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]
            a = par[a]
        return a

    def union(a, b):
        a, b = find(a), find(b)
        if a != b:
            par[a] = b
    for h, a in enumerate(arrs):
        for e in (a[0], a[-1]):
            for g in ptree.query_ball_point(e, 2.5):
                union(h, int(owner[g]))
    for jn in joins:
        union(*[int(owner[ptree.query(e)[1]]) for e in (jn[0], jn[-1])])
    length = [float(np.hypot(*np.diff(a, axis=0).T).sum()) for a in arrs]
    for jn in joins:
        length.append(float(np.hypot(*np.diff(jn, axis=0).T).sum()))
    while True:
        total = {}
        for h in range(len(arrs)):
            total[find(h)] = total.get(find(h), 0) + length[h]
        for m, jn in enumerate(joins):
            c = find(int(owner[ptree.query(jn[0])[1]]))
            total[c] += length[len(arrs) + m]
        big = sorted((c for c in total if total[c] >= keep_len), key=lambda c: (-total[c], c))
        comp = np.array([find(int(o)) for o in owner])
        joined = False
        for c in big[1:]:
            mine = np.flatnonzero(comp == c)
            others = np.flatnonzero(np.isin(comp, [b for b in big if b != c]))
            d, g = cKDTree(pts[others]).query(pts[mine], distance_upper_bound=18)
            if not np.isfinite(d).any():
                continue
            k = int(np.argmin(d))
            h, g = int(mine[k]), int(others[g[k]])
            joins.append(np.array([pts[h], pts[g]]))
            length.append(float(d[k]))
            cuts.setdefault(int(owner[h]), set()).add(int(at[h]))
            cuts.setdefault(int(owner[g]), set()).add(int(at[g]))
            union(int(owner[h]), int(owner[g]))
            joined = True
            break
        if not joined:
            break
    # split lines where a join meets them partway along
    out = []
    for i, a in enumerate(arrs):
        marks = sorted(c for c in cuts.get(i, ()) if 0 < c < len(a) - 1)
        lo = 0
        for c in marks + [len(a) - 1]:
            if c - lo >= 1:
                out.append((i, a[lo:c + 1]))
            lo = c
    out += [(int(owner[ptree.query(jn[0])[1]]), jn) for jn in joins]
    # what is still on its own, too short to be a railway, goes
    total = {}
    for i, a in out:
        total[find(i)] = total.get(find(i), 0) + float(np.hypot(*np.diff(a, axis=0).T).sum())
    return [a for i, a in out if total[find(i)] >= keep_len]


def simplify_line(p, eps):
    """Smooth out the skeleton's pixel steps (a Gaussian over a few pixels, ends kept), then simplify."""
    if len(p) > 4:
        sig = 1.6
        r = 4
        ker = np.exp(-0.5 * (np.arange(-r, r + 1) / sig) ** 2)
        n = len(p)
        sm = np.empty_like(p)
        for i in range(n):
            lo, hi = max(0, i - r), min(n, i + r + 1)
            w = ker[lo - i + r:hi - i + r]
            # near an end the window shrinks symmetrically, so the end itself stays put
            half = min(i - lo, hi - 1 - i)
            lo2, hi2 = i - half, i + half + 1
            w = ker[lo2 - i + r:hi2 - i + r]
            sm[i] = (p[lo2:hi2] * w[:, None]).sum(0) / w.sum()
        p = sm
    ap = cv2.approxPolyDP(p.astype(np.float32).reshape(-1, 1, 2), eps, False)[:, 0, :]
    u = to_units(ap)
    return [[q(x), q(y)] for x, y in u]


def road_class(width, wfrac):
    # interstates and their ramps: white along almost all their length, and wide
    if wfrac > 0.8 and width >= 1.8:
        return 'highway'
    if width >= 1.6:
        return 'major'
    return 'minor'


# --------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='src')
    ap.add_argument('--out', default='data/official')
    ap.add_argument('--debug')
    args = ap.parse_args()
    im = load_image(args.src)
    log('resizing')
    rgb = np.asarray(im.resize((im.width // STEP, im.height // STEP), Image.BOX))
    log('classifying', rgb.shape)
    L = classify(rgb)
    log('rail')
    red = rail_lines(im)
    log('cleaning')
    C, labels, grid, rail = clean(rgb, L, red)
    # frame furniture printed on the sea (legend, compass, seal, title): sea, and masked
    for x0, y0, x1, y1 in FURNITURE:
        sl = (slice(int(y0 / STEP), int(y1 / STEP)), slice(int(x0 / STEP), int(x1 / STEP)))
        C[sl] = SEA
        labels[sl] = True
        rail[sl] = False
    water = np.isin(C, WATER)
    water = tidy(water, 1, 1)
    land = ~water
    land = ndimage.binary_opening(land, iterations=1)
    lab, n = ndimage.label(land)
    sizes = ndimage.sum(land, lab, index=np.arange(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sizes >= 12
    land = keep[lab]
    log('land components', int(keep.sum()))
    eps = 0.45
    feats = {}
    feats['land'] = polygons(land, 12, 10, eps)
    shallow = np.isin(C, [SHALLOW]) & ~land
    shallow = tidy(shallow, 2, 2)
    feats['shallow'] = polygons(shallow, 60, 40, 0.8)
    deep = np.isin(C, [DEEP]) & ~land
    deep = tidy(deep, 2, 3)
    feats['deep'] = polygons(deep, 400, 200, 1.2)
    sand = np.isin(C, SAND) & land
    sand = tidy(sand, 1, 1)
    feats['sand'] = polygons(sand, 10, 10, eps)
    green = np.isin(C, GREEN) & land
    green = tidy(green, 2, 1)
    feats['green'] = polygons(green, 20, 30, eps)
    # built-up land: the grey of streets and blocks; closing joins blocks across streets,
    # and small patches (light road verges in the country) are dropped
    urban = np.isin(C, URBAN) & land
    urban = tidy(urban, 3, 2)
    feats['urban'] = polygons(urban, 150, 80, 0.6)
    log('polygons', {k: len(v) for k, v in feats.items()})
    log('roads')
    paths, path_ids, roadmask = road_network(rgb, C, labels, grid, water, rail)
    masked = labels | grid
    joins = bridge_gaps(paths, masked)
    crossings = extend_across(paths, path_ids, roadmask, masked, water)
    log('streets carried on under labels', len(crossings))
    joins += crossings
    roads = {'highway': [], 'major': [], 'minor': []}
    for p, wd, wf in list(paths) + joins:
        line = simplify_line(p, 0.9)
        if len(line) >= 2:
            roads[road_class(wd, wf)].append(line)
    log('roads', {k: len(v) for k, v in roads.items()}, 'joins', len(joins))
    log('railway')
    hidden = ndimage.binary_dilation(labels, iterations=4) | grid | roadmask
    rails = []
    for p in rail_network(rail, hidden, water):
        line = simplify_line(p, 0.6)
        if len(line) >= 2:
            rails.append(line)
    log('rail paths', len(rails))
    out = {
        '_comment': 'Traced by scripts/trace-official.py from the official Leonida map. Map units: 1 unit = 5.1 image px, unit (0, 0) = image px (6438, 6175). Polygons are {outer, holes}; lines are point lists. Do not edit by hand.',
        'source': {k: SOURCE[k] for k in ('name', 'url', 'sha256')},
        'units': {'scale': SCALE, 'origin': list(ORIGIN)},
        'land': feats['land'], 'shallow': feats['shallow'], 'deep': feats['deep'],
        'sand': feats['sand'], 'green': feats['green'], 'urban': feats['urban'],
        'roads': roads, 'rail': rails,
    }
    os.makedirs(args.out, exist_ok=True)
    path = os.path.join(args.out, 'basemap.json')
    with open(path, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
        f.write('\n')
    log('wrote', path, os.path.getsize(path), 'bytes')
    if args.debug:
        np.savez_compressed(args.debug, C=C, labels=labels, grid=grid, rail=rail, road=roadmask, land=land)


# legend box, compass, state seal and title, in image px: printed on the sea
FURNITURE = [
    (560, 440, 2440, 2820),        # legend
    (1300, 10850, 2350, 12250),    # compass rose
    (8780, 12900, 10450, 14600),   # seal
    (8100, 14400, 11160, 15700),   # "The Great State of Leonida"
]

if __name__ == '__main__':
    main()
