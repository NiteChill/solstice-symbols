// Solstice symbols as static SVG, with no DOM: the drawing half of the web renderer (the QML's
// SymbolDrawing.qml + SymbolPart.qml), shared by <solstice-symbol> (solstice-symbol.js) and usable
// anywhere JavaScript runs: a browser, Node, a build script, server rendering.
//
//   import { symbolSvg } from "solstice-symbols"
//   symbolSvg("xmark", { size: 24 })   // an <svg> string in currentColor
//
// The shapes come from the shell's geometry (geometry.js, generated from qml/geometry.js) and the
// data (symbols.js / symbols.json, FORMAT.md), so every outline matches the shell's.
import { SCALES, STROKE, COLORS, resolveName, boxAt, slotAt, trailAlpha, eraseWidth, groupPath, flatten } from "./geometry.js"
import { DATA } from "./symbols.js"
import { Spring } from "./spring.js"

export const SYMBOLS = DATA.symbols
export const FORMAT = DATA.format
const DIM = 0.25                     // unlit levels, dim tones
const LEVEL_FADE = 0.16              // s, each level's fade
const LEVEL_STAGGER = 0.05           // s between levels changing together
const PERIODS = { pulse: 1.2, breathe: 1.8, rotate: 1.0, variable: 1.4, draw: 1.6, trail: 1.0 }
const LAYER_ALPHA = [1, 0.5, 0.25]   // hierarchical rendering

export function symbolNames() {
    return Object.keys(SYMBOLS).sort()
}

const clamp01 = (v) => Math.max(0, Math.min(1, v))
const outCubic = (t) => 1 - Math.pow(1 - t, 3)
const minJerk = (t) => t * t * t * (10 - 15 * t + 6 * t * t)
function popScale(t) { // 0.55 -> 1 with a small overshoot
    const c = 1.9, u = t - 1
    return 0.55 + 0.45 * (1 + (c + 1) * u * u * u + c * u * u)
}
const r3 = (v) => Math.round(v * 1000) / 1000
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
const scaleAbout = (s, x, y) => `translate(${r3(x)} ${r3(y)}) scale(${r3(s)}) translate(${r3(-x)} ${r3(-y)})`

// A symbol's parts grouped as the QML groups them (kind, layer, level, variant, width, rule,
// grow, tone, colour): the base, the erase parts that cut it (along a slash), and
// what comes after them (the slash itself), drawn on top of the cut.
const groupCache = new Map()
function groupsOf(name) {
    if (groupCache.has(name)) return groupCache.get(name)
    const sym = SYMBOLS[name] || null
    const base = [], top = [], erase = [], knock = [], index = {}
    if (sym) {
        for (const p of sym.parts) {
            const into = p.kind === "erase" ? erase : p.knock ? knock : erase.length ? top : base
            const key = (into === erase ? "e" : into === knock ? "k" : into === top ? "t" : "b")
                + [p.kind, p.layer, p.level, p.variant, p.widthMul, p.rule, p.grow, p.tone || "", p.color || ""].join("|")
            if (!index[key]) {
                index[key] = { kind: p.kind, layer: p.layer, level: p.level, variant: p.variant, widthMul: p.widthMul,
                               rule: p.rule, grow: p.grow, tone: p.tone || "", color: p.color || "", knock: !!p.knock, parts: [] }
                into.push(index[key])
            }
            index[key].parts.push(p)
        }
    }
    const g = { sym, base, top, erase, knock }
    groupCache.set(name, g)
    return g
}

