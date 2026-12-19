.pragma library
// The symbols' geometry: weight to stroke, the shapes whose size depends on the stroke (insets,
// meters) turned into SVG path data, and a path flattener for bounds. Shared by the renderer
// (QML) and tools/build.js (node loads it with the first line stripped).

// Allo's cap height, in em (1490 / 2048): a symbol's centre sits on the text's cap-height centre.
var CAP_HEIGHT = 0.7275
// The three scales.
var SCALES = { small: 0.783, medium: 1, large: 1.29 }

// One weight (decided 2026-12-17: Apple uses its regular symbol weight almost everywhere): the
// stroke is 0.085 em, the regular stroke of Apple's symbols relative to their text, in units.
var STROKE = 8.5
function strokeFor() { return STROKE }

// A part's width multiplier, and a symbol's box ({ x0, width }).
function widthAt(p) { return p.widthMul }
function boxAt(sym) { return { x0: sym.x0, width: sym.width } }

// Where a symbol sits across: in the square slot (100 units, the symbol's height), centred, or
// with its own width and side bearings (a wide symbol always; any symbol when square is off).
// { left: units before the drawing, full: the whole width }
function slotAt(sym, square) {
    if (square && !sym.wide)
        return { left: (100 - sym.width) / 2, full: 100 }
    return { left: sym.left, full: sym.left + sym.width + sym.right }
}

// The cut on each side of a part passing in front of another (a slash): 0.8 of a stroke at 400
// (Apple's heart.slash: 0.78), growing half as fast as the stroke.
function gapFor(stroke) {
    return 0.4 * (STROKE + stroke)
}

function eraseWidth(stroke) {
    return stroke + 2 * gapFor(stroke)
}

function n(v) {
    return Math.round(v * 1000) / 1000
}

// A continuous ("squircle") corner, after Figma's published construction (smoothing 0.6, the
// iOS look): the curvature ramps up from the straight edge instead of jumping to a circle.
// K = the corner, u = unit direction arriving, v = unit direction leaving, r = radius,
// p = how far along each edge the corner starts. Returns path data from K - p u to K + p v.
var SMOOTHING = 0.6
function cornerPath(K, u, v, r, p) {
    var s = SMOOTHING
    var arcMeasure = 90 * (1 - s)
    var L = Math.sin(arcMeasure / 2 * Math.PI / 180) * r * Math.SQRT2
    var alpha = (90 - arcMeasure) / 2
    var p34 = r * Math.tan(alpha / 2 * Math.PI / 180)
    var beta = 45 * s
    var c = p34 * Math.cos(beta * Math.PI / 180)
    var d = c * Math.tan(beta * Math.PI / 180)
    var b = (p - L - c - d) / 3
    var a = 2 * b
    var S = [K[0] - p * u[0], K[1] - p * u[1]]
    function P(x, y) { return n(S[0] + x * u[0] + y * v[0]) + " " + n(S[1] + x * u[1] + y * v[1]) }
    var e1x = a + b + c, e1y = d
    var e2x = e1x + L, e2y = e1y + L
    var cross = u[0] * v[1] - u[1] * v[0]
    return " C " + P(a, 0) + " " + P(a + b, 0) + " " + P(e1x, e1y)
        + " A " + n(r) + " " + n(r) + " 0 0 " + (cross > 0 ? 1 : 0) + " " + P(e2x, e2y)
        + " C " + P(e2x + d, e2y + c) + " " + P(e2x + d, e2y + b + c) + " " + P(e2x + d, e2y + a + b + c)
}

function rectPath(x, y, w, h, rx) {
    if (w <= 0 || h <= 0)
        return ""
    var r = Math.max(0, Math.min(rx, w / 2, h / 2))
    if (r === 0)
        return "M " + n(x) + " " + n(y) + " H " + n(x + w) + " V " + n(y + h) + " H " + n(x) + " Z"
    // The smoothed corner reaches (1 + smoothing) r along each edge; when the side is too short,
    // the smoothing gives way first (a pill stays a pill).
    var p = Math.min((1 + SMOOTHING) * r, w / 2, h / 2)
    var rr = Math.min(r, p)
    if (p < (1 + SMOOTHING) * r) {
        // Not enough room to smooth: plain arcs.
        var a = " A " + n(r) + " " + n(r) + " 0 0 1 "
        return "M " + n(x + r) + " " + n(y)
            + " H " + n(x + w - r) + a + n(x + w) + " " + n(y + r)
            + " V " + n(y + h - r) + a + n(x + w - r) + " " + n(y + h)
            + " H " + n(x + r) + a + n(x) + " " + n(y + h - r)
            + " V " + n(y + r) + a + n(x + r) + " " + n(y) + " Z"
    }
    return "M " + n(x + p) + " " + n(y)
        + " H " + n(x + w - p) + cornerPath([x + w, y], [1, 0], [0, 1], rr, p)
        + " V " + n(y + h - p) + cornerPath([x + w, y + h], [0, 1], [-1, 0], rr, p)
        + " H " + n(x + p) + cornerPath([x, y + h], [-1, 0], [0, -1], rr, p)
        + " V " + n(y + p) + cornerPath([x, y], [0, -1], [1, 0], rr, p) + " Z"
}

