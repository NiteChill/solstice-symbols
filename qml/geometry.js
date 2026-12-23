.pragma library
// The symbols' geometry: weight to stroke, the shapes whose size depends on the stroke (insets,
// meters) turned into SVG path data, and a path flattener for bounds. Shared by the renderer
// (QML) and tools/build.js (node loads it with the first line stripped).

// Allo's cap height, in em (1490 / 2048): a symbol's centre sits on the text's cap-height centre.
var CAP_HEIGHT = 0.7275
// The three scales.
var SCALES = { small: 0.783, medium: 1, large: 1.29 }

// The set's usual stroke: 0.085 em, in units. A part can be thinner or thicker (widthMul).
var STROKE = 8.5
function strokeFor() { return STROKE }

// The colours a layer can name (multicolor rendering). A renderer may give its own.
var COLORS = { red: "#ef4444", orange: "#f58220", yellow: "#f5b70a", green: "#2fb457", teal: "#14a8a0",
               blue: "#2f80ed", purple: "#8b5cf6", pink: "#ec4899", brown: "#a0785a", gray: "#8a8f98" }

// A name as asked for ("bell.slash.fill") to the symbol it is and its state: a symbol of that very
// name first, else the name less .fill and .slash where the symbol has them. base "" = unknown.
function resolveName(name, symbols) {
    var base = name || "", fill = false, slash = false
    if (!symbols[base] && /\.fill$/.test(base)) { base = base.slice(0, -5); fill = true }
    if (!symbols[base] && /\.slash$/.test(base)) { base = base.slice(0, -6); slash = true }
    var s = symbols[base]
    if (!s || (fill && !s.hasFill) || (slash && !s.hasSlash))
        return { base: "", fill: false, slash: false }
    return { base: base, fill: fill, slash: slash }
}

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

// One part's path at a stroke (units) and a value 0-1 (meters; below 0: as drawn, full).
function partPath(p, stroke, value) {
    if (p.type === "circle")
        return circlePath(p.cx, p.cy, p.r)
    if (p.type === "rect") {
        var rx = Math.max(p.rx || 0, 0.18 * Math.min(p.w, p.h)) // never squarer than 18 % of its short side
        if (p.meter === "x" && value >= 0)
            return growRectPath(p.x, p.y, p.w * Math.min(1, value), p.h, rx, 0.25 * stroke)
        return rectPath(p.x, p.y, p.w, p.h, rx)
    }
    if (p.meter === "turn" && value >= 0)
        return turnPath(p.d, p.pivot, turnAngle(p, value))
    if (p.meter === "length" && value >= 0) {
        // a ray: from its start along its direction, l0 at value 0 to l1 at 1 (0: a dot; a hair
        // of length keeps the round caps drawing one everywhere)
        var l = p.line, dx = l[2] - l[0], dy = l[3] - l[1], dl = Math.sqrt(dx * dx + dy * dy) || 1
        var len = Math.max(0.01, p.span[0] + (p.span[1] - p.span[0]) * Math.min(1, value))
        return "M " + n(l[0]) + " " + n(l[1]) + " L " + n(l[0] + dx / dl * len) + " " + n(l[1] + dy / dl * len)
    }
    return p.d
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
