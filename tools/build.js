#!/usr/bin/env node
// Builds everything from source/: checks every source against the rules a machine can check
// (size, centring, width) and stops on any error, then writes the renderers' data (qml/symbols.js,
// web/symbols.{json,js}, web/geometry.js) and, locally, plain SVGs (build/svg/, not committed).
// Usage: node tools/build.js
"use strict"
const fs = require("fs")
const path = require("path")
const vm = require("vm")

const root = path.join(__dirname, "..")
const geoSrc = fs.readFileSync(path.join(root, "qml/geometry.js"), "utf8").replace(/^\.pragma.*\n/, "")
const G = {}
vm.runInNewContext(geoSrc + "\nthis.G = { strokeFor, eraseWidth, partPath, groupPath, flatten, rectPath, circlePath, widthAt, boxAt, CAP_HEIGHT, SCALES }", G)
const geo = G.G

const ELEMENTS = new Set(["svg", "g", "path", "line", "polyline", "polygon", "circle", "rect"])
const INHERITED = ["data-knock", "data-layer", "data-variant", "data-level", "data-kind", "data-width", "data-inset", "data-gap", "data-rule", "data-grow", "data-tone", "data-when"]
const ALLOWED = {
    svg: ["viewBox", "data-left", "data-right", "data-unlit", "data-wide"],
    g: INHERITED,
    path: ["d", "data-meter", "data-pivot", "data-sweep"].concat(INHERITED),
    line: ["x1", "y1", "x2", "y2", "data-meter", "data-span"].concat(INHERITED),
    polyline: ["points", "data-round"].concat(INHERITED),
    polygon: ["points", "data-round", "data-meter", "data-pivot", "data-sweep"].concat(INHERITED),
    circle: ["cx", "cy", "r"].concat(INHERITED),
    rect: ["x", "y", "width", "height", "rx", "data-meter"].concat(INHERITED),
}
const LAYERS = { primary: 1, secondary: 2, tertiary: 3 }
const VARIANTS = new Set(["outline", "fill", "slash", "unslashed"])
const KINDS = new Set(["stroke", "solid", "erase"])

