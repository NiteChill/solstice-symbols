# The symbols whose shapes are computed, not drawn point by point: cut-outs (one shape passing
# behind another), the compose icon's opening, the music note's head. Each recipe builds its
# shapes from simple parts with booleans and writes the resulting paths into source/.
#
#   python3 -m venv ~/.cache/solstice-venv && ~/.cache/solstice-venv/bin/pip install shapely
#   ~/.cache/solstice-venv/bin/python tools/shapes.py [name ...]    (no name: all)
#   node tools/build.js
#
# A cut-out is never a mask: the back part's real outline (a stroke buffered by half a stroke,
# round caps and joins) minus the front (its inside too, for a closed front) grown by the gap,
# flattened into one shape, then opened by R (shrink by R, grow by R) so only the corners the
# cut made get rounded. The computed paths replace, in order, the long `d` attributes of the
# symbol's source (its hand-drawn parts are left alone).
import math, os, re, sys
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
H = 4.25   # half a stroke
R = 2.0    # the radius on a cut's corners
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


def cut(back, front, gap):
    g = back.difference(front.buffer(gap, quad_segs=Q))
    return g.buffer(-R, quad_segs=Q).buffer(R, quad_segs=Q)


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


def rr(x, y, w, h, r):
    """A rounded rect as M L C path data (corners as cubics)."""
    k = 0.5523 * r
    return ("M %s %s L %s %s C %s %s %s %s %s %s L %s %s C %s %s %s %s %s %s L %s %s C %s %s %s %s %s %s L %s %s C %s %s %s %s %s %s Z" % tuple(map(F, (
        x + r, y, x + w - r, y, x + w - r + k, y, x + w, y + r - k, x + w, y + r, x + w, y + h - r, x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h,
        x + r, y + h, x + r - k, y + h, x, y + h - r + k, x, y + h - r, x, y + r, x, y + r - k, x + r - k, y, x + r, y))))


# The cloud of partly cloudy and night cloud (its ink and inside hide what's behind it).
CLOUD = "M 24.72 87.34 C 15.36 87.34 9.12 81.1 9.12 72.52 C 9.12 64.72 14.58 58.87 22.38 58.09 C 24.33 48.34 31.74 42.1 41.1 42.1 C 50.85 42.1 58.26 48.73 59.82 58.09 C 67.23 59.26 72.3 65.11 72.3 72.91 C 72.3 81.1 66.06 87.34 57.48 87.34 Z"


def cloud_sun():
    # the sun's ring, (65, 38) r 15, behind the cloud at a gap of 7
    cloud = band(Polygon(flat(CLOUD)))
    return [path(cut(band(Point(65, 38).buffer(15, quad_segs=Q).exterior), cloud, 7))]


def cloud_moon():
    # the set's moon (outer circle r 38, bitten by r 31 through its two tips), scaled 0.58 and
    # centred at (70, 33), behind the cloud at a gap of 7
    cloud = band(Polygon(flat(CLOUD)))
    MS = .58
    M = lambda p: (70 + (p[0] - 50) * MS, 33 + (p[1] - 50) * MS)
    T1, T2 = (47.095, 12.111), (86.926, 58.971)
    mx, my = (T1[0] + T2[0]) / 2, (T1[1] + T2[1]) / 2
    dx, dy = T2[0] - T1[0], T2[1] - T1[1]
    q = math.hypot(dx, dy)
    hg = math.sqrt(31 * 31 - (q / 2) ** 2)
    ux, uy = -dy / q, dx / q
    cB = max(((mx + ux * hg, my + uy * hg), (mx - ux * hg, my - uy * hg)), key=lambda c: math.hypot(c[0] - 50, c[1] - 50))
    cres = Point(*M((50, 50))).buffer(38 * MS, quad_segs=128).difference(Point(*M(cB)).buffer(31 * MS, quad_segs=128))
    return [path(cut(band(cres.exterior), cloud, 7))]


def person_2():
    # the person behind (outline: its body's stroke; fill: its body whole) cut by the front
    # person (head and body, insides included) at a gap of 5
    body = "M 20 78 C 20 65 33 58 50 58 C 67 58 80 65 80 78 C 80 81.3 77.3 84 74 84 L 26 84 C 22.7 84 20 81.3 20 78 Z"

    def tf(d, s, dx, dy):
        o = []; isx = True
        for t in d.split():
            if t.isalpha(): o.append(t); isx = True; continue
            v = float(t); o.append(str((50 + (v - 50) * s + dx) if isx else (84 + (v - 84) * s + dy))); isx = not isx
        return " ".join(o)
    fb = Polygon(flat(tf(body, .85, -13, -4)))
    bb = Polygon(flat(tf(body, .7, 24, -12)))
    front = unary_union([Point(37, 34.1).buffer(11.9 + H, quad_segs=Q), band(fb)])
    return [path(cut(band(bb.exterior), front, 5)), path(cut(band(bb), front, 5))]


def shuffle():
    # the lower path passing under the upper one, at a gap of 4.25
    back = LineString(flat("M 12 70 L 24 70 C 40 70 46 30 62 30 L 85 30"))
    front = LineString(flat("M 12 30 L 24 30 C 40 30 46 70 62 70 L 85 70"))
    return [path(cut(band(back), band(front), 4.25))]