// One drawing of one symbol with its own morph (fill), level fades and presence (for
// replacing): SymbolDrawing.qml.
class Drawing {
    constructor() {
        this.name = ""
        this.fill = new Spring({ response: 0.3, dampingFraction: 1 })
        this.presence = new Spring({ response: 0.32, dampingFraction: 0.72 })
        this.leaving = false
        this.leaveStyle = "downUp"
        this.lit = []
        this.level = []   // per base group: { from, to, t0, dur }
        this.plan = null
        this.planFill = -1
    }
    get groups() { return groupsOf(this.name) }
    setName(name, st, now) {
        this.name = name
        const { sym, base } = this.groups
        this.fill.jump(st.filled && sym && sym.hasFill ? 1 : 0)
        this.lit = base.map((g) => this.levelLit(g.level, st.value, -1))
        this.level = base.map((g, i) => { const a = this.lit[i] ? 1 : this.unlitAlpha(); return { from: a, to: a, t0: now, dur: 0 } })
        this.plan = null
    }
    setPresence(on) {
        this.presence.response = this.leaving ? 0.25 : 0.32
        this.presence.dampingFraction = this.leaving ? 1 : 0.72
        this.presence.setTarget(on ? 1 : 0)
    }
    unlitAlpha() {
        const { sym } = this.groups
        return sym && sym.unlit === "hide" ? 0 : DIM
    }
    // A loader: its steps follow no value. In hierarchical rendering, or while it turns, each is
    // fainter than the one before; else all are full.
    get trailing() {
        const { sym } = this.groups
        return !!sym && sym.unlit === "trail"
    }
    levelLit(level, value, sweep) {
        const { sym } = this.groups
        if (level === 0 || !sym || this.trailing) return true
        if (sweep >= 0) return level <= Math.floor(sweep * (sym.levels + 1))
        if (value < 0) return true
        return value > (level - 1) / sym.levels
    }
    // Start the fades a value (or a sweep) calls for; returns whether any is still running.
    updateLevels(value, sweep, now) {
        const { sym, base } = this.groups
        const n = sym ? sym.levels : 0
        let running = false
        base.forEach((g, i) => {
            const lit = this.levelLit(g.level, value, sweep)
            if (lit !== this.lit[i]) {
                this.lit[i] = lit
                const delay = LEVEL_STAGGER * Math.max(0, lit ? g.level - 1 : n - g.level)
                this.level[i] = { from: animAt(this.level[i], now), to: lit ? 1 : this.unlitAlpha(), t0: now + delay, dur: LEVEL_FADE }
            }
            if (now < this.level[i].t0 + this.level[i].dur) running = true
        })
        return running
    }
    variantAlpha(variant) {
        const { sym } = this.groups
        if (variant === "outline") return sym && sym.hasFill ? 1 - this.fill.value : 1
        if (variant === "fill") return this.fill.value
        return 1
    }
    // Draw-on: the parts one after another, each starting when the one before is
    // 65 % done; a stroke's time grows with its length; a solid pops in.
    drawPlan(stroke) {
        const fillKey = Math.round(this.fill.value)
        if (this.plan && this.planFill === fillKey) return this.plan
        const plan = []
        let t = 0
        for (const g of this.groups.base.concat(this.groups.top)) {
            if (this.variantAlpha(g.variant) < 0.5) { plan.push(null); continue }
            let len = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
            const pts = flatten(groupPath(g.parts, stroke, 1))
            for (let k = 0; k < pts.length; k++) {
                if (k > 0) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])
                x0 = Math.min(x0, pts[k][0]); x1 = Math.max(x1, pts[k][0])
                y0 = Math.min(y0, pts[k][1]); y1 = Math.max(y1, pts[k][1])
            }
            const dur = g.kind === "solid" ? 0.26 : Math.max(0.14, Math.min(0.42, 0.1 + 0.0019 * len))
            plan.push({ start: t, dur, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 })
            t += 0.65 * dur
        }
        this.plan = plan
        this.planFill = fillKey
        return plan
    }
    width(square = true) {
        const { sym } = this.groups
        return sym ? slotAt(sym, square).full : 0
    }
}

function animAt(a, now) {
    if (!a.dur || now >= a.t0 + a.dur) return a.to
    if (now <= a.t0) return a.from
    return a.from + (a.to - a.from) * outCubic((now - a.t0) / a.dur)
}