function parse(name, text, opts) {
    const errors = []
    const fail = (m) => errors.push(name + ": " + m)
    const stack = [{}]
    let sym = null
    const parts = []
    const re = /<(\/?)([a-z]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g
    let m
    const stripped = text.replace(/<!--[\s\S]*?-->/g, "")
    if (/<(?![\/a-z!])/.test(stripped))
        fail("unreadable markup")
    while ((m = re.exec(stripped))) {
        const [, close, tag, attrText, selfClose] = m
        if (!ELEMENTS.has(tag)) { fail("<" + tag + "> isn't allowed"); continue }
        if (close) { stack.pop(); continue }
        const a = {}
        attrText.replace(/([\w:-]+)="([^"]*)"/g, (_, k, v) => { a[k] = v })
        for (const k of Object.keys(a))
            if (!ALLOWED[tag].includes(k))
                fail("<" + tag + "> can't have " + k)
        if (tag === "svg") {
            const vb = (a.viewBox || "").trim().split(/[\s,]+/).map(Number)
            if (vb.length !== 4 || vb[1] !== 0 || vb[3] !== 100)
                fail("viewBox must be \"<x> 0 <width> 100\"")
            sym = { x0: vb[0], width: vb[2], left: num(a["data-left"], 6), right: num(a["data-right"], 6),
                    unlit: a["data-unlit"] || "dim" }
            // a wide object (the battery) keeps its own width; every other symbol fits the
            // square slot (100 x 100) the renderers put it in by default
            if (a["data-wide"] !== undefined) sym.wide = true
            if (!sym.wide && sym.width > 100) fail("wider than the square (" + sym.width + "): narrow it, or mark a wide object data-wide")
            if (sym.unlit !== "dim" && sym.unlit !== "hide") fail("data-unlit is dim or hide")
            stack.push({})
            continue
        }
        const inh = Object.assign({}, stack[stack.length - 1])
        for (const k of INHERITED)
            if (a[k] !== undefined) inh[k] = a[k]
        if (tag === "g") { if (!selfClose) stack.push(inh); continue }
        const p = {
            kind: inh["data-kind"] || "stroke",
            layer: LAYERS[inh["data-layer"] || "primary"],
            level: num(inh["data-level"], 0),
            variant: inh["data-variant"] || "",
            widthMul: num(inh["data-width"], 1),
            inset: num(inh["data-inset"], 0),
            gap: num(inh["data-gap"], 0),
            rule: inh["data-rule"] || "nonzero",
            grow: inh["data-grow"] === "0" ? 0 : 1,
            tone: inh["data-tone"] || "",
            when: inh["data-when"] || "",
        }
        // a mark knocked out of the container it sits in (a filled circle's check): cut from its
        // variant in one colour, drawn in its own layer when the layers have their own looks
        if (inh["data-knock"] !== undefined) {
            if (inh["data-knock"] !== "") fail("data-knock takes no value")
            if (p.kind === "erase") fail("data-knock is for strokes and solids")
            p.knock = true
        }
        if (p.when && p.when !== "full") fail("unknown data-when " + p.when)
        if (p.tone && p.tone !== "dim") fail("unknown data-tone " + p.tone)
        if (!KINDS.has(p.kind)) fail("unknown data-kind " + p.kind)
        if (!p.layer) fail("unknown data-layer " + inh["data-layer"])
        if (p.variant && !VARIANTS.has(p.variant)) fail("unknown data-variant " + p.variant)
        if (a["data-meter"] !== undefined) {
            const m = a["data-meter"]
            if (m === "turn") {
                // a needle: the polygon turns about data-pivot="x y", by data-sweep="a0 a1" (degrees,
                // at value 0 and at 1); with no value it stays as drawn
                if (tag !== "polygon" && tag !== "path") fail("data-meter=\"turn\" is only for <polygon> and <path>")
                const pv = (a["data-pivot"] || "").trim().split(/\s+/).map(Number)
                const sw = (a["data-sweep"] || "").trim().split(/\s+/).map(Number)
                if (pv.length !== 2 || pv.some(isNaN)) fail("data-meter=\"turn\" needs data-pivot=\"x y\"")
                if (sw.length !== 2 || sw.some(isNaN)) fail("data-meter=\"turn\" needs data-sweep=\"a0 a1\"")
                p.pivot = pv; p.sweep = sw
            } else if (m === "length") {
                // a ray: the line keeps its start and direction, its length data-span="l0 l1" (at
                // value 0 and at 1; 0 is a dot); with no value it stays as drawn
                if (tag !== "line") fail("data-meter=\"length\" is only for <line>")
                const sp = (a["data-span"] || "").trim().split(/\s+/).map(Number)
                if (sp.length !== 2 || sp.some(isNaN) || sp.some((v) => v < 0)) fail("data-meter=\"length\" needs data-span=\"l0 l1\"")
                p.span = sp; p.line = [+a.x1, +a.y1, +a.x2, +a.y2]
            } else if (tag !== "rect" || (m !== "x" && m !== "cut"))
                fail("data-meter=\"x\" or \"cut\" is only for <rect>")
            p.meter = m
        }
        if ((a["data-pivot"] || a["data-sweep"]) && a["data-meter"] !== "turn") fail("data-pivot / data-sweep go with data-meter=\"turn\"")
        if (a["data-span"] && a["data-meter"] !== "length") fail("data-span goes with data-meter=\"length\"")
        if (tag === "path") { p.type = "path"; p.d = a.d }
        else if (tag === "line") { p.type = "path"; p.d = "M " + a.x1 + " " + a.y1 + " L " + a.x2 + " " + a.y2 }
        else if (tag === "polyline" || tag === "polygon") {
            p.type = "poly"
            p.points = a.points.trim().split(/\s+/).map((s) => s.split(",").map(Number))
            p.closed = tag === "polygon"
            const rs = (a["data-round"] || "0").trim().split(/\s+/).map(Number)
            if (rs.some(isNaN)) fail("data-round: numbers only")
            if (rs.length > 1 && rs.length !== p.points.length) fail("data-round: one value, or one per point")
            p.round = rs.length > 1 ? rs : rs[0]
        } else if (tag === "circle") { p.type = "circle"; p.cx = +a.cx; p.cy = +a.cy; p.r = +a.r }
        else if (tag === "rect") {
            p.type = "rect"; p.x = +a.x; p.y = +a.y; p.w = +a.width; p.h = +a.height; p.rx = num(a.rx, 0)
        }
        // a solid polygon (not a fill variant, which must meet its outline's edge) grows with its
        // corners rounded by a third of a stroke, not a half: offset first with sharp corners
        if (p.kind === "solid" && p.grow && p.type === "poly" && p.closed && p.variant !== "fill") p.grow = 0.6667
        if ((p.type !== "rect" && p.type !== "circle") && (p.inset || p.gap)) fail("data-inset / data-gap are only for <rect> and <circle>")
        parts.push(p)
    }
    if (!sym) fail("no <svg> root")
    if (!parts.length) fail("draws nothing")
    if (errors.length) return { errors }
    sym.parts = parts
    sym.levels = Math.max(0, ...parts.map((p) => p.level))
    sym.hasFill = parts.some((p) => p.variant === "fill")
    sym.hasSlash = parts.some((p) => p.variant === "slash")
    sym.hasErase = parts.some((p) => p.kind === "erase")
    if (!opts || !opts.noCheck) check(name, sym, fail)
    return { sym, errors }
}

