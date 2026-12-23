#!/usr/bin/env node
// What changed: every finished icon (icons/) against the last commit's, or another version's.
//   node tools/compare.js [commit]     lists the icons added, removed and changed, with how much
// Shapes are compared, not text: the area that differs, as a share of the ink.
"use strict"
const { execFileSync } = require("child_process")
const fs = require("fs"), path = require("path")
const { difference } = require("./outline.js")
const root = path.join(__dirname, ".."), ref = process.argv[2] || "HEAD"
const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] })

const old = {}
for (const f of git("ls-tree", "-r", "--name-only", ref, "--", "icons").split("\n").filter(Boolean)) old[path.basename(f, ".svg")] = f
const now = fs.readdirSync(path.join(root, "icons")).map((f) => f.slice(0, -4))
if (!Object.keys(old).length) { console.log(ref + " has no icons/ to compare with"); process.exit(0) }

const shapes = (svg) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join(" ")
const added = now.filter((n) => !old[n]), removed = Object.keys(old).filter((n) => !now.includes(n)), changed = []
const touched = new Set(git("diff", "--name-only", ref, "--", "icons").split("\n").map((f) => path.basename(f, ".svg")))
for (const n of now) {
    if (!old[n] || !touched.has(n)) continue
    const by = difference(shapes(git("show", ref + ":" + old[n])), shapes(fs.readFileSync(path.join(root, "icons", n + ".svg"), "utf8")))
    if (by > 0.001) changed.push([n, by])
}
const list = (title, a) => a.length && console.log(title + " (" + a.length + "): " + a.join(", "))
list("added", added)
list("removed", removed)
list("changed", changed.sort((a, b) => b[1] - a[1]).map(([n, by]) => n + " " + (by * 100).toFixed(1) + "%"))
if (!added.length && !removed.length && !changed.length) console.log("every icon as in " + ref)
