.pragma library
// The symbols' geometry: weight to stroke, the shapes whose size depends on the stroke (insets,
// meters) turned into SVG path data, and a path flattener for bounds. Shared by the renderer
// (QML) and tools/build.js (node loads it with the first line stripped).

// Allo's cap height, in em (1490 / 2048): a symbol's centre sits on the text's cap-height centre.
var CAP_HEIGHT = 0.7275
// The three scales.
var SCALES = { small: 0.783, medium: 1, large: 1.29 }

// The set's one line: 0.09 em, in units. (widthMul: icons not redrawn yet, and lines shrunk into a container.)
var STROKE = 9
function strokeFor() { return STROKE }

// The colours a layer can name (multicolor rendering). A renderer may give its own.
var COLORS = { red: "#ef4444", orange: "#f58220", yellow: "#f5b70a", green: "#2fb457", teal: "#14a8a0",
               blue: "#2f80ed", purple: "#8b5cf6", pink: "#ec4899", brown: "#a0785a", gray: "#8a8f98" }

// A name as asked for ("bell.fill") to the symbol it is and whether it's filled: a symbol of that
// very name first, else the name less .fill where the symbol has one. base "" = unknown.
function resolveName(name, symbols) {
    var base = name || "", fill = false
    if (!symbols[base] && /\.fill$/.test(base)) { base = base.slice(0, -5); fill = true }
    var s = symbols[base]
    if (!s || (fill && !s.hasFill))
        return { base: "", fill: false }
    return { base: base, fill: fill }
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

// The same bar once another layer has cut it (`d`, the cut shape; `bar`: the whole rect): what is
// left of growRectPath's front edge. The edge is a curve x = edge(y), so the outline's crossings
// with it, sorted by y, pair up: each pair is joined along the edge.
function growCutPath(d, bar, value, rmin) {
    var x = bar[0], y = bar[1], h = bar[3], w = bar[2] * value
    if (value >= 1)
        return d
    if (w <= 0)
        return ""
    var r = Math.max(0, Math.min(Math.max(bar[4] || 0, 0.18 * Math.min(bar[2], h)), h / 2))
    var rf = w >= 2 * r ? r : Math.min(Math.max(rmin, w - r), r, w / 2, h / 2)
    var cx = x + w - rf, top = y + rf
    if (cx < x + r) { // the fillets meet the left corners' arcs
        var k = r - rf, dx = cx - x - r
        top = y + r - Math.sqrt(Math.max(0, k * k - dx * dx))
    }
    var bottom = 2 * y + h - top
    function edge(py) {
        var t = Math.max(0, top - py, py - bottom)
        return t > rf + 0.05 ? -1e6 : cx + Math.sqrt(Math.max(0, rf * rf - t * t))
    }
    // the outline as lines and cubics, cut where it crosses the edge: curves stay curves (Qt
    // drops shapes made of many tiny lines)
    function at(s, u) {
        if (s.length === 2)
            return [s[0][0] + (s[1][0] - s[0][0]) * u, s[0][1] + (s[1][1] - s[0][1]) * u]
        var v = 1 - u, a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, e = u * u * u
        return [a * s[0][0] + b * s[1][0] + c * s[2][0] + e * s[3][0], a * s[0][1] + b * s[1][1] + c * s[2][1] + e * s[3][1]]
    }
    function mix(a, b, u) { return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] }
    function head(s, u) { // from the start to u
        if (s.length === 2) return [s[0], at(s, u)]
        var a = mix(s[0], s[1], u), b = mix(s[1], s[2], u), c = mix(s[2], s[3], u), d1 = mix(a, b, u), d2 = mix(b, c, u)
        return [s[0], a, d1, mix(d1, d2, u)]
    }
    function piece(s, u, v) { // from u to v
        var h = v < 1 ? head(s, v) : s
        return u > 0 ? head(h.slice().reverse(), 1 - u / v).reverse() : h
    }
    function inside(q) { return q[0] <= edge(q[1]) }
    function pt(q) { return n(q[0]) + " " + n(q[1]) }
    function draw(s) { return s.length === 2 ? " L " + pt(s[1]) : " C " + pt(s[1]) + " " + pt(s[2]) + " " + pt(s[3]) }
    function far(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > 0.02 }
    var chains = [], ends = [], out = [], subs = d.split("M")
    for (var s = 1; s < subs.length; s++) {
        var tok = subs[s].match(/[LCZ]|-?\d*\.?\d+(?:e-?\d+)?/g), segs = [], cmd = "L", k0 = 2
        var start = [+tok[0], +tok[1]], pos = start
        while (k0 < tok.length) {
            if (/[LCZ]/.test(tok[k0])) cmd = tok[k0++]
            if (cmd === "Z") break
            var seg = [pos]
            for (var m = 0; m < (cmd === "C" ? 3 : 1); m++) { seg.push([+tok[k0], +tok[k0 + 1]]); k0 += 2 }
            pos = seg[seg.length - 1]
            if (far(seg[0], pos)) segs.push(seg)
        }
        if (far(pos, start)) segs.push([pos, start])
        // every segment cut at its crossings: runs of pieces inside
        var runs = [], run = null
        for (var i = 0; i < segs.length; i++) {
            var from = 0, was = inside(segs[i][0])
            for (var j = 1; j <= 32; j++) {
                var now = inside(at(segs[i], j / 32))
                if (now !== was) {
                    var lo = (j - 1) / 32, hi = j / 32
                    for (var q = 0; q < 24; q++) { var mid = (lo + hi) / 2; if (inside(at(segs[i], mid)) === was) lo = mid; else hi = mid }
                    if (was) { (run || (run = { list: [], open: true })).list.push(piece(segs[i], from, lo)); run.ended = true; runs.push(run); run = null }
                    else run = { list: [] }
                    from = hi; was = now
                }
            }
            if (was) (run || (run = { list: [], open: true })).list.push(from > 0 ? piece(segs[i], from, 1) : segs[i])
        }
        if (run && !runs.length && run.open) { out.push("M" + subs[s].trim()); continue } // all of it inside
        if (run) { // the run in progress joins the one that opened the outline
            if (runs.length && runs[0].open) runs[0].list = run.list.concat(runs[0].list)
            else runs.push(run)
        }
        for (var r0 = 0; r0 < runs.length; r0++) {
            var l = runs[r0].list, z = l[l.length - 1]
            runs[r0].from = l[0][0]; runs[r0].to = z[z.length - 1]
            chains.push(runs[r0])
            ends.push({ y: runs[r0].from[1], chain: runs[r0], start: true }, { y: runs[r0].to[1], chain: runs[r0], start: false })
        }
    }
    ends.sort(function (a, b) { return a.y - b.y })
    for (var e = 0; e + 1 < ends.length; e += 2) {
        var u = ends[e].start ? ends[e + 1] : ends[e], v = ends[e].start ? ends[e] : ends[e + 1]
        // along the edge, from a run's end to the next one's start: fillet, straight, fillet
        var down = v.y > u.y, stops = [top, bottom].filter(function (y0) { return y0 > Math.min(u.y, v.y) + 0.02 && y0 < Math.max(u.y, v.y) - 0.02 })
        if (!down) stops.reverse()
        var prev = u.y, link = ""
        stops.concat([v.y]).forEach(function (y1, i1, all) {
            var half = (prev + y1) / 2, q1 = i1 === all.length - 1 ? v.chain.from : [edge(y1), y1]
            link += half < top || half > bottom ? " A " + n(rf) + " " + n(rf) + " 0 0 " + (down ? 1 : 0) + " " + pt(q1) : " L " + pt(q1)
            prev = y1
        })
        u.chain.next = v.chain
        u.chain.link = link
    }
    for (var c0 = 0; c0 < chains.length; c0++) {
        var path = "", on = chains[c0]
        if (on.done) continue
        path = "M " + pt(on.from)
        while (on && !on.done) { on.done = true; path += on.list.map(draw).join("") + (on.link || ""); on = on.next }
        out.push(path + " Z")
    }
    return out.join(" ")
}

function circlePath(cx, cy, r) {
    if (r <= 0)
        return ""
    var a = " A " + n(r) + " " + n(r) + " 0 1 0 "
    return "M " + n(cx - r) + " " + n(cy) + a + n(cx + r) + " " + n(cy) + a + n(cx - r) + " " + n(cy) + " Z"
}

// A step's alpha where the light runs round the steps (unlit "trail": a loader), at a phase 0-1:
// full at the head, fading to 0.12 all the way round behind it, and up again as the head comes.
function trailAlpha(level, levels, phase) {
    var age = (((phase * levels - (level - 1)) % levels) + levels) % levels, last = levels - 1
    return age <= last ? 1 - 0.88 * age / last : 0.12 + 0.88 * (age - last)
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
    if (p.meter === "x" && value >= 0) // cut by another layer
        return growCutPath(p.d, p.bar, value, 0.25 * stroke)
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