function num(v, d) {
    return v === undefined ? d : Number(v)
}

// The rules a machine can check.
function check(name, sym, fail) {
    const s = geo.strokeFor()
    const slack = 0
    for (let l = 1; l <= sym.levels; l++)
        if (!sym.parts.some((p) => p.level === l)) fail("levels must run 1..n with no hole (missing " + l + ")")
    for (const variant of ["outline", "fill"]) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
        for (const p of sym.parts) {
            if (p.kind === "erase" || p.variant === "slash") continue
            if (p.variant && p.variant !== variant && p.variant !== "unslashed") continue
            if (variant === "fill" && !sym.hasFill) continue
            let pts
            try { pts = geo.flatten(geo.partPath(p, s, 1)) } catch (e) { fail(e.message); continue }
            const half = p.kind === "stroke" ? s * p.widthMul / 2 : p.kind === "solid" ? s * p.widthMul * p.grow / 2 : 0
            for (const [x, y] of pts) {
                minX = Math.min(minX, x - half); maxX = Math.max(maxX, x + half)
                minY = Math.min(minY, y - half); maxY = Math.max(maxY, y + half)
            }
        }
        if (minX === Infinity) continue
        if (minY < -1.5 - slack - 0.05 || maxY > 101.5 + slack + 0.05)
            fail(variant + ": reaches y " + minY.toFixed(2) + ".." + maxY.toFixed(2) + ", past the keyline circle + 1.5 (-1.5..101.5)")
        if (minX < sym.x0 - 0.05 || maxX > sym.x0 + sym.width + 0.05)
            fail(variant + ": drawn x " + minX.toFixed(2) + ".." + maxX.toFixed(2) + " outside its viewBox " + sym.x0 + ".." + (sym.x0 + sym.width))
        const cy = (minY + maxY) / 2
        if (Math.abs(cy - 50) > 1.6)
            fail(variant + ": vertical centre " + cy.toFixed(2) + ", not on the centre line (50)")
    }
}

