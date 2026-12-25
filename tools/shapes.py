# The few symbols whose shapes are computed, not drawn: the compose icon's opening, the music
# note's head, the phone. Each recipe builds its shapes from simple parts with booleans and writes
# the resulting paths into source/. (A shape passing behind another is not one of these: that is
# the setting "cutBy", made by the build.)
#
#   python3 -m venv ~/.cache/solstice-venv && ~/.cache/solstice-venv/bin/pip install shapely
#   ~/.cache/solstice-venv/bin/python tools/shapes.py [name ...]    (no name: all)
#   node tools/build.js
import math, os, re, sys
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
H = 4.5    # half a stroke
Q = 48     # segments per quarter circle


def flat(d, step=0.15):
    """Absolute M L C (Z) path data as a list of points (the first subpath)."""
    tk = re.findall(r'[MLCZ]|-?[\d.]+', d)
    subs = []
    i = 0
    while i < len(tk):
        t = tk[i]
        if t == 'M':
            subs.append([(float(tk[i + 1]), float(tk[i + 2]))]); i += 3
        elif t == 'L':
            subs[-1].append((float(tk[i + 1]), float(tk[i + 2]))); i += 3
        elif t == 'C':
            c = list(map(float, tk[i + 1:i + 7])); a = subs[-1][-1]; n = 40
            for k in range(1, n + 1):
                u = k / n; v = 1 - u
                subs[-1].append((v**3 * a[0] + 3 * v * v * u * c[0] + 3 * v * u * u * c[2] + u**3 * c[4],
                                 v**3 * a[1] + 3 * v * v * u * c[1] + 3 * v * u * u * c[3] + u**3 * c[5]))
            i += 7
        else:
            i += 1
    return subs[0]


def band(geom):
    """A stroke's outline: the geometry buffered by half a stroke."""
    return geom.buffer(H, quad_segs=Q)


def F(v):
    return ("%.2f" % v).rstrip('0').rstrip('.')


def path(g):
    g = g.simplify(0.01)
    polys = list(g.geoms) if hasattr(g, "geoms") else [g]
    out = []
    for p in polys:
        p = orient(p, 1.0)
        for r in [p.exterior] + list(p.interiors):
            c = list(r.coords)[:-1]
            out.append("M " + " L ".join("%s %s" % (F(x), F(y)) for x, y in c) + " Z")
    return " ".join(out)


def square_and_pencil():
    # the square's whole stroke minus a strip along the pencil (from its tip onward), as wide
    # as the pencil plus a gap of 7 each side; the cut's corners stay sharp
    def cub(a, b, c, d, n=24):
        return [tuple((1 - t)**3 * a[i] + 3 * (1 - t)**2 * t * b[i] + 3 * (1 - t) * t * t * c[i] + t**3 * d[i] for i in (0, 1))
                for t in [k / n for k in range(1, n + 1)]]
    x, y, X, Y, r, k = 11, 25, 77, 91, 10, 4.5    # the square's centre line, its corners
    pts = [(x + r, y), (X - r, y)] + cub((X - r, y), (X - k, y), (X, y + k), (X, y + r)) + [(X, Y - r)] + cub((X, Y - r), (X, Y - k), (X - k, Y), (X - r, Y)) \
        + [(x + r, Y)] + cub((x + r, Y), (x + k, Y), (x, Y - k), (x, Y - r)) + [(x, y + r)] + cub((x, y + r), (x, y + k), (x + k, y), (x + r, y))
    square = LineString(pts).buffer(H, quad_segs=Q)
    T = (40.5, 57.5)    # the pencil's tip, well in the square; its end out past the corner
    u = (1 / math.sqrt(2), -1 / math.sqrt(2))
    n = (-u[1], u[0])
    w = 6 + 7
    P = lambda s, o: (T[0] + u[0] * s + n[0] * o, T[1] + u[1] * s + n[1] * o)
    strip = Polygon([P(0, -w), P(120, -w), P(120, w), P(0, w)])
    return [path(square.difference(strip))]


def music_note():
    # the head (36.5, 74.5) r 14.5 and the stem's foot as one shape: the stem's right edge
    # eases into the head (a cubic from x 51 to the circle 35 degrees down, tangent to it), the
    # stem's inside corner filleted 3; above y 40.5 the stroke draws the stem
    c = (36.5, 74.5); r = 14.5
    th = math.radians(35)
    P0 = (51, 74.5); P3 = (c[0] + r * math.cos(th), c[1] + r * math.sin(th))
    t = (-math.sin(th), math.cos(th))
    P1 = (51, 74.5 + 3.5); P2 = (P3[0] - 3 * t[0], P3[1] - 3 * t[1])
    curve = []
    for k in range(41):
        u = k / 40; v = 1 - u
        curve.append(tuple(v**3 * P0[i] + 3 * v * v * u * P1[i] + 3 * v * u * u * P2[i] + u**3 * P3[i] for i in (0, 1)))
    g = unary_union([Point(*c).buffer(r, quad_segs=64), Polygon(curve + [c]), box(42, 40, 51, 74.5)])
    g = g.buffer(3, quad_segs=64).buffer(-3, quad_segs=64)
    g = g.difference(box(0, 0, 100, 40.5))
    g = orient(g.simplify(0.01), 1.0)
    return ["M " + " L ".join("%s %s" % (F(x), F(y)) for x, y in list(g.exterior.coords)[:-1]) + " Z"]