// One group as an SVG path: a stroke, or a solid (grown by a stroke around it unless
// grow 0), at an alpha; a translucent group is one element, so it fades as one piece.
function pathEl(g, d, color, stroke, trim, alpha, transform) {
    const w = r3(g.kind === "erase" ? eraseWidth(stroke * g.widthMul) : stroke * g.widthMul)
    let el
    if (g.kind === "solid")
        el = `<path d="${d}" fill="${esc(color)}" fill-rule="${g.rule === "evenodd" ? "evenodd" : "nonzero"}"`
            + (g.grow ? ` stroke="${esc(color)}" stroke-width="${r3(w * g.grow)}" stroke-linejoin="round" stroke-linecap="round"` : "") + "/>"
    else
        el = `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`
            + (trim < 0.999 ? ` pathLength="1" stroke-dasharray="${r3(trim)} 2"` : "") + "/>"
    if (alpha >= 0.999 && !transform) return el
    return `<g${alpha < 0.999 ? ` opacity="${r3(alpha)}"` : ""}${transform ? ` transform="${transform}"` : ""}>${el}</g>`
}

// One drawing as an SVG fragment in its own units (x from 0 to its width, y 0-100).
// o: { color, rendering, palette, paint (a colour name's paint), value, sweep, drawClock, stroke, now, id }
function drawingSvg(dr, o) {
    const { sym, base, top, erase, knock } = dr.groups
    if (!sym) return ""
    const box = boxAt(sym)
    const fill = dr.fill.value
    const ink = (g) => o.rendering === "palette" && o.palette && o.palette[g.layer - 1] ? o.palette[g.layer - 1]
        : o.rendering === "multicolor" && g.color ? o.paint(g.color) : o.color
    const layerAlpha = (layer) => o.rendering === "hierarchical" ? LAYER_ALPHA[layer - 1] : 1
    const plan = o.drawClock >= 0 ? dr.drawPlan(o.stroke) : null
    // Hierarchical: a layer's parts are drawn solid together, then lightened once (plates below), so
    // two light parts that overlap don't add up.
    const plates = ["", "", ""], hierarchical = o.rendering === "hierarchical"
    const trailing = dr.trailing && (hierarchical || o.sweep >= 0)
    base.forEach((g, i) => {
        let alpha = (trailing && g.level ? trailAlpha(g.level, sym.levels, Math.max(0, o.sweep)) : animAt(dr.level[i], o.now)) * (g.tone === "dim" ? DIM : 1)
            * dr.variantAlpha(g.variant)
        let trim = 1, transform = ""
        if (plan) {
            const p = plan[i]
            const t = p ? clamp01((o.drawClock - p.start) / p.dur) : 1
            if (g.kind === "stroke") trim = minJerk(t)
            if (g.kind === "solid") {
                alpha *= Math.min(1, t * 2.5)
                if (t < 1 && p) transform = scaleAbout(popScale(t), p.cx, p.cy)
            }
        }
        if (alpha <= 0.001 || trim <= 0.001) return
        const d = groupPath(g.parts, o.stroke, o.value)
        if (!d) return
        // The fill grows into its outline.
        if (g.variant === "fill") transform = (transform ? transform + " " : "") + scaleAbout(0.82 + 0.18 * fill, box.x0 + box.width / 2, 50)
        plates[hierarchical ? g.layer - 1 : 0] += pathEl(g, d, ink(g), o.stroke, trim, alpha, transform)
    })
    // Nested, each layer over the lighter ones: where two layers overlap, the stronger one shows.
    let body = ""
    for (let i = 2; i >= 0; i--) {
        body += plates[i]
        if (i && body) body = `<g opacity="${r3(LAYER_ALPHA[i] / LAYER_ALPHA[i - 1])}">${body}</g>`
    }
    // Knocked-out marks: cut in one colour, drawn in their own layer when the layers have looks.
    const layered = o.rendering === "hierarchical" || o.rendering === "palette"
    const fillAt = (g) => g.variant === "fill" ? scaleAbout(0.82 + 0.18 * fill, box.x0 + box.width / 2, 50) : ""
    const knocking = !layered && knock.some((g) => dr.variantAlpha(g.variant) > 0.001)
    const erasing = knocking || erase.length > 0
    // The slash draws on last, its cut with it.
    const pen = (i) => { const p = plan && plan[base.length + i]; return p ? minJerk(clamp01((o.drawClock - p.start) / p.dur)) : 1 }
    if (erasing) {
        let mask = ""
        if (knocking)
            for (const g of knock) {
                const a = dr.variantAlpha(g.variant), d = groupPath(g.parts, o.stroke, o.value)
                if (a > 0.001 && d) mask += pathEl(g, d, "#000", o.stroke, 1, a, fillAt(g))
            }
        for (const [i, g] of erase.entries()) {
            const trim = pen(i)
            if (trim <= 0.001) continue
            mask += pathEl(g, groupPath(g.parts, o.stroke, o.value), "#000", o.stroke, trim, 1, "")
        }
        const x = box.x0 - 30, w = box.width + 60
        body = `<mask id="${o.id}" maskUnits="userSpaceOnUse" x="${r3(x)}" y="-30" width="${r3(w)}" height="160">`
            + `<rect x="${r3(x)}" y="-30" width="${r3(w)}" height="160" fill="#fff"/>${mask}</mask><g mask="url(#${o.id})">${body}</g>`
    }
    if (layered)
        for (const g of knock) {
            const a = layerAlpha(g.layer) * dr.variantAlpha(g.variant), d = groupPath(g.parts, o.stroke, o.value)
            if (a > 0.001 && d) body += pathEl(g, d, ink(g), o.stroke, 1, a, fillAt(g))
        }
    for (const [i, g] of top.entries()) {
        const trim = pen(i)
        if (trim <= 0.001) continue
        const d = groupPath(g.parts, o.stroke, o.value)
        if (d) body += pathEl(g, d, ink(g), o.stroke, trim, layerAlpha(g.layer) * (g.tone === "dim" ? DIM : 1), "")
    }
    return `<g transform="translate(${r3(slotAt(sym, o.square !== false).left - box.x0)} 0)">${body}</g>`
}

