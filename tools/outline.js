// Lines into shapes: the real outline of strokes and solids, joined, cut and rounded. Used for the
// finished SVGs (icons) and for the cut-outs (one shape passing behind another).
//
// Curves become fine polygons, the operations run on whole numbers (Clipper: they can't fail on
// touching or overlapping edges), then the result is drawn again with as few nodes as it needs:
// straight lines, and cubics with nodes at the corners and at the extremes.
"use strict"
const C = require("clipper-lib")
const { STROKE, commands, transformPath, r3 } = require("./svg.js")

const UNIT = 1e5          // whole numbers per unit
const STEP = 0.35         // the longest piece of a flattened curve; anything longer is a line
const FIT = 0.01         // how far a fitted curve may stray, in units
const CORNER = 14 * Math.PI / 180

const EVEN = C.PolyFillType.pftEvenOdd, NONZERO = C.PolyFillType.pftNonZero
const toInt = (pts) => pts.map(([x, y]) => ({ X: Math.round(x * UNIT), Y: Math.round(y * UNIT) }))

// Path data as fine polylines: [{ pts, closed }].
function sample(d) {
    const turn = [Math.cos(1), Math.sin(1), -Math.sin(1), Math.cos(1), 0, 0], back = [turn[0], -turn[1], -turn[2], turn[3], 0, 0]
    // arcs as cubics: turning a path out and back leaves only M L C Q Z
    const cmds = commands(d).some((c) => c[0] === "A") ? transformPath(transformPath(commands(d), turn), back) : commands(d)
    const out = []
    let cur = null, x = 0, y = 0
    const to = (a, b) => { if (Math.hypot(a - x, b - y) > 1e-6) cur.pts.push([a, b]); x = a; y = b }
    const curve = (P, len) => {
        const n = Math.max(16, Math.ceil(len / STEP * 1.2))
        for (let i = 1; i <= n; i++) to(...P(i / n))
    }
    for (const c of cmds) {
        if (c[0] === "M") { cur = { pts: [[c[1], c[2]]], closed: false }; out.push(cur); x = c[1]; y = c[2] }
        else if (c[0] === "Z") { cur.closed = true; [x, y] = cur.pts[0] }
        else if (c[0] === "L") to(c[1], c[2])
        else if (c[0] === "H") to(c[1], y)
        else if (c[0] === "V") to(x, c[1])
        else {
            const p = [[x, y]]
            for (let i = 1; i < c.length; i += 2) p.push([c[i], c[i + 1]])
            const len = p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0)
            const at = (t, k) => { const u = 1 - t; return p.length === 4
                ? u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k]
                : u * u * p[0][k] + 2 * u * t * p[1][k] + t * t * p[2][k] }
            curve((t) => [at(t, 0), at(t, 1)], len)
        }
    }
    for (const s of out) {
        const a = s.pts[0], b = s.pts[s.pts.length - 1]
        if (s.closed && s.pts.length > 1 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) s.pts.pop()
    }
    return out
}

function op(a, b, type, rule = NONZERO) {
    const c = new C.Clipper(), out = new C.Paths()
    c.AddPaths(a, C.PolyType.ptSubject, true)
    if (b.length) c.AddPaths(b, C.PolyType.ptClip, true)
    c.Execute(type, out, rule, NONZERO)
    return out
}
const union = (list, rule) => list.length === 1 && rule === undefined ? list[0] : op([].concat(...list), [], C.ClipType.ctUnion, rule)
const minus = (a, b) => b.length ? op(a, b, C.ClipType.ctDifference) : a
function offset(paths, by, end) {
    const o = new C.ClipperOffset(2, 0.004 * UNIT), out = new C.Paths()
    o.AddPaths(paths, C.JoinType.jtRound, end)
    o.Execute(out, by * UNIT)
    return out
}
function band(d, width) {
    return union(sample(d).map((s) => {
        const pts = s.pts.length > 1 ? s.pts : [s.pts[0], [s.pts[0][0] + 1e-4, s.pts[0][1]]]
        return offset([toInt(pts)], width / 2, s.closed ? C.EndType.etClosedLine : C.EndType.etOpenRound)
    }))
}
// Shrunk by r, then grown back: only corners sharper than r change, the cut's own.
const soften = (shape, r) => r ? offset(offset(shape, -r, C.EndType.etClosedPolygon), r, C.EndType.etClosedPolygon) : shape
const area = (shape) => Math.abs(shape.reduce((s, p) => s + C.Clipper.Area(p), 0)) / UNIT / UNIT

