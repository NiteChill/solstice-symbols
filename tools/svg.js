// Reads a drawing: a plain SVG, as written by hand or saved by a drawing app (Inkscape, Figma,
// Illustrator), into the symbols' parts. How a shape is painted says what it is:
//   a stroke, no fill      a line (its width against the set's 8.5 is the part's widthMul)
//   a fill, no stroke      a solid, exactly as drawn
//   a fill and a stroke    a solid grown by its stroke (every corner rounded by it)
// White is cut out of what's under it (the x of a filled circle); any other colour is ink, whatever
// it is. A named group is a layer: the settings beside the drawing
// (<name>.json) refer to it. Transforms, style="", relative commands are resolved here.
"use strict"

const STROKE = 8.5
const SHAPES = new Set(["path", "line", "polyline", "polygon", "circle", "ellipse", "rect"])
// What apps add around a drawing, and that draws nothing.
const SKIP = new Set(["defs", "title", "desc", "metadata", "namedview"])
// Names apps give by themselves: not layers.
const AUTO = /^((vector|union|subtract|intersect|exclude)([\s_-]*\d+)*|(svg|g|group|layer|calque|frame|path|line|polyline|polygon|circle|ellipse|rect|rectangle|star)[\s_-]*\d+([\s_-]\d+)*)$/i
const PAINT = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-rule"]

const r3 = (v) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? 0 : r }
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")

// The markup as a tree of { tag, attrs, kids }.
function tree(text) {
    const s = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "").replace(/<!DOCTYPE[^>]*>/gi, "")
    const root = { tag: "", attrs: {}, kids: [] }, stack = [root]
    const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g
    let m, seen = 0
    while ((m = re.exec(s))) {
        if (s.slice(seen, m.index).includes("<")) throw new Error("unreadable markup")
        seen = re.lastIndex
        const [, close, name, attrText, self] = m
        const tag = name.replace(/^.*:/, "")
        if (close) {
            if (stack.length < 2 || stack.pop().tag !== tag) throw new Error("</" + tag + "> closes nothing")
            continue
        }
        const attrs = {}
        attrText.replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, a, b) => { attrs[k] = unescape(a ?? b) })
        const node = { tag, attrs, kids: [] }
        stack[stack.length - 1].kids.push(node)
        if (!self) stack.push(node)
    }
    if (stack.length > 1) throw new Error("<" + stack[stack.length - 1].tag + "> isn't closed")
    return root
}

// Affine transforms, as [a b c d e f].
const ID = [1, 0, 0, 1, 0, 0]
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
                       m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
