# Poster tracing tools

How the Vice City basemap and bus routes in `data/` were produced. These
scripts need the original screenshots of the in-game "Vice-Dale County
Transit System / Metro Bus Routes" poster, which are not redistributed.

1. Crop the poster from a frontal screenshot (840 x 1020 px crop = the
   "poster unit" coordinate system used everywhere in VCT).
2. Register a second, closer screenshot onto the first with a SIFT
   homography for more detail in the south half.
3. Segment water from land using local texture (water is smooth) and
   brightness relative to a local land envelope, then clean with
   morphology and vectorize (`export_basemap.py`).
4. Trace each route by hand on zoomed, gridded tiles of the fused image
   (`routes_draft.py` holds the first trace; `data/lines/bus.json` is now
   the source of truth) and check by overlaying (`render_overlay.py`; set `VCT_TRACE_DIR` to the folder that holds `fused15.png`).
5. Calibrate the scale. This first used published route lengths (~14.5 m
   per unit); since 1.1.0 it comes from game-world coordinates (~7 m per
   unit, see DATA.md).

Requirements: Python 3, OpenCV, NumPy, scikit-image, Shapely.