// --- fitting -------------------------------------------------------------------------------

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const len = (a) => Math.hypot(a[0], a[1]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l] }
const angle = (u, v) => Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], dot(u, v)))
const bez = (b, t) => { const u = 1 - t; return [0, 1].map((k) => u * u * u * b[0][k] + 3 * u * u * t * b[1][k] + 3 * u * t * t * b[2][k] + t * t * t * b[3][k]) }

// One cubic through pts, leaving along t0 and arriving along t1 (least squares, Schneider's
// method), and where it strays most.
function oneCubic(pts, t0, t1) {
    const n = pts.length - 1, a = pts[0], z = pts[n], chord = len(sub(z, a))
    let u = [0]
    for (let i = 1; i <= n; i++) u.push(u[i - 1] + len(sub(pts[i], pts[i - 1])))
    u = u.map((v) => v / u[n])
    let best = null
    for (let round = 0; round < 6; round++) {
        let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0
        for (let i = 0; i <= n; i++) {
            const t = u[i], s = 1 - t, b1 = 3 * s * s * t, b2 = 3 * s * t * t, e0 = s * s * s + b1, e1 = t * t * t + b2
            const A = [t0[0] * b1, t0[1] * b1], B = [t1[0] * b2, t1[1] * b2]
            const r = [pts[i][0] - a[0] * e0 - z[0] * e1, pts[i][1] - a[1] * e0 - z[1] * e1]
            c00 += dot(A, A); c01 += dot(A, B); c11 += dot(B, B); x0 += dot(A, r); x1 += dot(B, r)
        }
        const det = c00 * c11 - c01 * c01
        let l0 = det ? (x0 * c11 - x1 * c01) / det : 0, l1 = det ? (c00 * x1 - c01 * x0) / det : 0
        if (!(l0 > chord * 1e-3) || !(l1 > chord * 1e-3)) l0 = l1 = chord / 3
        const b = [a, [a[0] + t0[0] * l0, a[1] + t0[1] * l0], [z[0] + t1[0] * l1, z[1] + t1[1] * l1], z]
        let err = 0, at = n >> 1
        for (let i = 1; i < n; i++) { const e = len(sub(bez(b, u[i]), pts[i])); if (e > err) { err = e; at = i } }
        if (!best || err < best.err) best = { b, err, at }
        if (err < FIT) break
        for (let i = 1; i < n; i++) { // the nearest place on the curve to each point (one Newton step)
            const t = u[i], s = 1 - t, p = sub(bez(b, t), pts[i])
            const d1 = [0, 1].map((k) => 3 * (s * s * (b[1][k] - b[0][k]) + 2 * s * t * (b[2][k] - b[1][k]) + t * t * (b[3][k] - b[2][k])))
            const d2 = [0, 1].map((k) => 6 * (s * (b[2][k] - 2 * b[1][k] + b[0][k]) + t * (b[3][k] - 2 * b[2][k] + b[1][k])))
            const q = dot(d1, d1) + dot(p, d2)
            if (q) u[i] = Math.min(1, Math.max(0, t - dot(p, d1) / q))
        }
    }
    return best
}
function fit(pts, t0, t1, out) {
    if (pts.length === 2) { out.push(["L", pts[1]]); return }
    const { b, err, at } = oneCubic(pts, t0, t1)
    if (err < FIT || pts.length < 5) { out.push(["C", b[1], b[2], b[3]]); return }
    const i = Math.min(pts.length - 3, Math.max(2, at)), t = unit(sub(pts[i + 1], pts[i - 1]))
    fit(pts.slice(0, i + 1), t0, [-t[0], -t[1]], out)
    fit(pts.slice(i), t, t1, out)
}