// A polyline / polygon with every corner filleted by a circle of `r` (units) on its centre
// line: the outside corner gets r + stroke / 2, the inside r - stroke / 2, so both edges of the
// line are rounded (a plain round join leaves the inside sharp: it looks clunky). The
// fillet shrinks where a segment is too short to hold it.
function polyPath(pts, closed, r) {
    var N = pts.length
    if (N < 2)
        return ""
    function sub(a, b) { return [a[0] - b[0], a[1] - b[1]] }
    function len(a) { return Math.hypot(a[0], a[1]) }
    function radius(i) { return typeof r === "number" ? r : (r[i] || 0) }
    function corner(i) {
        var r = radius(i)
        var P0 = pts[(i - 1 + N) % N], P1 = pts[i], P2 = pts[(i + 1) % N]
        var d1 = sub(P1, P0), d2 = sub(P2, P1)
        var l1 = len(d1), l2 = len(d2)
        var u = [d1[0] / l1, d1[1] / l1], v = [d2[0] / l2, d2[1] / l2]
        var cosT = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))
        var turn = Math.acos(cosT)            // how much the line turns
        if (turn < 1e-3 || r <= 0)
            return { a: P1, b: P1, arc: "" }
        var t = r * Math.tan(turn / 2)         // tangent length
        var tMax = Math.min(l1, l2) / 2
        var rr = r
        if (t > tMax) { t = tMax; rr = t / Math.tan(turn / 2) }
        var A = [P1[0] - u[0] * t, P1[1] - u[1] * t], B = [P1[0] + v[0] * t, P1[1] + v[1] * t]
        var sweep = (u[0] * v[1] - u[1] * v[0]) > 0 ? 1 : 0
        return { a: A, b: B, arc: " A " + n(rr) + " " + n(rr) + " 0 0 " + sweep + " " + n(B[0]) + " " + n(B[1]) }
    }
    var out
    if (closed) {
        var c0 = corner(0)
        out = "M " + n(c0.b[0]) + " " + n(c0.b[1])
        for (var i = 1; i <= N; i++) {
            var c = corner(i % N)
            out += " L " + n(c.a[0]) + " " + n(c.a[1]) + c.arc
        }
        return out + " Z"
    }
    out = "M " + n(pts[0][0]) + " " + n(pts[0][1])
    for (var k = 1; k < N - 1; k++) {
        var cc = corner(k)
        out += " L " + n(cc.a[0]) + " " + n(cc.a[1]) + cc.arc
    }
    return out + " L " + n(pts[N - 1][0]) + " " + n(pts[N - 1][1])
}