# Material Symbols "call" (outlined, 48 grid), (c) Google, Apache License 2.0 (LICENSE-APACHE):
# https://github.com/google/material-design-icons, symbols/web/call. Its silhouette and the two
# pads' hollows. Changed: scaled to this set's grid; the pads made bigger; a second line added along the handle, parallel
# to its outer edge, so the pads' hollows run on into each other and the handle has two edges.
MATERIAL_CALL = ("M39.75,42q-5.8,0-11.83-2.8T16.75,31.25T8.8,20.08T6,8.25Q6,7.29 6.64,6.64T8.25,6h7q0.7,0 "
                 "1.2,0.5t0.7,1.25l1.35,6.28q0.1,0.72-0.02,1.29t-0.54,0.99l-4.99,5.04q1.3,2.2 2.75,4.1t3.2,3.6q1.85,1.9 "
                 "3.9,3.47t4.3,2.77l4.75-4.9q0.5-0.55 1.16-0.75t1.29-0.1l5.95,1.3q0.75,0.2 1.25,0.8T42,33v6.75q0,0.96-0.64,"
                 "1.61T39.75,42Z")
MATERIAL_CALL_HOLES = ("M11.45,18.6l4.05-4.1L14.35,9H9q0.1,2.1 0.68,4.42t1.78,5.18Z",
                       "M29.9,36.75q2.05,0.95 4.45,1.55T39,39V33.65L33.85,32.6L29.9,36.75Z")

def svg_points(d, n=24):
    # a path of M/L/H/V/Q/T/Z commands (absolute or relative) as a list of points
    toks = re.findall(r"[MmLlHhVvQqTtZz]|-?(?:\d+\.?\d*|\.\d+)", d)
    pts, cur, start, last_c, cmd, k = [], (0.0, 0.0), (0.0, 0.0), None, None, 0
    num = lambda: float(toks[k])
    while k < len(toks):
        if toks[k].isalpha():
            cmd = toks[k]; k += 1
            if cmd in "Zz":
                cur = start; last_c = None
                continue
        rel = cmd.islower(); C = cmd.upper()
        ox, oy = cur if rel else (0.0, 0.0)
        if C in "ML":
            x, y = float(toks[k]) + ox, float(toks[k + 1]) + oy; k += 2
            if C == "M":
                start = (x, y); cmd = "l" if rel else "L"
            pts.append((x, y)); cur = (x, y); last_c = None
        elif C == "H":
            x = float(toks[k]) + (cur[0] if rel else 0); k += 1
            cur = (x, cur[1]); pts.append(cur); last_c = None
        elif C == "V":
            y = float(toks[k]) + (cur[1] if rel else 0); k += 1
            cur = (cur[0], y); pts.append(cur); last_c = None
        elif C in "QT":
            if C == "Q":
                c = (float(toks[k]) + ox, float(toks[k + 1]) + oy); k += 2
            else:
                c = (2 * cur[0] - last_c[0], 2 * cur[1] - last_c[1]) if last_c else cur
            e = (float(toks[k]) + ox, float(toks[k + 1]) + oy); k += 2
            for m in range(1, n + 1):
                t = m / n
                pts.append(((1 - t) ** 2 * cur[0] + 2 * (1 - t) * t * c[0] + t * t * e[0],
                            (1 - t) ** 2 * cur[1] + 2 * (1 - t) * t * c[1] + t * t * e[1]))
            cur, last_c = e, c
    return pts


