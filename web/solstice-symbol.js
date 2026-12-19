// Solstice symbols on the web: the QML renderer (qml/Symbol.qml, SymbolDrawing.qml,
// SymbolPart.qml) ported to SVG. The shapes come from the same geometry (geometry.js, generated
// from qml/geometry.js) and the same data (symbols.js / symbols.json, FORMAT.md), so every
// outline matches the shell's; the motion follows the QML (same springs, fades, staggers).
//
//   <solstice-symbol name="wifi" value="0.6"></solstice-symbol>
//
// Sized like the text around it (its font-size, or size="17" in px) and sitting on its
// cap-height centre, in its colour (currentColor) unless color="..." is given.
import { CAP_HEIGHT, SCALES, STROKE, boxAt, slotAt, eraseWidth, groupPath, flatten } from "./geometry.js"
import { DATA } from "./symbols.js"
import { Spring } from "./spring.js"

export const SYMBOLS = DATA.symbols
export const FORMAT = DATA.format
const DIM = 0.25                     // unlit levels, dim tones
const LEVEL_FADE = 0.16              // s, each level's fade
const LEVEL_STAGGER = 0.05           // s between levels changing together
const PERIODS = { pulse: 1.2, breathe: 1.8, rotate: 1.0, variable: 1.4, draw: 1.6 }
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
// grow, tone, when): the base (under the erase), the slash (on top) and the erase.
const groupCache = new Map()
function groupsOf(name) {
    if (groupCache.has(name)) return groupCache.get(name)
    const sym = SYMBOLS[name] || null
    const base = [], top = [], erase = [], knock = [], index = {}
    if (sym) {
        for (const p of sym.parts) {
            const into = p.kind === "erase" ? erase : p.knock ? knock : p.variant === "slash" ? top : base
            const key = (into === erase ? "e" : into === knock ? "k" : into === top ? "t" : "b")
                + [p.kind, p.layer, p.level, p.variant, p.widthMul, p.rule, p.grow, p.tone || "", p.when || ""].join("|")
            if (!index[key]) {
                index[key] = { kind: p.kind, layer: p.layer, level: p.level, variant: p.variant, widthMul: p.widthMul,
                               rule: p.rule, grow: p.grow, tone: p.tone || "", when: p.when || "", knock: !!p.knock, parts: [] }
                into.push(index[key])
            }
            index[key].parts.push(p)
        }
    }
    const g = { sym, base, top, erase, knock }
    groupCache.set(name, g)
    return g
}