// A meter that grows from the left (a battery's charge): the full shape clipped by a straight
// right edge whose corners start small (`rmin`) and round up with the width, reaching the
// shape's own radius as soon as there is room (w = 2 r); from there on it is the plain rect.
// Near 0 the left corners are clipped too, the small fillets joining the edge to them.
function growRectPath(x, y, w, h, r, rmin) {
    if (w <= 0 || h <= 0)
        return ""
    r = Math.max(0, Math.min(r, h / 2))
    if (w >= 2 * r)
        return rectPath(x, y, w, h, r)
    var c = x + w
    var rf = Math.min(Math.max(rmin, w - r), r, w / 2, h / 2)
    var a = function (rad) { return " A " + n(rad) + " " + n(rad) + " 0 0 1 " }
    if (c - rf >= x + r - 1e-9)
        // the fillets meet the top and bottom edges
        return "M " + n(x + r) + " " + n(y) + " H " + n(c - rf) + a(rf) + n(c) + " " + n(y + rf)
            + " V " + n(y + h - rf) + a(rf) + n(c - rf) + " " + n(y + h) + " H " + n(x + r)
            + a(r) + n(x) + " " + n(y + h - r) + " V " + n(y + r) + a(r) + n(x + r) + " " + n(y) + " Z"
    // the fillets meet the left corners' arcs: a circle rf inside the edge, inside the arc
    var cx = c - rf, ox = x + r, dx = cx - ox, k = r - rf
    var dy = Math.sqrt(Math.max(0, k * k - dx * dx))
    var ty = y + r - dy, by = y + h - r + dy               // fillet centres (top, bottom)
    var T = [ox + dx * r / k, y + r - dy * r / k]           // tangent points on the arcs
    var B = [ox + dx * r / k, y + h - r + dy * r / k]
    return "M " + n(T[0]) + " " + n(T[1]) + a(rf) + n(c) + " " + n(ty)
        + " V " + n(by) + a(rf) + n(B[0]) + " " + n(B[1])
        + a(r) + n(x) + " " + n(y + h - r) + " V " + n(y + r) + a(r) + n(T[0]) + " " + n(T[1]) + " Z"
}

// A meter that cuts: the rounded rect (plain arc corners, which rectPath also draws when
// rx >= 0.3125 of the short side) clipped at x + w * v by a straight edge, the way a level
// stops inside a battery. Empty at 0, the whole shape at 1.
function cutRectPath(x, y, w, h, r, v) {
    var c = x + w * v
    if (v <= 0 || w <= 0 || h <= 0)
        return ""
    var a = " A " + n(r) + " " + n(r) + " 0 0 1 "
    var L = x + r, R = x + w - r
    if (c >= x + w - 1e-6)
        return "M " + n(L) + " " + n(y) + " H " + n(R) + a + n(x + w) + " " + n(y + r)
            + " V " + n(y + h - r) + a + n(R) + " " + n(y + h) + " H " + n(L) + a + n(x) + " " + n(y + h - r)
            + " V " + n(y + r) + a + n(L) + " " + n(y) + " Z"
    if (c >= R) {
        var d1 = Math.sqrt(Math.max(0, r * r - (c - R) * (c - R)))
        return "M " + n(L) + " " + n(y) + " H " + n(R) + a + n(c) + " " + n(y + r - d1)
            + " V " + n(y + h - r + d1) + a + n(R) + " " + n(y + h) + " H " + n(L) + a + n(x) + " " + n(y + h - r)
            + " V " + n(y + r) + a + n(L) + " " + n(y) + " Z"
    }
    if (c >= L)
        return "M " + n(L) + " " + n(y) + " H " + n(c) + " V " + n(y + h) + " H " + n(L) + a + n(x) + " " + n(y + h - r)
            + " V " + n(y + r) + a + n(L) + " " + n(y) + " Z"
    var d2 = Math.sqrt(Math.max(0, r * r - (L - c) * (L - c)))
    return "M " + n(c) + " " + n(y + r - d2) + " V " + n(y + h - r + d2) + a + n(x) + " " + n(y + h - r)
        + " V " + n(y + r) + a + n(c) + " " + n(y + r - d2) + " Z"
}

function circlePath(cx, cy, r) {
    if (r <= 0)
        return ""
    var a = " A " + n(r) + " " + n(r) + " 0 1 0 "
    return "M " + n(cx - r) + " " + n(cy) + a + n(cx + r) + " " + n(cy) + a + n(cx - r) + " " + n(cy) + " Z"
}

// A needle's angle (radians) at a value: a0 at 0 to a1 at 1 (degrees in the source).
function turnAngle(p, value) {
    var v = Math.max(0, Math.min(1, value))
    return (p.sweep[0] + (p.sweep[1] - p.sweep[0]) * v) * Math.PI / 180
}

// Path data (absolute M L C A Z) turned by `ang` about `pivot`. Arcs keep their radii (a
// needle is drawn with circular arcs, so their own rotation does not matter).
function turnPath(d, pivot, ang) {
    var cs = Math.cos(ang), sn = Math.sin(ang)
    var t = d.trim().split(/[\s,]+/), out = [], i = 0
    function pt() {
        var x = +t[i] - pivot[0], y = +t[i + 1] - pivot[1]; i += 2
        out.push(n(pivot[0] + x * cs - y * sn), n(pivot[1] + x * sn + y * cs))
    }
    while (i < t.length) {
        var c = t[i++]
        out.push(c)
        if (c === "M" || c === "L") pt()
        else if (c === "C") { pt(); pt(); pt() }
        else if (c === "A") { out.push(t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4]); i += 5; pt() }
    }
    return out.join(" ")
}

