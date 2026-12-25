#!/usr/bin/env node
// Checks what the build's own rules can't: the generated files are up to date, every name asked for
// resolves and draws, in every rendering, and each finished icon is there.   npm test
"use strict"
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process")
const root = path.join(__dirname, ".."), dirs = ["icons", "qml", "web"]
const snapshot = () => Object.fromEntries(dirs.flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => /\.(svg|js|json|ts)$/.test(f))
    .map((f) => [d + "/" + f, fs.readFileSync(path.join(root, d, f), "utf8")])))
const fails = [], ok = (v, m) => { if (!v) fails.push(m) }

async function main() {
    const before = snapshot()
    execFileSync(process.execPath, [path.join(__dirname, "build.js")], { stdio: "inherit" })
    const after = snapshot()
    for (const f of new Set([...Object.keys(before), ...Object.keys(after)])) ok(before[f] === after[f], f + " wasn't up to date (built now)")

    const { symbolSvg, SYMBOLS } = await import("../web/svg.js")
    const { resolveName } = await import("../web/geometry.js")
    const icons = Object.keys(after).filter((f) => f.startsWith("icons/")).map((f) => f.slice(6, -4))
    for (const name of icons) {
        const is = resolveName(name, SYMBOLS)
        ok(is.base && name === is.base + (is.fill ? ".fill" : ""), name + " doesn't resolve")
        for (const rendering of ["monochrome", "hierarchical", "palette", "multicolor"]) for (const scale of ["small", "medium", "large"]) {
            const svg = symbolSvg(name, { rendering, scale })
            ok(/<path/.test(svg) && !/NaN|undefined/.test(svg), name + " draws nothing in " + rendering + ", " + scale)
        }
    }
    for (const [name, s] of Object.entries(SYMBOLS)) {
        ok(icons.includes(name), name + " has no finished icon")
        ok(!s.hasFill || icons.includes(name + ".fill"), name + ".fill has no finished icon")
    }
    // Light parts never add up: hierarchical lightens a layer once, however many parts it has.
    for (const name of icons) {
        const s = SYMBOLS[resolveName(name, SYMBOLS).base]
        if (s.parts.some((p) => p.tone || p.level || p.knock)) continue
        ok((symbolSvg(name, { rendering: "hierarchical" }).match(/opacity=/g) || []).length <= 2, name + " lightens parts one by one")
    }
    ok(symbolSvg("no.such.symbol") === "", "an unknown name draws something")
    const words = JSON.parse(fs.readFileSync(path.join(root, "source/keywords.json"), "utf8"))
    for (const n in words) ok(SYMBOLS[n], "keywords for " + n + ", which doesn't exist")
    for (const n in SYMBOLS) ok(words[n] || words[n.replace(/\.(circle|square)$/, "")], n + " has no keywords (source/keywords.json)")

    if (fails.length) { console.error(fails.join("\n")); process.exit(1) }
    console.log("OK: " + icons.length + " icons, every rendering and scale")
}
main().catch((e) => { console.error(e); process.exit(1) })
