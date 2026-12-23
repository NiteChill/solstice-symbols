// Solstice symbols on the web: the QML renderer (qml/Symbol.qml, SymbolDrawing.qml,
// SymbolPart.qml) ported to SVG. The shapes come from the same geometry (geometry.js, generated
// from qml/geometry.js) and the same data (symbols.js / symbols.json, FORMAT.md), so every
// outline matches the shell's; the motion follows the QML (same springs, fades, staggers).
//
//   <solstice-symbol name="wifi" value="0.6"></solstice-symbol>
//   <solstice-symbol name="bell.fill"></solstice-symbol>          (the same as name="bell" filled)
//   <solstice-symbol name="cloud.sun" rendering="multicolor">     (--solstice-yellow etc. to retint)
//
// Sized like the text around it (its font-size, or size="17" in px) and sitting on its
// cap-height centre, in its colour (currentColor) unless color="..." is given.
//
// Importing this file defines the element when a browser runs it; elsewhere (Node, server
// rendering) it loads without the DOM and defines nothing. For static SVG, import svg.js.
import { CAP_HEIGHT, SCALES, STROKE, COLORS, resolveName } from "./geometry.js"
import { Spring } from "./spring.js"
import { SYMBOLS, FORMAT, symbolNames, symbolSvg, PERIODS, clamp01, r3, scaleAbout, Drawing, drawingSvg } from "./svg.js"

export { SYMBOLS, FORMAT, symbolNames, symbolSvg }

// Outside a browser there's no HTMLElement: the class is still defined (on a stand-in), never registered.
const Element = typeof HTMLElement === "undefined" ? class {} : HTMLElement

// <solstice-symbol>: Symbol.qml.
let elementCount = 0
const BOOL = (v) => v !== null && v !== "false"
export class SolsticeSymbol extends Element {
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
            this._morph()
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

    // The symbol asked for, and its state: from the name ("bell.slash.fill") or the attributes.
    _is() { return resolveName(this.name, SYMBOLS) }
    _state() {
        const is = this._is()
        return { filled: this.filled || is.fill, slashed: this.slashed || is.slash, value: this.value }
    }
    // The state into the drawing shown (one on its way out keeps its own).
    _morph() {
        const { sym } = this._front.groups, st = this._state()
        if (!sym) return
        this._front.fill.setTarget(st.filled && sym.hasFill ? 1 : 0)
        this._front.slash.setTarget(st.slashed && sym.hasSlash ? 1 : 0)
    }
    _init() {
        const now = performance.now() / 1000
        this._front = this._a
        this._back = this._b
        this._a.setName(this._is().base, this._state(), now)
        this._a.presence.jump(1)
        this._b.presence.jump(0)
        this._shown = this._is().base
    }
    _replace(now) {
        const name = this._is().base
        if (name === this._shown) return this._morph() // bell to bell.fill: the same symbol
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
            for (const d of [this._front]) if (d.name) d.setName(d.name, this._state(), now)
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
            const frag = drawingSvg(d, { square, color, rendering, palette, paint: (c) => `var(--solstice-${c}, ${COLORS[c]})`, value, sweep, drawClock,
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
