#!/usr/bin/env node
// Builds everything from source/: reads each drawing (<name>.svg, <name>.fill.svg) with its
// settings (<name>.json), makes the cut-outs and the containers, checks what a machine can check
// (size, centring, width) and stops on any error, then writes the renderers' data (qml/symbols.js,
// web/symbols.{json,js}, web/geometry.js) and the finished SVGs (icons/).
// Usage: npm install (once), then node tools/build.js
"use strict"
const fs = require("fs")
const path = require("path")
const vm = require("vm")
const { read, commands, transformPath, text, r3 } = require("./svg.js")

const root = path.join(__dirname, "..")
const geoSrc = fs.readFileSync(path.join(root, "qml/geometry.js"), "utf8").replace(/^\.pragma.*\n/, "")
const G = {}
vm.runInNewContext(geoSrc + "\nthis.G = { STROKE, COLORS, strokeFor, eraseWidth, partPath, flatten, slotAt, CAP_HEIGHT, SCALES }", G)
const geo = G.G
let lines // outline.js, once loaded

const LEVELS = { primary: 1, secondary: 2, tertiary: 3 }
const SETTINGS = new Set(["about", "unlit", "containers", "centre", "layers", "fill"])
const LAYER = new Set(["level", "step", "color", "tone", "meter", "cutBy", "gap"])

// Containers (<name>.circle, <name>.square): the icon shrunk to fit inside, GAP clear of the
// container's line (an outline too crowded there is drawn by hand). Its lines thin with it, but less (THIN: 1 = as much as the shape, 0 = not at
// all) and never under LEAST of a stroke (about 1 px at 16 px) unless drawn thinner.
const CONTAINERS = ["circle", "square"]
const GAP = 9, THIN = 0.35, LEAST = 0.7

const extent = (p) => {
    const half = p.kind === "stroke" || p.grow ? geo.STROKE * p.widthMul / 2 : 0
    return { pts: geo.flatten(geo.partPath(p, geo.STROKE, -1)), half }
}
function bounds(parts) {
    const b = [Infinity, Infinity, -Infinity, -Infinity]
    for (const p of parts) {
        const { pts, half } = extent(p)
        for (const [x, y] of pts) {
            b[0] = Math.min(b[0], x - half); b[1] = Math.min(b[1], y - half)
            b[2] = Math.max(b[2], x + half); b[3] = Math.max(b[3], y + half)
        }
    }
    return b
}

// A drawing's parts with their layers' settings (the fill's own settings over the outline's).
function dress(drawing, settings, fail) {
    const layers = {}
    for (const from of [settings.layers, drawing.fill && settings.fill && settings.fill.layers])
        for (const k in from || {}) layers[k] = Object.assign({}, layers[k], from[k])
    const present = new Set(drawing.parts.map((p) => p.layer))
    for (const k in layers) {
        if (!present.has(k)) fail("no layer named \"" + k + "\" in the drawing" + (drawing.fill ? " (.fill)" : "") + "; it has: " + ([...present].filter(Boolean).join(", ") || "none"))
        for (const s in layers[k]) if (!LAYER.has(s)) fail(k + ": unknown setting " + s)
    }
    return drawing.parts.map((d) => {
        const s = layers[d.layer] || {}, p = {}
        for (const k of ["type", "d", "line", "cx", "cy", "r", "x", "y", "w", "h", "rx"]) if (d[k] !== undefined) p[k] = d[k]
        Object.assign(p, { name: d.layer, kind: d.kind, layer: LEVELS[s.level || "primary"], level: s.step || 0,
                           variant: "", widthMul: d.widthMul, rule: d.rule, grow: d.grow, tone: s.tone || "" })
        if (d.knock) p.knock = true
        if (!p.layer) fail(d.layer + ": level is primary, secondary or tertiary")
        if (s.tone && s.tone !== "dim") fail(d.layer + ": tone is \"dim\"")
        if (s.color) { if (geo.COLORS[s.color]) p.color = s.color; else fail(d.layer + ": color is one of " + Object.keys(geo.COLORS).join(", ")) }
        if (s.meter === "width") { if (p.type === "rect") p.meter = "x"; else fail(d.layer + ": meter \"width\" needs a <rect>") }
        else if (s.meter && s.meter.length) {
            if (!d.line) fail(d.layer + ": meter length needs <line>s")
            p.meter = "length"; p.span = s.meter.length
        } else if (s.meter && s.meter.turn) {
            if (p.type !== "path" || !s.meter.about) fail(d.layer + ": meter turn needs a <path> and \"about\": [x, y]")
            p.meter = "turn"; p.sweep = s.meter.turn; p.pivot = s.meter.about
        } else if (s.meter) fail(d.layer + ": unknown meter")
        if (p.meter !== "length") delete p.line
        if (s.cutBy) p.cutBy = s.cutBy
        if (s.gap) { if (p.knock) p.gap = true; else fail(d.layer + ": a gap is drawn in white") }
        return p
    })
}