// A symbol at rest as a standalone SVG: for export. "bell.fill" is bell, filled.
// opts: { size (px, 1 em), scale, color, rendering, palette, colors (multicolor's own
// shades, by name), filled, value, square }. Colour defaults to currentColor; square
// (the square slot, wide symbols excepted) defaults to on.
let exportCount = 0
export function symbolSvg(name, opts = {}) {
    const is = resolveName(name, SYMBOLS)
    if (!is.base) return ""
    const st = { filled: !!opts.filled || is.fill, value: opts.value ?? -1 }
    const dr = new Drawing()
    dr.setName(is.base, st, 0)
    const scale = SCALES[opts.scale || "medium"] || 1
    const unit = (opts.size || 100) * scale / 100
    const square = opts.square !== false
    const W = dr.width(square)
    const inner = drawingSvg(dr, { square, color: opts.color || "currentColor", rendering: opts.rendering || "monochrome",
                                   palette: opts.palette || [], paint: (c) => (opts.colors && opts.colors[c]) || COLORS[c],
                                   value: st.value, sweep: -1, drawClock: -1,
                                   stroke: STROKE / scale, now: 0, id: "solstice-" + name.replace(/\W/g, "-") + "-" + (++exportCount) })
    // A little room past the keylines (strokes reach -1.5 .. 101.5).
    const e = 2
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-e} ${-e} ${r3(W + 2 * e)} ${100 + 2 * e}"`
        + ` width="${r3((W + 2 * e) * unit)}" height="${r3((100 + 2 * e) * unit)}">${inner}</svg>`
}


// For the element (solstice-symbol.js): not part of the public API.
export { PERIODS, clamp01, r3, scaleAbout, Drawing, drawingSvg }