// Plain SVG: one colour (currentColor), every level lit, meters full. Every file has the same
// height (0..100 plus a little room), so they line up.
function plainSvg(sym, variant, name) {
    // A mask id unique to this file, so several symbols pasted inline in one page don't collide.
    const id = "solstice-" + (name || "symbol").replace(/[^a-z0-9]/gi, "-") + "-" + variant
    const s = geo.strokeFor()
    const shown = (p) => {
        if (p.variant === "slash") return variant === "slash"
        if (p.variant === "unslashed") return variant !== "slash"
        if (p.variant === "fill") return variant === "fill"
        if (p.variant === "outline") return variant !== "fill"
        return true
    }
    let body = "", mask = "", top = ""
    let x0 = Infinity, x1 = -Infinity
    // Even-odd solids of one variant become one path, as the renderer groups them: a hole only
    // cuts within its own path (the filled gear's hole).
    const merged = []
    for (const p of sym.parts) {
        if (!shown(p)) continue
        const d = geo.partPath(p, s, p.meter === "turn" || p.meter === "length" ? -1 : 1) // meters full; a needle, a ray as drawn
        const wm = geo.widthAt(p)
        if (p.kind !== "erase") {
            const half = p.kind === "stroke" ? s * wm / 2 : s * wm * p.grow / 2
            for (const [x] of geo.flatten(d)) { x0 = Math.min(x0, x - half); x1 = Math.max(x1, x + half) }
        }
        const last = merged[merged.length - 1]
        if (p.kind === "solid" && p.rule === "evenodd" && last && last.kind === "solid" && last.rule === "evenodd"
                && last.variant === p.variant && last.layer === p.layer && last.grow === p.grow && last.wm === wm
                && last.tone === p.tone && !last.knock === !p.knock) {
            last.d += " " + d
            continue
        }
        merged.push(Object.assign({}, p, { d, wm }))
    }
    for (const p of merged) {
        const d = p.d
        if (!d) continue
        const w = (p.kind === "erase" ? geo.eraseWidth(s * p.wm) : s * p.wm).toFixed(3)
        if (p.kind === "erase")
            mask += `<path d="${d}" fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="round"/>`
        else if (p.knock)
            mask += p.kind === "solid"
                ? `<path d="${d}" fill="#000" fill-rule="${p.rule}"` + (p.grow ? ` stroke="#000" stroke-width="${(w * p.grow).toFixed(3)}" stroke-linejoin="round"` : "") + "/>"
                : `<path d="${d}" fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
        else {
            const op = p.tone === "dim" ? ` opacity="0.25"` : ""
            const el = (p.kind === "solid"
                ? `<path d="${d}" fill="currentColor" fill-rule="${p.rule}"` + (p.grow ? ` stroke="currentColor" stroke-width="${(w * p.grow).toFixed(3)}" stroke-linejoin="round"` : "") + "/>"
                : `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`).replace("<path", "<path" + op)
            if (p.variant === "slash") top += el
            else body += el
        }
    }
    const box = geo.boxAt(sym)
    const x = Math.min(box.x0 - sym.left, x0 - 1), xe = Math.max(box.x0 + box.width + sym.right, x1 + 1)
    const e = 1.5 // a little room past the keylines, the same in every file
    const y = -e, h = 100 + 2 * e, w = xe - x
    const masked = mask
        ? `<mask id="${id}" maskUnits="userSpaceOnUse" x="${x - 20}" y="-20" width="${w + 40}" height="140"><rect x="${x - 20}" y="-20" width="${w + 40}" height="140" fill="#fff"/>${mask}</mask><g mask="url(#${id})">${body}</g>${top}`
        : body + top
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x.toFixed(3)} ${y.toFixed(3)} ${w.toFixed(3)} ${h.toFixed(3)}" width="${w.toFixed(3)}" height="${h.toFixed(3)}">${masked}</svg>\n`
}

// The web package (web/): the data in the versioned format every renderer reads (symbols.json,
// FORMAT.md), the same as an ES module, and the shell's geometry as an ES module: all generated,
// so the web renderer can't drift from the QML one. Then the explorer as one self-contained page
// (build/explorer.html, not committed): open it from disk or share it.
const FORMAT = 4
function writeWeb(symbols) {
    const web = path.join(root, "web")
    const data = { format: FORMAT, unitsPerEm: 100, stroke: geo.strokeFor(), capHeight: geo.CAP_HEIGHT,
                   scales: geo.SCALES, symbols }
    fs.writeFileSync(path.join(web, "symbols.json"), JSON.stringify(data, null, 1) + "\n")
    fs.writeFileSync(path.join(web, "symbols.js"),
        "// Generated by tools/build.js from source/: don't edit. The same data as symbols.json.\n"
        + "export const DATA = " + JSON.stringify(data) + "\n")
    fs.writeFileSync(path.join(web, "geometry.js"),
        "// Generated by tools/build.js from qml/geometry.js: don't edit.\n" + geoSrc
        + "\nexport { CAP_HEIGHT, SCALES, STROKE, strokeFor, widthAt, boxAt, slotAt, gapFor, eraseWidth, rectPath,"
        + " circlePath, turnAngle, turnPath, partPath, groupPath, flatten }\n")
    fs.writeFileSync(path.join(web, "svg.d.ts"), svgTypes(Object.keys(symbols).sort()))
    // the explorer is a local tool (not in the repository): bundled only when it's there
    if (fs.existsSync(path.join(web, "explorer")) && fs.existsSync(path.join(root, "tools/fonts/AlloVariable.ttf")))
        fs.writeFileSync(path.join(root, "build/explorer.html"), bundleExplorer(web))
}

// svg.js's types, with every name as a literal type (solstice-symbol.d.ts and react.d.ts, written
// by hand, take their names from here).
function svgTypes(names) {
    return `// Generated by tools/build.js from source/: don't edit. The types of svg.js.

/** Every symbol's name. */
export type SymbolName =
${names.map((n) => `    | ${JSON.stringify(n)}`).join("\n")}

export type SymbolScale = "small" | "medium" | "large"
export type SymbolRendering = "monochrome" | "hierarchical" | "palette"

/** One symbol as FORMAT.md describes it. */
export interface SymbolData {
    readonly x0: number
    readonly width: number
    readonly left: number
    readonly right: number
    readonly wide?: boolean
    readonly levels?: number
    readonly unlit: "dim" | "hide"
    readonly hasFill?: boolean
    readonly hasSlash?: boolean
    readonly hasErase?: boolean
    readonly parts: readonly Readonly<Record<string, unknown>>[]
}

export interface SymbolSvgOptions {
    /** The text's pixel size (1 em); 100 by default. */
    size?: number
    scale?: SymbolScale
    /** currentColor by default. */
    color?: string
    rendering?: SymbolRendering
    /** One colour per layer, for the palette rendering. */
    palette?: string[]
    filled?: boolean
    slashed?: boolean
    /** 0 to 1, for levels and meters; below 0 (the default) every level is lit. */
    value?: number
    /** Centred in a square slot (true by default); wide symbols keep their own width. */
    square?: boolean
}

export declare const SYMBOLS: Readonly<Record<SymbolName, SymbolData>>
/** The data format's version (FORMAT.md). */
export declare const FORMAT: ${FORMAT}
export declare function symbolNames(): SymbolName[]
/** A symbol at rest as a standalone <svg> string; "" for an unknown name. */
export declare function symbolSvg(name: SymbolName, opts?: SymbolSvgOptions): string
`
}

// Modules joined into one script: each becomes a function returning its exports, and an
// `import { a, b } from "./x.js"` reads them from x's. Only the forms used in web/ are handled.
function bundleModules(files) {
    const key = (f) => "__" + path.basename(f, ".js").replace(/\W/g, "_")
    let out = ""
    for (const f of files) {
        const names = []
        let body = fs.readFileSync(f, "utf8")
            .replace(/^import\s*\{([^}]*)\}\s*from\s*"([^"]+)"\s*;?\s*$/gm, (m, list, from) => `const {${list}} = ${key(from)}`)
            .replace(/^import\s*"([^"]+)"\s*;?\s*$/gm, "")
            .replace(/^export\s*\{([^}]*)\}\s*;?\s*$/gm, (m, list) => {
                names.push(...list.split(",").map((x) => x.trim()).filter(Boolean)); return "" })
            .replace(/^export\s+(const|let|var|function|class|async function)\s+(\w+)/gm, (m, kw, nm) => {
                names.push(nm); return kw + " " + nm })
        out += `const ${key(f)} = (() => {\n${body}\nreturn { ${names.join(", ")} }\n})()\n`
    }
    return out
}