// Layers that pass behind another, cut along it: a real subtraction, its corners left sharp.
// White layers that are gaps cut everything drawn before them, and are gone.
function cutParts(parts, fail) {
    const solid = (p, d) => {
        const cut = { type: "path", d }
        for (const k of ["name", "layer", "level", "variant", "tone", "color", "knock"]) if (p[k] !== undefined) cut[k] = p[k]
        if (p.meter === "x") { cut.meter = "x"; cut.bar = [p.x, p.y, p.w, p.h, p.rx] } // still grows: trimmed at the value
        return Object.assign(cut, { kind: "solid", widthMul: 1, rule: "nonzero", grow: 0 })
    }
    return parts.map((p) => {
        const by = p.cutBy
        if (!by) return p
        const front = parts.filter((q) => q.name === by.layer), out = Object.assign({}, p)
        delete out.cutBy
        if (!front.length || typeof by.gap !== "number") { fail(p.name + ": cutBy needs a layer of the drawing and a gap"); return out }
        const d = lines.cut(p, front, by.gap)
        if (d === null) return out // they don't meet: left as a line
        return solid(out, d)
    }).flatMap((p, i, all) => {
        if (p.gap) return []
        const gaps = all.slice(i + 1).filter((q) => q.gap)
        const d = gaps.length ? lines.carve(p, gaps) : null
        return [d === null ? p : solid(p, d)]
    })
}

// The outline's and the fill's parts as one list: a part drawn alike in both is there once (it
// stays put while the rest changes), the others only show in their variant.
function merge(outline, fill) {
    if (!fill) return outline
    const key = (p) => JSON.stringify(Object.entries(p).sort((a, b) => a[0] < b[0] ? -1 : 1)), out = [], keys = fill.map(key)
    const only = (p, v) => p.variant ? p : Object.assign({}, p, { variant: v })
    let at = 0
    for (const p of outline) {
        const j = keys.indexOf(key(p), at)
        if (j < 0) { out.push(only(p, "outline")); continue }
        while (at < j) out.push(only(fill[at++], "fill"))
        out.push(p)
        at++
    }
    while (at < fill.length) out.push(only(fill[at++], "fill"))
    return out
}

// An icon's parts shrunk into a container's room.
function fitInto(parts, container) {
    const frame = container.parts[0], half = geo.STROKE * frame.widthMul / 2
    const round = frame.type === "circle"
    const room = (round ? frame.r : frame.w / 2) - half - GAP
    const b = bounds(parts), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2
    const width = (p, s) => Math.max(Math.min(p.widthMul, LEAST), p.widthMul * Math.pow(s, THIN))
    const fits = (s) => parts.every((p) => {
        const h = p.kind === "stroke" || p.grow ? geo.STROKE * width(p, s) / 2 : 0
        return extent(p).pts.every(([x, y]) => {
            const dx = Math.abs(x - cx) * s, dy = Math.abs(y - cy) * s
            return round ? Math.hypot(dx, dy) + h <= room : Math.max(dx, dy) + h <= room
        })
    })
    let lo = 0.05, hi = 1
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid }
    const s = lo, m = [s, 0, 0, s, 50 - cx * s, 50 - cy * s], at = (v, c) => r3(50 + (v - c) * s)
    return parts.map((p) => {
        const q = Object.assign({}, p, { widthMul: Math.round(width(p, s) * 1e4) / 1e4, level: 0, tone: "", variant: "" })
        for (const k of ["meter", "bar", "span", "line", "pivot", "sweep"]) delete q[k]
        if (p.type === "path") q.d = text(transformPath(commands(p.d), m))
        else if (p.type === "circle") { q.cx = at(p.cx, cx); q.cy = at(p.cy, cy); q.r = r3(p.r * s) }
        else { q.x = at(p.x, cx); q.y = at(p.y, cy); q.w = r3(p.w * s); q.h = r3(p.h * s); q.rx = r3(p.rx * s) }
        if (p.cutBy) q.cutBy = Object.assign({}, p.cutBy, { gap: r3(p.cutBy.gap * Math.pow(s, THIN)) })
        return q
    })
}

