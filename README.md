# Solstice Symbols

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/preview/hero-dark.png">
  <img alt="All 141 symbols in a grid" src=".github/preview/hero-light.png">
</picture>

An icon set drawn from scratch for the Solstice desktop shell: 141 symbols, one weight, made to sit
beside text. Each symbol comes with a live renderer for QML (Qt Quick / Quickshell) and for the
web. The renderers draw it at the text's size, centred on its cap height, with filled and slashed
versions, levels and meters driven by a value (Wi-Fi bars, a battery's charge), colour layers, and
spring animations.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/preview/motion-dark.gif">
  <img alt="Wi-Fi, cellular, speaker, battery, sun and gauge following a value from 0 to 1" src=".github/preview/motion-light.gif">
</picture>

## How it works

The icons aren't stored as finished pictures. Each one is a small description in `source/`, and a
renderer draws it live.

- **`source/`**: one SVG per symbol, the only thing drawn by hand. Lines are given as their centre
  lines only (no stroke), and every version of the symbol is in the same file (outline, `fill`,
  `slash`). `data-*` attributes say how each part behaves: a solid or a line, its colour layer,
  which value lights it, how round its corners are. Opened in an image viewer, a source looks
  wrong; that's expected.
- **`tools/shapes.py`**: recipes for the shapes that are computed rather than drawn (a shape
  passing behind another one, with a real cut and rounded cut corners). It writes their paths into
  `source/`. It needs [shapely](https://pypi.org/project/shapely/).
- **`tools/build.js`**: checks every source (size, centring on the text, width) and stops on any
  error, then writes the data the renderers read: `qml/symbols.js`, `web/symbols.json` and
  `web/symbols.js`, and the names as types (`web/svg.d.ts`). It also copies the shared geometry to `web/geometry.js`.
- **`qml/geometry.js`**: the geometry both renderers share. It gives lines their weight and
  rounded corners, and draws the rounded rectangles, the meters and the square slot.
- **`qml/`**: the QML renderer. `Symbol.qml` is the component you place. `erase.frag.qsb`
  (from `shaders/`, compiled by `tools/build-shaders.sh`) cuts the slashes.
- **`web/`**: the web renderer, using the same geometry: `svg.js` draws a static SVG with no DOM
  (`symbolSvg()`), `solstice-symbol.js` is the live `<solstice-symbol>` element. `svg.d.ts` (generated)
  and the hand-written `solstice-symbol.d.ts` and `react.d.ts` are its types; `package.json` makes
  the repository installable.
- **`FORMAT.md`**: the data format (`web/symbols.json`) and how to draw it. It's the contract any
  other renderer follows.

## Use it in QML

```qml
import "symbols/qml"   // wherever this repository sits

Row {
    Symbol { name: "wifi"; size: label.font.pixelSize; value: 0.6; color: "white"
             anchors.baseline: label.baseline }
    Text { id: label; text: "Wi-Fi" }
}
```

Set `size` to the text's pixel size: the symbol takes the matching stroke and sits on the text's
cap-height centre (`baselineOffset`). Other properties:

- `scaleName`: `small`, `medium` or `large`.
- `filled`, `slashed`.
- `value`: from 0 to 1, for levels and meters. Below 0 means every level is lit.
- `rendering`: `monochrome`, `hierarchical` or `palette`, with `palette` (one colour per layer).
- `activity`: `pulse`, `breathe`, `rotate`, `variable` or `draw`.
- `emphasized`.
- `square`: on by default, each symbol sits centred in a slot as wide as it is tall. The battery
  keeps its own width.
- `bounce()`, `wiggle()`. Changing `name` replaces the symbol with an animation (`replaceStyle`).

## Use it on the web

Install it from GitHub (`pnpm add -D github:NiteChill/solstice-symbols#<commit>`, or from a copy of
this repository), then:

- **`solstice-symbols`** (`web/svg.js`): `symbolSvg(name, { size, color, filled, slashed, value,
  rendering, palette, scale, square })` returns a static `<svg>` string, in `currentColor` by
  default. It needs no DOM, so it runs in Node, in build scripts and in server rendering. It also
  exports `symbolNames()`, `SYMBOLS` (the data) and `FORMAT`. For static icons in an app, render
  the symbols you use at build time and keep only their SVG.
- **`solstice-symbols/element`** (`web/solstice-symbol.js`): the live `<solstice-symbol>` element,
  defined once the module runs in a browser (outside one, it loads and defines nothing).

```html
<script type="module" src="symbols/web/solstice-symbol.js"></script>
<p>Wi-Fi <solstice-symbol name="wifi" value="0.6"></solstice-symbol></p>
```

The symbol is sized like the text around it (its `font-size`, or `size` in px), sits on the
text's cap-height centre, and takes its colour (`currentColor`, or `color`). It has the same
options as the QML component, as attributes: `scale`, `filled`, `slashed`, `value`,
`rendering` with `palette` (comma-separated), `activity`, `emphasized`, `replace-style` and
`square="false"`. It also has `bounce()` and `wiggle()` methods.

TypeScript types come with both: `SymbolName` lists every name, so a misspelt one is an error. In
React 19, import `solstice-symbols/element` once and add `import type {} from
"solstice-symbols/react"` for `<solstice-symbol>` in JSX.

## Change a symbol

```sh
# edit source/<name>.svg (or its recipe in tools/shapes.py, then run it)
node tools/build.js          # must print OK; commit the source with the generated files
sh tools/build-shaders.sh    # only after editing shaders/erase.frag (needs Qt's qsb)
```

## Symbols

airplane, alarm, archivebox, arrow.clockwise, arrow.counterclockwise, arrow.down,
arrow.down.right.and.arrow.up.left, arrow.left, arrow.right, arrow.triangle.2.circlepath,
arrow.up, arrow.up.arrow.down, arrow.up.left.and.arrow.down.right, arrow.up.right,
arrow.uturn.backward, arrow.uturn.forward, battery, battery.saver, bell, bell.badge,
bluetooth, bolt, book, bookmark, bubble, calendar, camera, cellular, chart.bar, checkmark,
checkmark.circle, chevron.down, chevron.left, chevron.right, chevron.up, clipboard, clock,
clock.arrow.circlepath, cloud, cloud.moon, cloud.rain, cloud.sun, code, compass, cpu, display,
doc, doc.plaintext, download, eject, ellipsis, envelope, ethernet, exclamationmark.triangle,
extension, eye, eyedropper, flag, folder, gauge, gear, globe, headphones, heart, house,
info.circle, internaldrive, key, keyboard, lightbulb, line.3.horizontal,
line.3.horizontal.decrease, link, list.bullet, location, lock, lock.open, logo.facebook,
logo.instagram, logout, magnifyingglass.minus, magnifyingglass.plus, mappin, mask, mic, minus,
moon, moon.stars, music.note, navigation, network, next, paperclip, pause, pencil, person,
person.2, phone, photo, pin, pip, play, plus, plus.square, power, previous, printer,
questionmark.circle, record.circle, record.screen, repeat, search, share, shield,
shield.keyhole, shuffle, sidebar.left, sliders, snowflake, sparkles, speaker,
square.and.pencil, square.grid.2x2, square.grid.3x3, square.on.square, star, sun, tag,
terminal, text.magnifyingglass, thermometer, timer, trash, tray, video, viewfinder, wifi,
wind, window, xmark, xmark.circle.

The names follow a familiar `thing.modifier` convention, but every drawing here is original, except
`phone` and the `logo.*` symbols (see below).

## Licence

MIT: use the symbols and the renderers for anything, including commercial work, as long as the
copyright notice in [LICENSE](LICENSE) comes with them.

The `logo.*` symbols (`logo.facebook`, `logo.instagram`) are monochrome glyphs of other companies'
logos. Those logos are trademarks of their owners (Facebook and Instagram: Meta Platforms, Inc.);
the MIT licence doesn't cover them, and using them is subject to their owners' brand guidelines.

`phone` is derived from the "call" icon of Google's [Material Symbols](https://github.com/google/material-design-icons),
licensed under the Apache License 2.0 (see [LICENSE-APACHE](LICENSE-APACHE)); it was rescaled to this set's
grid and drawn with its stroke, its two pads made bigger, its handle holding the outline's hollow from
pad to pad, and its corners rounder.
