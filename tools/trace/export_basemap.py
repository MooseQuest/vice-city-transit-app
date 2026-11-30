"""Vectorize the water mask traced from in-game poster screenshots into
data/basemap.json (poster units: x 0..840, y 0..1020).

The screenshots themselves are not redistributed in this repository. See
tools/trace/README.md for how the mask was produced.
"""
import cv2, numpy as np, json, sys
S = 1.5
SP = sys.argv[1]  # directory holding water_final.png
out_path = sys.argv[2]
m = cv2.imread(SP + '/water_final.png', 0)
H, W = m.shape
yy, xx = np.mgrid[0:H, 0:W]; px = xx / S; py = yy / S
# remove spurious dark patches on the mainland (parking lots, rail yards)
n, lab, st, _ = cv2.connectedComponentsWithStats((m > 0).astype(np.uint8))
keep = np.zeros_like(m)
for i in range(1, n):
    x, y, w, h, a = st[i]
    cx = (x + w / 2) / S; cy = (y + h / 2) / S
    if cx < 380 and not (120 <= cx <= 170 and 110 <= cy <= 175):
        continue
    keep[lab == i] = 255
m = keep
# clip to poster map frame
m[:, :int(15 * S)] = 0; m[:, int(826 * S):] = m[:, int(826 * S) - 1:int(826 * S)]
m[:int(12 * S), :] = 0; m[int(1008 * S):, :] = 0
cs, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
polys = {}
for i, cn in enumerate(cs):
    if cv2.contourArea(cn) < 200: continue
    ap = cv2.approxPolyDP(cn, 0.9, True)[:, 0, :] / S
    pts = [[round(float(x), 1), round(float(y), 1)] for x, y in ap]
    parent = int(hier[0][i][3])
    if parent < 0:
        polys.setdefault(i, {'outer': None, 'holes': []})['outer'] = pts
    else:
        polys.setdefault(parent, {'outer': None, 'holes': []})['holes'].append(pts)
water = [p for p in polys.values() if p['outer']]
print('water polygons', len(water), 'points', sum(len(p['outer']) + sum(len(h) for h in p['holes']) for p in water))
json.dump({'water': water}, open(out_path, 'w'), separators=(',', ':'))