function finish(name, x0, width, parts, settings, fail) {
    const sym = { x0, width, left: 6, right: 6, unlit: settings.unlit || "dim" }
    // a wide object (the battery) keeps its own width; every other symbol fits the square slot
    if (width > 100) sym.wide = true
    // The layer named "slash" lies over the rest: a gap is cut along it, then it's drawn on top.
    const slash = parts.filter((p) => p.name === "slash")
    if (slash.some((p) => p.kind !== "stroke" || p.variant)) fail("slash: a line, the same in the outline and the fill")
    parts = parts.filter((p) => p.name !== "slash").concat(slash.map((p) => Object.assign({}, p, { kind: "erase" })), slash)
    sym.parts = parts
    sym.levels = Math.max(0, ...parts.map((p) => p.level))
    sym.hasFill = parts.some((p) => p.variant === "fill")
    check(name, sym, fail, settings.centre)
    return sym
}

// The rules a machine can check.
function check(name, sym, fail, main) {
    if (main && !sym.parts.some((p) => p.name === main)) fail("centre: no layer named " + main)
    if (!sym.parts.length) return fail("draws nothing")
    if (!["dim", "hide", "trail"].includes(sym.unlit)) fail("unlit is \"dim\", \"hide\" or \"trail\"")
    for (let l = 1; l <= sym.levels; l++)
        if (!sym.parts.some((p) => p.level === l)) fail("steps must run 1..n with no hole (missing " + l + ")")
    for (const variant of sym.hasFill ? ["outline", "fill"] : ["outline"]) {
        const shown = sym.parts.filter((p) => p.kind !== "erase" && (!p.variant || p.variant === variant))
        const [minX, minY, maxX, maxY] = bounds(shown), own = bounds(shown.filter((p) => main ? p.name === main : p.name !== "slash")), centre = (own[1] + own[3]) / 2
        if (minY < -1.55 || maxY > 101.55)
            fail(variant + ": reaches y " + minY.toFixed(2) + ".." + maxY.toFixed(2) + ", past -1.5..101.5")
        if (minX < sym.x0 - 0.05 || maxX > sym.x0 + sym.width + 0.05)
            fail(variant + ": drawn x " + minX.toFixed(2) + ".." + maxX.toFixed(2) + " outside its viewBox " + sym.x0 + ".." + (sym.x0 + sym.width))
        if (Math.abs(centre - 50) > 1.6)
            fail(variant + ": vertical centre " + centre.toFixed(2) + ", not on the centre line (50)")
    }
}

// A finished SVG: one filled shape in currentColor (a dim part apart), every level lit, on the
// symbol's square (a wide one on its own width).
function finished(sym, fill) {
    // what comes after the erase parts is drawn over their cut
    const at = sym.parts.findIndex((p) => p.kind === "erase"), under = at < 0 ? sym.parts : sym.parts.slice(0, at)
    const shown = under.filter((p) => (p.variant !== "fill" || fill) && (p.variant !== "outline" || !fill))
    const cuts = sym.parts.filter((p) => p.kind === "erase").map((p) => lines.band(p.d, geo.eraseWidth(geo.STROKE * p.widthMul)))
    const top = at < 0 ? [] : sym.parts.slice(at).filter((p) => p.kind !== "erase")
    const holes = shown.filter((p) => p.knock)
    let body = ""
    for (const dim of [false, true]) {
        const ink = shown.filter((p) => !p.knock && (p.tone === "dim") === dim)
        const d = ink.length || (!dim && top.length) ? lines.flatten(ink, holes, cuts, dim ? [] : top) : ""
        if (d) body += `<path${dim ? ' opacity="0.25"' : ""} d="${d}"/>`
    }
    const slot = geo.slotAt(sym, true), x = sym.wide ? sym.x0 : sym.x0 - slot.left, w = sym.wide ? sym.width : 100
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r3(x)} 0 ${w} 100" fill="currentColor">${body}</svg>\n`
}