function transform(text) {
    let m = ID
    for (const [, fn, args] of (text || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
        const a = args.trim().split(/[\s,]+/).map(Number), rad = (v) => v * Math.PI / 180
        if (fn === "matrix") m = mul(m, a)
        else if (fn === "translate") m = mul(m, [1, 0, 0, 1, a[0], a[1] || 0])
        else if (fn === "scale") m = mul(m, [a[0], 0, 0, a[1] ?? a[0], 0, 0])
        else if (fn === "rotate") {
            const c = Math.cos(rad(a[0])), s = Math.sin(rad(a[0])), x = a[1] || 0, y = a[2] || 0
            m = mul(mul(mul(m, [1, 0, 0, 1, x, y]), [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -x, -y])
        } else if (fn === "skewX") m = mul(m, [1, 0, Math.tan(rad(a[0])), 1, 0, 0])
        else if (fn === "skewY") m = mul(m, [1, Math.tan(rad(a[0])), 0, 1, 0, 0])
        else throw new Error("unknown transform " + fn)
    }
    return m
}
// Moved and scaled evenly, neither turned nor mirrored: a circle stays a circle, a rect a rect.
const plain = (m) => Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && Math.abs(m[0] - m[3]) < 1e-9 && m[0] > 0
const same = (m) => m.every((v, i) => v === ID[i])

// Path data as absolute commands: [["M", x, y], ["C", ...], ...], only M L H V C Q A Z.
function commands(d) {
    const tok = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []
    const out = []
    let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0, last = null
    const N = () => {
        if (i >= tok.length || /^[a-z]$/i.test(tok[i])) throw new Error("path data ends early: " + d.slice(0, 40))
        return Number(tok[i++])
    }
    // an arc's flags may be written stuck to what follows ("01.5")
    const flag = () => {
        const t = tok[i]
        if (t.length > 1 && /^[01]/.test(t)) { tok[i] = t.slice(1); return Number(t[0]) }
        return N()
    }
    while (i < tok.length) {
        if (/^[a-z]$/i.test(tok[i])) cmd = tok[i++]
        else if (!cmd || /z/i.test(cmd)) throw new Error("unreadable path data")
        const C = cmd.toUpperCase(), rel = cmd !== C, ox = rel ? x : 0, oy = rel ? y : 0
        if (C === "Z") { out.push(["Z"]); x = sx; y = sy; last = null; continue }
        if (C === "M" || C === "L") {
            x = N() + ox; y = N() + oy; out.push([C, x, y]); last = null
            if (C === "M") { sx = x; sy = y; cmd = rel ? "l" : "L" }
        } else if (C === "H") { x = N() + ox; out.push(["H", x]); last = null }
        else if (C === "V") { y = N() + oy; out.push(["V", y]); last = null }
        else if (C === "C" || C === "S") {
            const a = C === "C" ? [N() + ox, N() + oy] : last && last[0] === "C" ? [2 * x - last[1], 2 * y - last[2]] : [x, y]
            const b = [N() + ox, N() + oy]
            x = N() + ox; y = N() + oy
            out.push(["C", ...a, ...b, x, y]); last = ["C", ...b]
        } else if (C === "Q" || C === "T") {
            const a = C === "Q" ? [N() + ox, N() + oy] : last && last[0] === "Q" ? [2 * x - last[1], 2 * y - last[2]] : [x, y]
            x = N() + ox; y = N() + oy
            out.push(["Q", ...a, x, y]); last = ["Q", ...a]
        } else if (C === "A") {
            const rx = Math.abs(N()), ry = Math.abs(N()), rot = N(), large = flag(), sweep = flag()
            x = N() + ox; y = N() + oy; last = null
            out.push(rx && ry ? ["A", rx, ry, rot, large, sweep, x, y] : ["L", x, y])
        } else throw new Error("unknown path command " + cmd)
    }
    return out
}
const text = (cmds) => cmds.map((c) => [c[0], ...c.slice(1).map(r3)].join(" ")).join(" ")

// An arc as cubics (for a transform that would squash it, or an ellipse turned on its axis).
function arcCubics(x1, y1, [, rx, ry, rot, large, sweep, x2, y2]) {
    const phi = rot * Math.PI / 180, cs = Math.cos(phi), sn = Math.sin(phi)
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, px = cs * dx + sn * dy, py = -sn * dx + cs * dy
    if (!dx && !dy) return []
    const lam = px * px / (rx * rx) + py * py / (ry * ry)
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam) }
    const q = rx * rx * py * py + ry * ry * px * px
    const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - q) / q))
    const cxp = co * rx * py / ry, cyp = -co * ry * px / rx
    const cx = cs * cxp - sn * cyp + (x1 + x2) / 2, cy = sn * cxp + cs * cyp + (y1 + y2) / 2
    const a1 = Math.atan2((py - cyp) / ry, (px - cxp) / rx)
    let da = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - a1
    if (sweep && da < 0) da += 2 * Math.PI
    if (!sweep && da > 0) da -= 2 * Math.PI
    const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9)), k = 4 / 3 * Math.tan(da / n / 4), out = []
    const P = (u, v) => [cx + cs * rx * u - sn * ry * v, cy + sn * rx * u + cs * ry * v]
    for (let i = 0; i < n; i++) {
        const a = a1 + da * i / n, b = a + da / n
        const c1 = P(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a))
        const c2 = P(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b))
        out.push(["C", ...c1, ...c2, ...(i === n - 1 ? [x2, y2] : P(Math.cos(b), Math.sin(b)))])
    }
    return out
}
function transformPath(cmds, m) {
    const out = []
    const even = plain(m)
    let x = 0, y = 0, sx = 0, sy = 0
    for (const c of cmds) {
        if (c[0] === "Z") { out.push(c); x = sx; y = sy; continue }
        if (c[0] === "A") {
            const round = Math.abs(c[1] - c[2]) < 1e-9
            if (even && (round || !c[3])) out.push(["A", c[1] * m[0], c[2] * m[0], c[3], c[4], c[5], ...at(m, c[6], c[7])])
            else for (const b of arcCubics(x, y, c)) out.push(["C", ...at(m, b[1], b[2]), ...at(m, b[3], b[4]), ...at(m, b[5], b[6])])
            x = c[6]; y = c[7]
            continue
        }
        if (c[0] === "H") x = c[1]
        else if (c[0] === "V") y = c[1]
        else { x = c[c.length - 2]; y = c[c.length - 1] }
        if (c[0] === "M") { sx = x; sy = y }
        if (c[0] === "H" || c[0] === "V") { out.push(even ? [c[0], c[0] === "H" ? at(m, x, y)[0] : at(m, x, y)[1]] : ["L", ...at(m, x, y)]); continue }
        const n = [c[0]]
        for (let i = 1; i < c.length; i += 2) n.push(...at(m, c[i], c[i + 1]))
        out.push(n)
    }
    return out
}