// A ring of points as path data: nodes where it turns sharply, where a line starts or ends, and at
// the curves' extremes.
function ring(path) {
    const raw = path.map((p) => [p.X / UNIT, p.Y / UNIT]).filter((p, i, a) => len(sub(p, a[(i + a.length - 1) % a.length])) > 2e-3)
    // a curve's flat top is often a short level piece: its middle is the extreme
    const pts = raw.flatMap((p, i) => {
        const q = raw[(i + 1) % raw.length], d = sub(q, p)
        return (Math.abs(d[0]) < 2e-5 || Math.abs(d[1]) < 2e-5) && len(d) < STEP * 1.5 ? [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]] : [p]
    })
    const n = pts.length
    if (n < 3) return ""
    const at = (i) => pts[(i + n) % n], dir = (i) => unit(sub(at(i + 1), at(i))) // the edge leaving i
    const long = (i) => len(sub(at(i + 1), at(i))) > STEP * 1.5
    const node = [], sharp = []
    for (let i = 0; i < n; i++) {
        const u = dir(i - 1), v = dir(i)
        sharp[i] = angle(u, v) > CORNER
        const turns = (k) => !long(i) && !long(i - 1) && (u[k] * v[k] < -1e-9 || (Math.abs(u[k]) < 1e-4 && Math.abs(v[k]) < 1e-4))
        node[i] = sharp[i] || long(i) || long(i - 1) || turns(0) || turns(1)
    }
    let first = node.indexOf(true)
    if (first < 0) { first = 0; node[0] = true }
    // the direction at a node: along the line that meets it smoothly, along the axis at an extreme
    const tangent = (i, side) => {
        const u = dir(i - 1), v = dir(i)
        if (sharp[(i + n) % n]) return side > 0 ? v : u
        if (long(i - 1)) return u
        if (long(i)) return v
        for (const k of [0, 1]) if (u[k] * v[k] < 1e-8) return k ? [Math.sign(u[0] + v[0]), 0] : [0, Math.sign(u[1] + v[1])]
        return unit([u[0] + v[0], u[1] + v[1]])
    }
    const segs = []
    let i = first
    do {
        let j = i + 1
        while (!node[j % n]) j++
        if (j === i + 1) segs.push(["L", at(j)])
        else {
            const run = []
            for (let k = i; k <= j; k++) run.push(at(k))
            const t1 = tangent(j, -1)
            fit(run, tangent(i, 1), [-t1[0], -t1[1]], segs)
        }
        i = j
    } while (i % n !== first)
    const F = (p) => r3(p[0]) + " " + r3(p[1])
    // tiny steps left by the operations: dropped
    const shown = segs.filter((s, k) => k === segs.length - 1 || s[0] === "C" || len(sub(s[1], k ? segs[k - 1][segs[k - 1].length - 1] : at(first))) > 0.01)
    if (shown.length && shown[shown.length - 1][0] === "L") shown.pop() // Z draws it
    return "M " + F(at(first)) + " " + shown.map((s) => s[0] + " " + s.slice(1).map(F).join(" ")).join(" ") + " Z"
}
const data = (shape) => shape.filter((p) => Math.abs(C.Clipper.Area(p)) / UNIT / UNIT > 0.02).map(ring).filter(Boolean).join(" ")

module.exports = function outliner(partPath) {
    // The ink of one part; `more` widens it on every side (a gap around it), `inside` counts what
    // a closed line encloses.
    const known = new Map() // the same part is drawn in several variants
    function ink(p, more = 0, inside = false) {
        const key = JSON.stringify([p.type, p.d, p.cx, p.cy, p.r, p.x, p.y, p.w, p.h, p.rx, p.kind, p.grow, p.widthMul, p.rule, more, inside])
        if (!known.has(key)) known.set(key, draw(p, more, inside))
        return known.get(key)
    }
    function draw(p, more, inside) {
        const d = partPath(p, STROKE, -1)
        const width = (p.kind === "stroke" || p.grow ? STROKE * p.widthMul : 0) + 2 * more
        const line = width > 0 ? [band(d, width)] : []
        const closed = sample(d).filter((s) => s.closed || p.kind === "solid").map((s) => toInt(s.pts))
        if (p.kind === "solid") line.push(union([closed], p.rule === "evenodd" ? EVEN : NONZERO))
        else if (inside) line.push(union([closed], NONZERO))
        return union(line)
    }
    const all = (parts) => union(parts.map((p) => ink(p)))
    return {
        // `back` cut along `front` (what it encloses too) grown by `gap`; null when they don't meet.
        cut(back, fronts, gap, soft) {
            const front = union(fronts.map((p) => ink(p, gap, true))), shape = ink(back)
            if (area(op(shape, front, C.ClipType.ctIntersection)) < 0.01) return null
            return data(soften(minus(shape, front), soft))
        },
        // A solid or line less the gaps drawn over it; null when they don't meet.
        carve(back, gaps, soft) {
            const hole = union(gaps.map((p) => ink(p))), shape = ink(back)
            if (area(op(shape, hole, C.ClipType.ctIntersection)) < 0.01) return null
            return data(soften(minus(shape, hole), soft))
        },
        // A whole drawing as one outline: the ink, less what is cut out of it, and what lies on top.
        flatten: (parts, holes, erase, top) => data(union([minus(minus(all(parts), all(holes)), union(erase)), all(top)])),
        band,
    }
}

// How much two finished shapes (path data) differ: the area in one only, over the first's ink.
module.exports.difference = (a, b) => {
    const [p, q] = [a, b].map((d) => union([sample(d).map((s) => toInt(s.pts))], NONZERO))
    return area(op(p, q, C.ClipType.ctXor)) / (area(p) || 1)
}
// A finished shape's area, in square units.
module.exports.inkOf = (d) => area(union([sample(d).map((s) => toInt(s.pts))], NONZERO))