// The web package (web/): the data in the versioned format every renderer reads (symbols.json,
// FORMAT.md), the same as an ES module, and the shell's geometry as an ES module: all generated,
// so the web renderer can't drift from the QML one. Then the explorer as one self-contained page
// (preview/explorer.html, not committed): open it from disk or share it.
const FORMAT = 7
function writeWeb(symbols, finishedSvgs) {
    const web = path.join(root, "web")
    const data = { format: FORMAT, unitsPerEm: 100, stroke: geo.strokeFor(), capHeight: geo.CAP_HEIGHT,
                   scales: geo.SCALES, colors: geo.COLORS, symbols }
    fs.writeFileSync(path.join(web, "symbols.json"), JSON.stringify(data, null, 1) + "\n")
    fs.writeFileSync(path.join(web, "symbols.js"),
        "// Generated by tools/build.js from source/: don't edit. The same data as symbols.json.\n"
        + "export const DATA = " + JSON.stringify(data) + "\n")
    fs.writeFileSync(path.join(web, "geometry.js"),
        "// Generated by tools/build.js from qml/geometry.js: don't edit.\n" + geoSrc
        + "\nexport { CAP_HEIGHT, SCALES, STROKE, COLORS, resolveName, strokeFor, widthAt, boxAt, slotAt, gapFor, eraseWidth, rectPath,"
        + " circlePath, trailAlpha, turnAngle, turnPath, partPath, groupPath, flatten }\n")
    fs.writeFileSync(path.join(web, "svg.d.ts"), svgTypes(Object.keys(symbols).sort(), Object.keys(finishedSvgs).sort()))
    // the explorer is a local tool (not in the repository): bundled only when it's there
    if (fs.existsSync(path.join(web, "explorer")) && fs.existsSync(path.join(root, "tools/fonts/AlloVariable.ttf")))
        fs.mkdirSync(path.join(root, "preview"), { recursive: true }), fs.writeFileSync(path.join(root, "preview/explorer.html"), bundleExplorer(web, finishedSvgs))
}