const none = (v) => v === "none" || v === "transparent"
const white = (v) => /^(#fff(fff)?|white|rgb\(255,\s*255,\s*255\))$/i.test(v || "")

function read(source) {
    const svg = tree(source).kids.find((k) => k.tag === "svg")
    if (!svg) throw new Error("no <svg>")
    const vb = (svg.attrs.viewBox || "").trim().split(/[\s,]+/).map(Number)
    let x0 = vb[0], width = vb[2]
    // the drawing template: only what's in its "drawing" layer, on its 100 x 100 square
    const find = (n) => n.attrs.id === "drawing" ? n : n.kids.reduce((f, k) => f || find(k), null)
    const template = find(svg)
    if (template) { x0 = 0; width = 100 }
    else if (vb.length !== 4 || vb.some(isNaN) || vb[1] !== 0 || vb[3] !== 100)
        throw new Error('viewBox must be "0 0 100 100" (or "<x> 0 <width> 100")')

    const parts = [], warnings = []
    const paintOf = (node, up) => {
        const p = Object.assign({}, up), style = {}
        for (const s of (node.attrs.style || "").split(";")) {
            const k = s.indexOf(":")
            if (k > 0) style[s.slice(0, k).trim()] = s.slice(k + 1).trim()
        }
        for (const k of PAINT) {
            const v = style[k] ?? node.attrs[k]
            if (v !== undefined && v !== "inherit") p[k] = v
        }
        p.hidden = up.hidden || (style.display ?? node.attrs.display) === "none"
        return p
    }
    const nameOf = (node) => {
        for (const v of [node.attrs["inkscape:label"], node.attrs.id])
            if (v && !AUTO.test(v) && v !== "drawing") return v.trim()
        return ""
    }
    const walk = (node, paint, m, layer) => {
        if (SKIP.has(node.tag)) return
        const p = paintOf(node, paint)
        if (p.hidden) return
        const mm = node.attrs.transform ? mul(m, transform(node.attrs.transform)) : m
        const name = nameOf(node) || layer
        if (node.tag === "g" || node.tag === "svg") {
            for (const k of node.kids) walk(k, p, mm, name)
            return
        }
        if (!SHAPES.has(node.tag)) throw new Error("<" + node.tag + "> can't be used: only shapes and groups (turn text and effects into paths)")
        const filled = !none(p.fill) && node.tag !== "line", scale = Math.sqrt(Math.abs(mm[0] * mm[3] - mm[1] * mm[2]))
        const sw = none(p.stroke) ? 0 : parseFloat(p["stroke-width"]) * scale
        if (!filled && !sw) return
        const part = shape(node, mm)
        if (!part) return
        // a frame's own background, as Figma exports it: not part of the icon
        if (part.type === "rect" && !sw && white(p.fill) && part.w >= width && part.h >= 100) return
        part.layer = name
        part.kind = filled ? "solid" : "stroke"
        part.widthMul = sw ? Math.round(sw / STROKE * 1e4) / 1e4 : 1
        part.grow = filled && !sw ? 0 : 1
        if (white(filled ? p.fill : p.stroke)) part.knock = true
        part.rule = p["fill-rule"] === "evenodd" ? "evenodd" : "nonzero"
        if (sw && (p["stroke-linejoin"] !== "round" || (!filled && p["stroke-linecap"] !== "round")))
            warnings.push("a stroke without round caps and joins (the renderers draw them round)")
        parts.push(part)
    }
    const start = paintOf({ attrs: {} }, { fill: "#000", stroke: "none", "stroke-width": "1", "stroke-linecap": "butt",
                                            "stroke-linejoin": "miter", "fill-rule": "nonzero" })
    if (template) {
        for (const k of template.kids) walk(k, paintOf(template, start), template.attrs.transform ? transform(template.attrs.transform) : ID, "")
    } else walk(svg, start, ID, "")
    return { x0, width, parts, warnings: [...new Set(warnings)] }
}

function shape(node, m) {
    const a = node.attrs, num = (k) => parseFloat(a[k]) || 0
    const path = (cmds) => {
        const c = same(m) ? cmds : transformPath(cmds, m)
        return c.length ? { type: "path", d: text(c) } : null
    }
    if (node.tag === "path") return path(commands(a.d || ""))
    if (node.tag === "line") {
        const p = path([["M", num("x1"), num("y1")], ["L", num("x2"), num("y2")]])
        return Object.assign(p, { line: [...at(m, num("x1"), num("y1")), ...at(m, num("x2"), num("y2"))].map(r3) })
    }
    if (node.tag === "polyline" || node.tag === "polygon") {
        const v = (a.points || "").trim().split(/[\s,]+/).map(Number), c = []
        for (let i = 0; i + 1 < v.length; i += 2) c.push([i ? "L" : "M", v[i], v[i + 1]])
        if (node.tag === "polygon") c.push(["Z"])
        return path(c)
    }
    if (node.tag === "rect") {
        const x = num("x"), y = num("y"), w = num("width"), h = num("height")
        const r = Math.min(parseFloat(a.rx ?? a.ry) || 0, w / 2, h / 2)
        if (w <= 0 || h <= 0) return null
        if (plain(m)) {
            const [px, py] = at(m, x, y)
            return { type: "rect", x: r3(px), y: r3(py), w: r3(w * m[0]), h: r3(h * m[0]), rx: r3(r * m[0]) }
        }
        const A = (ex, ey) => r ? [["A", r, r, 0, 0, 1, ex, ey]] : []
        return path([["M", x + r, y], ["L", x + w - r, y], ...A(x + w, y + r), ["L", x + w, y + h - r], ...A(x + w - r, y + h),
                     ["L", x + r, y + h], ...A(x, y + h - r), ["L", x, y + r], ...A(x + r, y), ["Z"]])
    }
    const cx = num("cx"), cy = num("cy"), rx = num(node.tag === "circle" ? "r" : "rx"), ry = num(node.tag === "circle" ? "r" : "ry")
    if (rx <= 0 || ry <= 0) return null
    const k = Math.hypot(m[0], m[1])
    if (rx === ry && Math.abs(k - Math.hypot(m[2], m[3])) < 1e-9 && Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-9) {
        const [x, y] = at(m, cx, cy)
        return { type: "circle", cx: r3(x), cy: r3(y), r: r3(rx * k) }
    }
    return path([["M", cx - rx, cy], ["A", rx, ry, 0, 1, 0, cx + rx, cy], ["A", rx, ry, 0, 1, 0, cx - rx, cy], ["Z"]])
}

module.exports = { read, commands, transformPath, text, STROKE, r3 }