function bundleExplorer(web) {
    const dir = path.join(web, "explorer")
    const font = fs.readFileSync(path.join(root, "tools/fonts/AlloVariable.ttf")).toString("base64")
    const css = fs.readFileSync(path.join(dir, "explorer.css"), "utf8")
        .replace(/url\("[^"]*AlloVariable\.ttf"\)/, `url("data:font/ttf;base64,${font}")`)
    const js = bundleModules(["geometry.js", "symbols.js", "spring.js", "svg.js", "solstice-symbol.js", "explorer/explorer.js"]
        .map((f) => path.join(web, f)))
    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8")
    const link = '<link rel="stylesheet" href="explorer.css">', script = '<script type="module" src="explorer.js"></script>'
    if (!html.includes(link) || !html.includes(script)) throw new Error("explorer/index.html: the bundler looks for its css link and script tag")
    return html.replace(link, () => "<style>\n" + css + "</style>")
        .replace(script, () => '<script type="module">\n' + js.replace(/<\/script/g, "<\\/script") + "</script>")
}

function main() {
    const srcDir = path.join(root, "source")
    if (!fs.existsSync(srcDir)) fs.mkdirSync(srcDir)
    const names = fs.readdirSync(srcDir).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)).sort()
    const symbols = {}
    let errors = []
    for (const name of names) {
        const r = parse(name, fs.readFileSync(path.join(srcDir, name + ".svg"), "utf8"))
        errors = errors.concat(r.errors)
        if (!r.sym) continue
        symbols[name] = r.sym
    }
    if (errors.length) {
        console.error(errors.join("\n"))
        process.exit(1)
    }
    const js = ".pragma library\n// Generated by tools/build.js from source/: don't edit.\nvar symbols = "
        + JSON.stringify(symbols, null, 1) + "\n"
    fs.writeFileSync(path.join(root, "qml/symbols.js"), js)

    const out = path.join(root, "build/svg")
    fs.rmSync(out, { recursive: true, force: true })
    fs.mkdirSync(out, { recursive: true })
    for (const name of names) {
        const sym = symbols[name]
        const variants = ["outline"].concat(sym.hasFill ? ["fill"] : [], sym.hasSlash ? ["slash"] : [])
        for (const v of variants)
            fs.writeFileSync(path.join(out, name + (v === "outline" ? "" : "." + v) + ".svg"), plainSvg(sym, v, name))
    }
    writeWeb(symbols)
    console.log("OK: " + names.length + " symbols")
}

main()