// svg.js's types, with every name as a literal type (solstice-symbol.d.ts and react.d.ts, written
// by hand, take their names from here).
function svgTypes(names, all) {
    return `// Generated by tools/build.js from source/: don't edit. The types of svg.js.

/** Every symbol, whether filled or not. */
export type SymbolBaseName =
${names.map((n) => `    | ${JSON.stringify(n)}`).join("\n")}

/** Every name that can be asked for: the symbols, and their filled versions where they have them. */
export type SymbolName = SymbolBaseName
${all.filter((n) => !names.includes(n)).map((n) => `    | ${JSON.stringify(n)}`).join("\n")}

/** The colours a layer can name (multicolor). */
export type SymbolColor = ${Object.keys(geo.COLORS).map((c) => JSON.stringify(c)).join(" | ")}

export type SymbolScale = "small" | "medium" | "large"
export type SymbolRendering = "monochrome" | "hierarchical" | "palette" | "multicolor"

/** One symbol as FORMAT.md describes it. */
export interface SymbolData {
    readonly x0: number
    readonly width: number
    readonly left: number
    readonly right: number
    readonly wide?: boolean
    readonly levels?: number
    readonly unlit: "dim" | "hide" | "trail"
    readonly hasFill?: boolean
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
    /** Shades for the multicolor rendering, in place of the defaults. */
    colors?: Partial<Record<SymbolColor, string>>
    filled?: boolean
    /** 0 to 1, for levels and meters; below 0 (the default) every level is lit. */
    value?: number
    /** Centred in a square slot (true by default); wide symbols keep their own width. */
    square?: boolean
}

export declare const SYMBOLS: Readonly<Record<SymbolBaseName, SymbolData>>
/** The data format's version (FORMAT.md). */
export declare const FORMAT: ${FORMAT}
export declare function symbolNames(): SymbolBaseName[]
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

function bundleExplorer(web, finishedSvgs) {
    const dir = path.join(web, "explorer")
    const font = fs.readFileSync(path.join(root, "tools/fonts/AlloVariable.ttf")).toString("base64")
    const css = fs.readFileSync(path.join(dir, "explorer.css"), "utf8")
        .replace(/url\("[^"]*AlloVariable\.ttf"\)/, `url("data:font/ttf;base64,${font}")`)
    const js = "globalThis.SOLSTICE_KEYWORDS = " + fs.readFileSync(path.join(root, "source/keywords.json"), "utf8") + "\nglobalThis.SOLSTICE_SVGS = " + JSON.stringify(finishedSvgs).replace(/</g, "\\u003c") + "\n" + bundleModules(["geometry.js", "symbols.js", "spring.js", "svg.js", "solstice-symbol.js", "explorer/explorer.js"]
        .map((f) => path.join(web, f)))
    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8")
    const link = '<link rel="stylesheet" href="explorer.css">', script = '<script type="module" src="explorer.js"></script>'
    if (!html.includes(link) || !html.includes(script)) throw new Error("explorer/index.html: the bundler looks for its css link and script tag")
    return html.replace(link, () => "<style>\n" + css + "</style>")
        .replace(script, () => '<script type="module">\n' + js.replace(/<\/script/g, "<\\/script") + "</script>")
}

async function main() {
    lines = require("./outline.js")(geo.partPath)
    const srcDir = path.join(root, "source"), errors = [], warnings = []
    const files = fs.readdirSync(srcDir).filter((f) => f.endsWith(".svg") && !f.startsWith("_")).map((f) => f.slice(0, -4)).sort()
    const load = (file) => {
        try {
            const d = read(fs.readFileSync(path.join(srcDir, file + ".svg"), "utf8"))
            for (const w of d.warnings) warnings.push(file + ": " + w)
            return d
        } catch (e) { errors.push(file + ": " + e.message); return null }
    }
    const names = files.filter((f) => !f.endsWith(".fill"))
    for (const f of files) if (f.endsWith(".fill") && !names.includes(f.slice(0, -5))) errors.push(f + ": no " + f.slice(0, -5) + ".svg beside it")
    for (const f of fs.readdirSync(srcDir)) if (f.endsWith(".json") && f !== "keywords.json" && !names.includes(f.slice(0, -5))) errors.push(f + ": no drawing of that name")
    const frames = {}
    for (const c of CONTAINERS) frames[c] = load("container/" + c)

    const symbols = {}
    for (const name of names) {
        const fail = (m) => errors.push(name + ": " + m)
        let settings = {}
        const json = path.join(srcDir, name + ".json")
        if (fs.existsSync(json)) try { settings = JSON.parse(fs.readFileSync(json, "utf8")) } catch (e) { fail(e.message); continue }
        for (const k in settings) if (!SETTINGS.has(k)) fail("unknown setting " + k)
        const drawn = load(name), filled = files.includes(name + ".fill") ? load(name + ".fill") : null
        if (!drawn) continue
        if (filled) { filled.fill = true; if (filled.x0 !== drawn.x0 || filled.width !== drawn.width) fail("the fill's viewBox differs from the outline's") }
        const outline = dress(drawn, settings, fail), fill = filled && dress(filled, settings, fail)
        symbols[name] = finish(name, drawn.x0, drawn.width, merge(cutParts(outline, fail), fill && cutParts(fill, fail)), settings, fail)

        for (const c of settings.containers || []) {
            const full = name + "." + c
            if (!CONTAINERS.includes(c)) { fail("containers are " + CONTAINERS.join(", ")); continue }
            if (names.includes(full)) continue // drawn by hand
            const frame = frames[c]
            if (!frame) continue
            if (outline.some((p) => p.name === "slash")) { fail("a slashed icon has no containers"); break }
            const box = Object.assign({}, frame.parts[0], { name: c, layer: 1, level: 0, variant: "", tone: "" })
            const mark = cutParts(fitInto(outline.map((p) => Object.assign({}, p)), frame), fail)
            for (const p of mark) delete p.color
            const solid = Object.assign({}, box, { kind: "solid", grow: 1, layer: 2 })
            symbols[full] = finish(full, 0, 100, merge([box].concat(mark), [solid].concat(mark.map((p) => Object.assign({}, p, { knock: true, layer: 1 })))), {}, (m) => errors.push(full + ": " + m))
        }
    }
    for (const w of warnings) console.warn("warning: " + w)
    if (errors.length) {
        console.error(errors.join("\n"))
        process.exit(1)
    }
    const js = ".pragma library\n// Generated by tools/build.js from source/: don't edit.\nvar symbols = "
        + JSON.stringify(symbols, null, 1) + "\n"
    fs.writeFileSync(path.join(root, "qml/symbols.js"), js)

    const out = path.join(root, "icons"), finishedSvgs = {}
    fs.rmSync(out, { recursive: true, force: true })
    fs.mkdirSync(out, { recursive: true })
    for (const [name, sym] of Object.entries(symbols))
        for (const fill of sym.hasFill ? [false, true] : [false]) {
            const full = name + (fill ? ".fill" : "")
            finishedSvgs[full] = finished(sym, fill)
            fs.writeFileSync(path.join(out, full + ".svg"), finishedSvgs[full])
        }
    writeWeb(symbols, finishedSvgs)
    console.log("OK: " + Object.keys(symbols).length + " symbols, " + Object.keys(finishedSvgs).length + " finished SVGs")
}

main().catch((e) => { console.error(e); process.exit(1) })