// A closed polygon pushed out by d, its corners kept sharp (mitred); its fillets follow: an outside
// corner's grows by d (a sharp one stays sharp), an inside one's shrinks by d. Drawn with a round
// stroke of width w after that, the corners end rounded by the fillet + d + w / 2 (as one round
// stroke of width 2 (d + w / 2) would) or, where sharp, by w / 2 only.
function growPoly(pts, rs, d) {
    var N = pts.length, A = 0
    for (var i = 0; i < N; i++) {
        var a = pts[i], b = pts[(i + 1) % N]
        A += a[0] * b[1] - b[0] * a[1]
    }
    var sg = A > 0 ? 1 : -1
    function nrm(a, b) {
        var ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey) || 1
        return [sg * ey / l, -sg * ex / l]
    }
    var out = [], ro = []
    for (var k = 0; k < N; k++) {
        var P0 = pts[(k - 1 + N) % N], P1 = pts[k], P2 = pts[(k + 1) % N]
        var n1 = nrm(P0, P1), n2 = nrm(P1, P2)
        var c = 1 + n1[0] * n2[0] + n1[1] * n2[1]
        out.push([P1[0] + d * (n1[0] + n2[0]) / c, P1[1] + d * (n1[1] + n2[1]) / c])
        var cross = (P1[0] - P0[0]) * (P2[1] - P1[1]) - (P1[1] - P0[1]) * (P2[0] - P1[0])
        var r = rs[k] || 0
        ro.push(cross * sg > 0 ? (r > 0 ? r + d : 0) : Math.max(r - d, 0))
    }
    return { pts: out, rs: ro }
}

// One part's path at a stroke (units) and a value 0-1 (meters).
function partPath(p, stroke, value) {
    // inset: in strokes (follows the weight); gap: fixed units on top (a space that must stay open)
    var i = (p.inset || 0) * stroke + (p.gap || 0)
    if (p.type === "path" && p.meter === "length" && value >= 0) {
        // a ray: from its start along its direction, l0 at value 0 to l1 at 1 (0: a dot; a hair
        // of length keeps the round caps drawing one everywhere)
        var l = p.line, dx = l[2] - l[0], dy = l[3] - l[1], dl = Math.sqrt(dx * dx + dy * dy) || 1
        var vl = Math.max(0, Math.min(1, value))
        var len = Math.max(0.01, p.span[0] + (p.span[1] - p.span[0]) * vl)
        return "M " + n(l[0]) + " " + n(l[1]) + " L " + n(l[0] + dx / dl * len) + " " + n(l[1] + dy / dl * len)
    }
    if (p.type === "path")
        return p.meter === "turn" && value >= 0 ? turnPath(p.d, p.pivot, turnAngle(p, value)) : p.d
    if (p.type === "poly") {
        var pts = p.points
        if (p.meter === "turn" && value >= 0) {
            // a needle: turned about its pivot, a0 at value 0 to a1 at value 1 (degrees)
            var ang = turnAngle(p, value)
            var cs = Math.cos(ang), sn = Math.sin(ang), px = p.pivot[0], py = p.pivot[1]
            pts = []
            for (var q = 0; q < p.points.length; q++) {
                var dx = p.points[q][0] - px, dy = p.points[q][1] - py
                pts.push([px + dx * cs - dy * sn, py + dx * sn + dy * cs])
            }
        }
        // data-round: one radius for every corner, or one per point (in strokes). A list may
        // arrive from QML as a Qt list, not a JS Array: test for a number instead.
        var rs = []
        for (var k = 0; k < pts.length; k++)
            rs.push((typeof p.round === "number" || !p.round ? (p.round || 0) : (p.round[k] || 0)) * stroke)
        // a solid grown by less than a full half stroke (grow < 1): offset first by the rest,
        // corners sharp, so the whole growth stays half a stroke
        if (p.kind === "solid" && p.grow > 0 && p.grow < 1 && p.closed) {
            var g = growPoly(pts, rs, (1 - p.grow) * stroke * (p.widthMul || 1) / 2)
            return polyPath(g.pts, true, g.rs)
        }
        return polyPath(pts, p.closed, rs)
    }
    if (p.type === "circle")
        return circlePath(p.cx, p.cy, p.r - i)
    if (p.type === "rect") {
        var w = p.w - 2 * i
        if (p.meter === "cut") {
            var vc = value < 0 ? 1 : Math.max(0, Math.min(1, value))
            var hc = p.h - 2 * i
            return cutRectPath(p.x + i, p.y + i, w, hc, Math.min(Math.max((p.rx || 0) - i, 0), w / 2, hc / 2), vc)
        }
        var h = p.h - 2 * i
        var rx = Math.max((p.rx || 0) - i, 0.18 * Math.min(p.w - 2 * i, h))
        if (p.meter) {
            var v = value < 0 ? 1 : Math.min(1, value) // no value: full
            v = Math.max(0, v)
            if (v <= 0)
                return ""
            return growRectPath(p.x + i, p.y + i, w * v, h, rx, 0.25 * stroke)
        }
        // Concentric (rx - inset), but never squarer than 18 % of its own short side.
        return rectPath(p.x + i, p.y + i, w, h, rx)
    }
    return ""
}