def square_on_square():
    # the square behind, whole, hidden by the front one at a gap of 5
    front = Polygon(flat(rr(32.25, 32.25, 55.5, 55.5, 12)))
    back = Polygon(flat(rr(12.25, 12.25, 55.5, 55.5, 12)))
    return [path(cut(band(back.exterior), band(front), 5))]


def bell_badge():
    # the bell (outline: its stroke; fill: whole), 2.5 up, cut by the badge (75, 19.5) r 9 at a
    # gap of 5
    bell = "M 48.6 24.06 C 60.64 24.06 68.38 33.52 68.38 45.56 L 68.38 57.6 C 68.38 63.62 71.82 67.92 76.12 71.36 C 78.27 73.08 77.41 75.66 74.83 75.66 L 22.37 75.66 C 19.79 75.66 18.93 73.08 21.08 71.36 C 25.38 67.92 28.82 63.62 28.82 57.6 L 28.82 45.56 C 28.82 33.52 36.56 24.06 48.6 24.06 Z"
    bp = Polygon([(x, y - 2.5) for x, y in flat(bell)])
    badge = Point(75, 19.5).buffer(9, quad_segs=Q)
    return [path(cut(band(bp.exterior), badge, 5)), path(cut(band(bp), badge, 5))]


def square_and_pencil():
    # the square's whole stroke minus a strip along the pencil (from its tip onward), as wide
    # as the pencil plus a gap of 7 each side; the cut's corners rounded
    def cub(a, b, c, d, n=24):
        return [tuple((1 - t)**3 * a[i] + 3 * (1 - t)**2 * t * b[i] + 3 * (1 - t) * t * t * c[i] + t**3 * d[i] for i in (0, 1))
                for t in [k / n for k in range(1, n + 1)]]
    pts = [(28, 18), (72, 18)] + cub((72, 18), (77.5, 18), (82, 22.5), (82, 28)) + [(82, 72)] + cub((82, 72), (82, 77.5), (77.5, 82), (72, 82)) \
        + [(28, 82)] + cub((28, 82), (22.5, 82), (18, 77.5), (18, 72)) + [(18, 28)] + cub((18, 28), (18, 22.5), (22.5, 18), (28, 18))
    square = LineString(pts).buffer(H, quad_segs=Q)
    T = (41.5, 56.5)
    u = (1 / math.sqrt(2), -1 / math.sqrt(2))
    n = (-u[1], u[0])
    w = 6 + 7
    P = lambda s, o: (T[0] + u[0] * s + n[0] * o, T[1] + u[1] * s + n[1] * o)
    strip = Polygon([P(0, -w), P(120, -w), P(120, w), P(0, w)])
    return [path(cut(square, strip, 0))]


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
    g = unary_union([Point(*c).buffer(r, quad_segs=64), Polygon(curve + [c]), box(42.5, 40, 51, 74.5)])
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
    LINE, GAP = 8.5 / (PHONE_SIZE / 36), PHONE_GAP                    # the set's stroke, in the 48 grid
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
    # the corners softened (48 grid units): the outer shape's outside and inside corners, and the
    # hollow's corners; no edge moves
    # (the pads' far corners, facing each other across the diagonal, rounder: SOFT_FAR)
    far = Polygon([(0, -10), (60, -10), (60, 50)])
    shape = unary_union([
        shape.buffer(-SOFT_FAR, quad_segs=Q).buffer(SOFT_FAR, quad_segs=Q).intersection(far),
        shape.buffer(-SOFT_OUT, quad_segs=Q).buffer(SOFT_OUT, quad_segs=Q).difference(far)])
    shape = shape.buffer(SOFT_IN, quad_segs=Q).buffer(-SOFT_IN, quad_segs=Q)
    # the hollow: the shape moved in by a line all round (in the pads their hollows, along the
    # handle exactly the gap), so the line keeps its width through every bend; its own corners
    # just softened
    hollow = shape.buffer(-LINE, quad_segs=Q)
    hollow = hollow.buffer(-SOFT_HOLE, quad_segs=Q).buffer(SOFT_HOLE, quad_segs=Q)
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
    "cloud.sun": cloud_sun,
    "cloud.moon": cloud_moon,
    "person.2": person_2,
    "shuffle": shuffle,
    "square.on.square": square_on_square,
    "bell.badge": bell_badge,
    "square.and.pencil": square_and_pencil,
    "music.note": music_note,
    "phone": phone,
}


def write(name, paths):
    p = os.path.join(ROOT, "source", name + ".svg")
    s = open(p).read()
    longs = list(re.finditer(r' d="([^"]{400,})"', s))
    if len(longs) != len(paths):
        sys.exit("%s: %d computed paths in the source, the recipe makes %d" % (name, len(longs), len(paths)))
    for m, new in reversed(list(zip(longs, paths))):
        s = s[:m.start(1)] + new + s[m.end(1):]
    open(p, "w").write(s)


if __name__ == "__main__":
    names = sys.argv[1:] or list(RECIPES)
    for name in names:
        if name not in RECIPES:
            sys.exit("no recipe for " + name + " (" + ", ".join(RECIPES) + ")")
        write(name, RECIPES[name]())
        print("wrote", name)