// One drawing of one symbol with its own morphs (fill, slash), level fades and presence (for
// replacing): SymbolDrawing.qml.
class Drawing {
    constructor() {
        this.name = ""
        this.fill = new Spring({ response: 0.3, dampingFraction: 1 })
        this.slash = new Spring({ response: 0.35, dampingFraction: 1 })
        this.presence = new Spring({ response: 0.32, dampingFraction: 0.72 })
        this.leaving = false
        this.leaveStyle = "downUp"
        this.lit = []
        this.level = []   // per base group: { from, to, t0, dur }
        this.met = []
        this.when = []
        this.plan = null
        this.planFill = -1
    }
    get groups() { return groupsOf(this.name) }
    setName(name, st, now) {
        this.name = name
        const { sym, base } = this.groups
        this.fill.jump(st.filled && sym && sym.hasFill ? 1 : 0)
        this.slash.jump(st.slashed && sym && sym.hasSlash ? 1 : 0)
        this.lit = base.map((g) => this.levelLit(g.level, st.value, -1))
        this.level = base.map((g, i) => { const a = this.lit[i] ? 1 : this.unlitAlpha(); return { from: a, to: a, t0: now, dur: 0 } })
        this.met = base.map((g) => g.when !== "full" || st.value < 0 || st.value >= 0.995)
        this.when = this.met.map((m) => ({ from: m ? 1 : 0, to: m ? 1 : 0, t0: now, dur: 0 }))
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
    levelLit(level, value, sweep) {
        const { sym } = this.groups
        if (level === 0 || !sym) return true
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
            const met = g.when !== "full" || value < 0 || value >= 0.995
            if (met !== this.met[i]) {
                this.met[i] = met
                this.when[i] = { from: animAt(this.when[i], now), to: met ? 1 : 0, t0: now, dur: LEVEL_FADE }
            }
            if (now < this.level[i].t0 + this.level[i].dur || now < this.when[i].t0 + this.when[i].dur) running = true
        })
        return running
    }
    variantAlpha(variant) {
        const { sym } = this.groups
        if (variant === "outline") return sym && sym.hasFill ? 1 - this.fill.value : 1
        if (variant === "fill") return this.fill.value
        if (variant === "unslashed") return 1 - this.slash.value
        return 1
    }
    // Draw-on: the parts one after another, each starting when the one before is
    // 65 % done; a stroke's time grows with its length; a solid pops in.
    drawPlan(stroke) {
        const fillKey = Math.round(this.fill.value)
        if (this.plan && this.planFill === fillKey) return this.plan
        const plan = []
        let t = 0
        for (const g of this.groups.base) {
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
// data-grow="0"), at an alpha; a translucent group is one element, so it fades as one piece.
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
// o: { color, rendering, palette, value, sweep, drawClock, stroke, now, id }
function drawingSvg(dr, o) {
    const { sym, base, top, erase, knock } = dr.groups
    if (!sym) return ""
    const box = boxAt(sym)
    const fill = dr.fill.value, slash = dr.slash.value
    const ink = (layer) => o.rendering === "palette" && o.palette && o.palette[layer - 1] ? o.palette[layer - 1] : o.color
    const layerAlpha = (layer) => o.rendering === "hierarchical" ? LAYER_ALPHA[layer - 1] : 1
    const plan = o.drawClock >= 0 ? dr.drawPlan(o.stroke) : null
    let body = ""
    base.forEach((g, i) => {
        let alpha = layerAlpha(g.layer) * animAt(dr.level[i], o.now) * (g.tone === "dim" ? DIM : 1)
            * animAt(dr.when[i], o.now) * dr.variantAlpha(g.variant)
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
        body += pathEl(g, d, ink(g.layer), o.stroke, trim, alpha, transform)
    })
    // Knocked-out marks: cut in one colour, drawn in their own layer when the layers have looks.
    const layered = o.rendering === "hierarchical" || o.rendering === "palette"
    const fillAt = (g) => g.variant === "fill" ? scaleAbout(0.82 + 0.18 * fill, box.x0 + box.width / 2, 50) : ""
    const knocking = !layered && knock.some((g) => dr.variantAlpha(g.variant) > 0.001)
    const erasing = knocking || erase.some((g) => g.variant !== "slash" || slash > 0.001)
    if (erasing) {
        let mask = ""
        if (knocking)
            for (const g of knock) {
                const a = dr.variantAlpha(g.variant), d = groupPath(g.parts, o.stroke, o.value)
                if (a > 0.001 && d) mask += pathEl(g, d, "#000", o.stroke, 1, a, fillAt(g))
            }
        for (const g of erase) {
            const trim = g.variant === "slash" ? slash : 1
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
            if (a > 0.001 && d) body += pathEl(g, d, ink(g.layer), o.stroke, 1, a, fillAt(g))
        }
    for (const g of top) {
        if (slash <= 0.001) continue
        const d = groupPath(g.parts, o.stroke, o.value)
        if (d) body += pathEl(g, d, ink(g.layer), o.stroke, slash, layerAlpha(g.layer) * (g.tone === "dim" ? DIM : 1), "")
    }
    return `<g transform="translate(${r3(slotAt(sym, o.square !== false).left - box.x0)} 0)">${body}</g>`
}

// A symbol at rest as a standalone SVG: for export. opts: { size (px, 1 em), scale, color,
// rendering, palette, filled, slashed, value, square }. Colour defaults to currentColor; square
// (the square slot, wide symbols excepted) defaults to on.
let exportCount = 0
export function symbolSvg(name, opts = {}) {
    const sym = SYMBOLS[name]
    if (!sym) return ""
    const st = { filled: !!opts.filled, slashed: !!opts.slashed, value: opts.value ?? -1 }
    const dr = new Drawing()
    dr.setName(name, st, 0)
    const scale = SCALES[opts.scale || "medium"] || 1
    const unit = (opts.size || 100) * scale / 100
    const square = opts.square !== false
    const W = dr.width(square)
    const inner = drawingSvg(dr, { square, color: opts.color || "currentColor", rendering: opts.rendering || "monochrome",
                                   palette: opts.palette || [], value: st.value, sweep: -1, drawClock: -1,
                                   stroke: STROKE / scale, now: 0, id: "solstice-" + name.replace(/\W/g, "-") + "-" + (++exportCount) })
    // A little room past the keylines (strokes reach -1.5 .. 101.5), as in build/svg.
    const e = 2
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-e} ${-e} ${r3(W + 2 * e)} ${100 + 2 * e}"`
        + ` width="${r3((W + 2 * e) * unit)}" height="${r3((100 + 2 * e) * unit)}">${inner}</svg>`
}

// <solstice-symbol>: Symbol.qml.
let elementCount = 0
const BOOL = (v) => v !== null && v !== "false"
export class SolsticeSymbol extends HTMLElement {
    static get observedAttributes() {
        return ["name", "size", "scale", "color", "rendering", "palette", "filled", "slashed", "value",
                "activity", "emphasized", "replace-style", "cap-height", "square"]
    }
    constructor() {
        super()
        this.attachShadow({ mode: "open" })
        this.shadowRoot.innerHTML = `<style></style><svg part="svg" overflow="visible" style="display:block;overflow:visible"></svg>`
        this._style = this.shadowRoot.querySelector("style")
        this._svg = this.shadowRoot.querySelector("svg")
        this._id = "s" + (++elementCount)
        this._a = new Drawing()
        this._b = new Drawing()
        this._front = this._a
        this._back = this._b
        this._shown = ""
        this._bounce = new Spring({ value: 1, response: 0.32, dampingFraction: 0.5 })
        this._emphasis = new Spring({ value: 1, response: 0.35, dampingFraction: 0.7 })
        this._wiggle = new Spring({ response: 0.22, dampingFraction: 0.25, restDistance: 0.1, restSpeed: 1 })
        this._running = ""
        this._finishing = false
        this._phase = 0
        this._raf = 0
        this._last = 0
    }

    // Properties mirror the attributes.
    get name() { return this.getAttribute("name") || "" }
    set name(v) { this.setAttribute("name", v) }
    get value() { const v = this.getAttribute("value"); return v === null || v === "" ? -1 : Number(v) }
    set value(v) { v === null || v < 0 ? this.removeAttribute("value") : this.setAttribute("value", v) }
    get filled() { return BOOL(this.getAttribute("filled")) }
    set filled(v) { v ? this.setAttribute("filled", "") : this.removeAttribute("filled") }
    get slashed() { return BOOL(this.getAttribute("slashed")) }
    set slashed(v) { v ? this.setAttribute("slashed", "") : this.removeAttribute("slashed") }
    get activity() { return this.getAttribute("activity") || "" }
    set activity(v) { v ? this.setAttribute("activity", v) : this.removeAttribute("activity") }
    get emphasized() { return BOOL(this.getAttribute("emphasized")) }
    set emphasized(v) { v ? this.setAttribute("emphasized", "") : this.removeAttribute("emphasized") }

    // Feedback.
    bounce() { this._bounce.fling(-3); this._kick() }
    wiggle() { this._wiggle.fling(220); this._kick() }

    connectedCallback() {
        if (!this._shown && this.name) this._init()
        this._kick()
    }
    disconnectedCallback() {
        cancelAnimationFrame(this._raf)
        this._raf = 0
    }
    attributeChangedCallback(attr, old, val) {
        if (old === val) return
        const now = performance.now() / 1000
        if (attr === "name") {
            if (!this._shown) this._init()
            else this._replace(now)
        } else if (attr === "filled" || attr === "slashed") {
            for (const d of [this._front, this._back]) {
                const { sym } = d.groups
                if (!sym) continue
                if (attr === "filled") d.fill.setTarget(this.filled && sym.hasFill ? 1 : 0)
                else d.slash.setTarget(this.slashed && sym.hasSlash ? 1 : 0)
            }
        } else if (attr === "activity") {
            const a = this.activity
            if (a) {
                if (a !== this._running) this._phase = 0
                this._running = a
                this._finishing = false
            } else if (this._running) this._finishing = true
        } else if (attr === "emphasized") {
            this._emphasis.setTarget(this.emphasized ? Number(this.getAttribute("emphasis") || 1.2) : 1)
        }
        this._kick()
    }

    _state() {
        return { filled: this.filled, slashed: this.slashed, value: this.value }
    }
    _init() {
        const now = performance.now() / 1000
        this._front = this._a
        this._back = this._b
        this._a.setName(this.name, this._state(), now)
        this._a.presence.jump(1)
        this._b.presence.jump(0)
        this._shown = this.name
    }
    _replace(now) {
        const name = this.name
        if (name === this._shown) return
        this._shown = name
        const out = this._front
        this._front = this._back
        this._back = out
        out.leaving = true
        out.leaveStyle = this.getAttribute("replace-style") || "downUp"
        out.setPresence(false)
        if (out.leaveStyle === "offUp") out.presence.jump(0)
        this._front.leaving = false
        this._front.setName(name, this._state(), now)
        this._front.presence.jump(0)
        this._front.setPresence(true)
    }

    _kick() {
        if (!this._raf && this.isConnected) {
            this._last = 0
            this._raf = requestAnimationFrame((t) => this._frame(t))
        }
    }
    _frame(t) {
        this._raf = 0
        const now = t / 1000
        const dt = this._last ? Math.min(0.05, now - this._last) : 0
        this._last = now
        let moving = false
        for (const s of [this._bounce, this._emphasis, this._wiggle])
            if (s.step(dt) || s.moving) moving = true
        for (const d of [this._a, this._b])
            for (const s of [d.fill, d.slash, d.presence])
                if (s.step(dt) || s.moving) moving = true
        if (this._running) {
            let p = this._phase + dt / (PERIODS[this._running] || 1)
            if (p >= 1) {
                if (this._finishing) { this._running = ""; this._finishing = false; p = 0 }
                else p -= Math.floor(p)
            }
            this._phase = p
            if (this._running) moving = true
        }
        if (this._render(now)) moving = true
        if (moving) this._raf = requestAnimationFrame((tt) => this._frame(tt))
        else this._last = 0
    }

    // Draws the current state; returns whether a level fade is still running.
    _render(now) {
        if (!this._rendered) {
            // Attributes arrive one by one when the element upgrades: start from the final state.
            this._rendered = true
            for (const d of [this._a, this._b]) if (d.name) d.setName(d.name, this._state(), now)
            this._emphasis.jump(this.emphasized ? Number(this.getAttribute("emphasis") || 1.2) : 1)
        }
        const scale = SCALES[this.getAttribute("scale") || "medium"] || 1
        let size = Number(this.getAttribute("size"))
        if (!size) size = parseFloat(getComputedStyle(this).fontSize) || 13
        const capHeight = Number(this.getAttribute("cap-height")) || CAP_HEIGHT
        const unit = size * scale / 100
        const value = this.value
        const color = this.getAttribute("color") || "currentColor"
        const rendering = this.getAttribute("rendering") || "monochrome"
        const palette = (this.getAttribute("palette") || "").split(",").map((s) => s.trim()).filter(Boolean)
        const running = this._running
        const phase = this._phase
        const wave = running === "pulse" || running === "breathe" ? 0.5 + 0.5 * Math.cos(2 * Math.PI * phase) : 1
        const square = this.getAttribute("square") !== "false" // square="false": its own width
        const W = this._front.width(square)
        let fading = false, inner = ""
        for (const d of [this._back, this._front]) {
            const p = d.presence.value
            if (p <= 0.002 || !d.name) continue
            const sweep = !d.leaving && running === "variable" ? phase : -1
            const drawClock = !d.leaving && running === "draw" ? phase * PERIODS.draw : -1
            if (d.updateLevels(value, sweep, now)) fading = true
            const w = d.width(square)
            const s = d.leaving && d.leaveStyle === "upUp" ? 1 + 0.4 * (1 - p) : 0.5 + 0.5 * p
            const frag = drawingSvg(d, { square, color, rendering, palette, value, sweep, drawClock,
                                         stroke: STROKE / scale, now, id: this._id + (d === this._a ? "a" : "b") })
            inner += `<g opacity="${r3(clamp01(p))}" transform="translate(${r3((W - w) / 2)} 0) ${scaleAbout(s, w / 2, 50)}">${frag}</g>`
        }
        const bodyOpacity = running === "pulse" ? 0.35 + 0.65 * wave : running === "breathe" ? 1 - 0.3 * (1 - wave) : 1
        const bodyScale = this._bounce.value * this._emphasis.value * (running === "breathe" ? 1 + 0.1 * (1 - wave) : 1)
        const bodyRot = this._wiggle.value + (running === "rotate" ? 360 * phase : 0)
        const h = 100 * unit
        this._svg.setAttribute("viewBox", `0 0 ${r3(W)} 100`)
        this._svg.setAttribute("width", r3(W * unit))
        this._svg.setAttribute("height", r3(h))
        this._svg.innerHTML = `<g opacity="${r3(bodyOpacity)}" transform="translate(${r3(W / 2)} 50) rotate(${r3(bodyRot)}) scale(${r3(bodyScale)}) translate(${r3(-W / 2)} -50)">${inner}</g>`
        // On the text's cap-height centre (Symbol.qml's baselineOffset).
        const va = -(h / 2 - capHeight * size / 2)
        const css = `:host{display:inline-block;line-height:0;vertical-align:${r3(va)}px}`
        if (this._style.textContent !== css) this._style.textContent = css
        return fading
    }
}

if (typeof customElements !== "undefined" && !customElements.get("solstice-symbol"))
    customElements.define("solstice-symbol", SolsticeSymbol)