function groupPath(parts, stroke, value) {
    var out = []
    for (var k = 0; k < parts.length; k++) {
        var d = partPath(parts[k], stroke, value)
        if (d !== "")
            out.push(d)
    }
    return out.join(" ")
}

// Absolute path data (M L H V C Q A Z) to points, for bounds and checks.
function flatten(d) {
    var tok = d.match(/[MLHVCQAZmlhvcqaz]|-?\d*\.?\d+(?:e-?\d+)?/g) || []
    var pts = [], i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0
    function num() { return parseFloat(tok[i++]) }
    while (i < tok.length) {
        if (/[A-Za-z]/.test(tok[i]))
            cmd = tok[i++]
        if (cmd !== cmd.toUpperCase())
            throw new Error("relative commands aren't allowed: " + cmd)
        if (cmd === "M") { x = num(); y = num(); sx = x; sy = y; pts.push([x, y]); cmd = "L" }
        else if (cmd === "L") { x = num(); y = num(); pts.push([x, y]) }
        else if (cmd === "H") { x = num(); pts.push([x, y]) }
        else if (cmd === "V") { y = num(); pts.push([x, y]) }
        else if (cmd === "Z") { x = sx; y = sy; pts.push([x, y]) }
        else if (cmd === "C" || cmd === "Q") {
            var c = cmd === "C" ? [num(), num(), num(), num()] : [num(), num()]
            var ex = num(), ey = num()
            for (var t = 1; t <= 16; t++) {
                var s = t / 16, u = 1 - s, px, py
                if (cmd === "C") {
                    px = u * u * u * x + 3 * u * u * s * c[0] + 3 * u * s * s * c[2] + s * s * s * ex
                    py = u * u * u * y + 3 * u * u * s * c[1] + 3 * u * s * s * c[3] + s * s * s * ey
                } else {
                    px = u * u * x + 2 * u * s * c[0] + s * s * ex
                    py = u * u * y + 2 * u * s * c[1] + s * s * ey
                }
                pts.push([px, py])
            }
            x = ex; y = ey
        } else if (cmd === "A") {
            var rx = num(), ry = num(); num()
            var large = num(), sweep = num(), ax = num(), ay = num()
            arcPoints(x, y, rx, ry, large, sweep, ax, ay, pts)
            x = ax; y = ay
        } else {
            throw new Error("unknown path command: " + cmd)
        }
    }
    return pts
}

// SVG endpoint arc (no rotation) to points.
function arcPoints(x1, y1, rx, ry, large, sweep, x2, y2, pts) {
    var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2
    var lam = dx * dx / (rx * rx) + dy * dy / (ry * ry)
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam) }
    var num_ = rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx
    var co = Math.sqrt(Math.max(0, num_ / (rx * rx * dy * dy + ry * ry * dx * dx)))
    if (large === sweep)
        co = -co
    var cx = co * rx * dy / ry + (x1 + x2) / 2, cy = -co * ry * dx / rx + (y1 + y2) / 2
    var a1 = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx)
    var a2 = Math.atan2((y2 - cy) / ry, (x2 - cx) / rx)
    var da = a2 - a1
    if (sweep && da < 0) da += 2 * Math.PI
    if (!sweep && da > 0) da -= 2 * Math.PI
    for (var t = 1; t <= 32; t++) {
        var a = a1 + da * t / 32
        pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)])
    }
}