def phone():
    # Material Symbols' "call" (see MATERIAL_CALL), in its own 48 grid, then fitted to PHONE_SIZE across.
    # The outline is Material's (the silhouette less the pads' hollows), its line this set's stroke, with one
    # change: a second line inside the handle, parallel to its outer edge, LINE + GAP + LINE deep,
    # so the gap runs from one pad's hollow to the other's and the pads no longer sit on a single
    # line; the pads made bigger (PAD_SCALE); the corners softened (SOFT_*). The fill is that same outer shape, solid. Both are drawn as they are (grow 0).
    from shapely import affinity
    LINE, GAP = 9 / (PHONE_SIZE / 36), PHONE_GAP                    # the set's stroke, in the 48 grid
    g = Polygon(svg_points(MATERIAL_CALL)).buffer(0)
    holes = unary_union([Polygon(svg_points(h)).buffer(0) for h in MATERIAL_CALL_HOLES])
    # the handle's outer edge: the silhouette's boundary on its hull, between the two pads
    hull = g.convex_hull.exterior
    ring = list(g.exterior.coords)
    on = [hull.distance(Point(p)) < 0.02 and p[1] > 11 and p[0] < 37 for p in ring]
    runs, cur = [], []
    for p, f in zip(ring + ring, on + on):
        if f:
            cur.append(p)
        elif cur:
            runs.append(cur); cur = []
    edge = LineString(max(runs, key=len))
    def band(depth):
        sides = [edge.buffer(sd * depth, single_sided=True, quad_segs=Q) for sd in (1, -1)]
        return max(sides, key=lambda x: x.intersection(g).area)        # the side inside
    gap = band(LINE + GAP).difference(band(LINE).buffer(0.001))
    shape = unary_union([g, band(2 * LINE + GAP)])
    # the pads made bigger: each block (the silhouette less its thin handle) scaled up from its
    # outer corner, its hollow the block less a LINE all round (Material's own corners: mitred)
    blocks = g.buffer(-1.8, quad_segs=Q).buffer(1.8, quad_segs=Q)
    big = []
    for b_ in getattr(blocks, "geoms", [blocks]):
        corner = (6, 6) if b_.centroid.x < 24 else (42, 42)
        big.append(affinity.scale(b_, PAD_SCALE, PAD_SCALE, origin=corner))
    # trimmed to the outer edge (the hull, on the handle's side of the diagonal only)
    big = unary_union(big).intersection(g.convex_hull.union(Polygon([(0, 0), (60, 0), (60, 60)])))
    shape = unary_union([shape, big])
    holes = big.buffer(-LINE, join_style=2)                            # the pads' hollows, a stroke in
    # the hollow as drawn (the pads' hollows and the handle's gap), its corners softened: its
    # outward ones by SOFT_HOLE, its inward ones (where the inner line bends into the pads) by
    # SOFT_IN + LINE; the outer shape is that hollow moved out by a line all round, so the line
    # keeps its width everywhere and the outside corners come out concentric with the hollow's
    hollow = unary_union([holes, gap]).intersection(shape.buffer(-LINE + 0.01, join_style=2))
    hollow = hollow.buffer(-SOFT_HOLE, quad_segs=Q).buffer(SOFT_HOLE, quad_segs=Q)
    hollow = hollow.buffer(SOFT_IN + LINE, quad_segs=Q).buffer(-SOFT_IN - LINE, quad_segs=Q)
    shape = hollow.buffer(LINE, quad_segs=Q)
    ink = shape.difference(hollow)
    k = PHONE_SIZE / 36
    def fit(x):
        x = affinity.scale(x, k, k, origin=(0, 0))
        return affinity.translate(x, 50 - 24 * k, 50 - 24 * k)
    return [path(fit(ink)), path(fit(shape))]


PHONE_GAP = 2.2
PAD_SCALE = 1.3
PHONE_SIZE = 77        # across (ink units): level with the set's other symbols (measured)
SOFT_OUT = 3.5         # corner rounding, in Material's 48 grid
SOFT_FAR = 3.5
SOFT_IN = 2.4
SOFT_HOLE = 0.9

RECIPES = {
    "square.and.pencil": square_and_pencil,
    "music.note": music_note,
    "phone": phone,
}


def write(name, paths):
    """The computed paths replace, in order, the long `d`s of <name>.svg, then <name>.fill.svg."""
    files = [p for p in (os.path.join(ROOT, "source", name + e) for e in (".svg", ".fill.svg")) if os.path.exists(p)]
    texts = [open(p).read() for p in files]
    longs = [(k, m) for k, s in enumerate(texts) for m in re.finditer(r' d="([^"]{400,})"', s)]
    if len(longs) != len(paths):
        sys.exit("%s: %d computed paths in the source, the recipe makes %d" % (name, len(longs), len(paths)))
    for (k, m), new in reversed(list(zip(longs, paths))):
        texts[k] = texts[k][:m.start(1)] + new + texts[k][m.end(1):]
    for p, s in zip(files, texts):
        open(p, "w").write(s)


if __name__ == "__main__":
    names = sys.argv[1:] or list(RECIPES)
    for name in names:
        if name not in RECIPES:
            sys.exit("no recipe for " + name + " (" + ", ".join(RECIPES) + ")")
        write(name, RECIPES[name]())
        print("wrote", name)
