# Solstice Symbols

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/preview/hero-dark.png">
  <img alt="All the symbols in a grid" src=".github/preview/hero-light.png">
</picture>

An icon set drawn from scratch for the Solstice desktop shell: 336 symbols made to sit
beside text. Each symbol comes with a live renderer for QML (Qt Quick / Quickshell) and for the
web. The renderers draw it at the text's size, centred on its cap height, with filled
versions, levels and meters driven by a value (Wi-Fi bars, a battery's charge), colour layers, and
spring animations. Finished SVGs are in `icons/`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/preview/motion-dark.gif">
  <img alt="Wi-Fi, cellular, speaker, battery, sun and gauge following a value from 0 to 1" src=".github/preview/motion-light.gif">
</picture>

## How it works

Each icon is drawn once, as lines, in `source/`. The build turns the drawings into finished SVGs
(one filled shape each) and into the data the live renderers draw from.

- **`source/`**: the drawings, real SVGs that open in any app. `bell.svg` is the outline,
  `bell.fill.svg` the filled version, `bell.json` its settings if it needs any (see
  [Draw a symbol](#draw-a-symbol)). `keywords.json` holds the words search finds each symbol by. `container/` holds the circle and the square that
  `bell.circle` and `bell.square` sit in.
- **`icons/`**: the finished SVGs, by full name (`bell.svg`, `bell.slash.svg`,
  `bell.circle.fill.svg`): filled paths in `currentColor`, on a 100 × 100 square.
- **`tools/build.js`**: reads the drawings (`svg.js`), makes cut-outs, containers and filled shapes
  (`outline.js`), checks each symbol (size, centring, width), stops on any error, then writes
  `icons/`, `qml/symbols.js`, `web/symbols.json`, `web/symbols.js`, `web/geometry.js` and the
  names as types (`web/svg.d.ts`).
- **`tools/shapes.py`**: recipes for the three symbols whose shapes are computed (`phone`,
  `music.note`, `square.and.pencil`). It needs [shapely](https://pypi.org/project/shapely/).
- **`qml/geometry.js`**: the geometry both renderers share. It draws the
  rounded rectangles, the meters and the square slot, resolves names and holds the default colours.
- **`qml/`**: the QML renderer. `Symbol.qml` is the component you place. `erase.frag.qsb`
  (from `qml/shaders/`, compiled by `tools/build-shaders.sh`) cuts the slashes.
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
- `name`: a symbol (`bell`, `bell.slash`), or its filled version (`bell.fill`; the `filled` property
  does the same).
- `value`: from 0 to 1, for levels and meters. Below 0 means every level is lit.
- `rendering`: `monochrome`, `hierarchical`, `palette` (with `palette`, one colour per layer) or
  `multicolor` (the symbol's own colours; `colors` changes their shades: `({ red: "#e33" })`).
- `activity`: `pulse`, `breathe`, `rotate`, `variable` or `draw`. A turning loader is
  `Symbol { name: "loader"; activity: "variable" }`; still, its spokes fade in `hierarchical`.
- `emphasized`.
- `square`: on by default, each symbol sits centred in a slot as wide as it is tall. The battery
  keeps its own width.
- `bounce()`, `wiggle()`. Changing `name` replaces the symbol with an animation (`replaceStyle`).

## Use it on the web

Install it from GitHub (`pnpm add -D github:NiteChill/solstice-symbols#<commit>`, or from a copy of
this repository), then:

- **`solstice-symbols`** (`web/svg.js`): `symbolSvg(name, { size, color, filled, value,
  rendering, palette, colors, scale, square })` returns a static `<svg>` string, in `currentColor` by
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
options as the QML component, as attributes: `scale`, `filled`, `value`,
`rendering` with `palette` (comma-separated), `activity`, `emphasized`, `replace-style` and
`square="false"`. It also has `bounce()` and `wiggle()` methods.
In `multicolor`, each colour is a CSS variable you can set (`--solstice-red`, `--solstice-yellow`...).

The finished SVGs can be imported one by one: `solstice-symbols/icons/bell.fill.svg`.

TypeScript types come with both: `SymbolName` lists every name, so a misspelt one is an error. In
React 19, import `solstice-symbols/element` once and add `import type {} from
"solstice-symbols/react"` for `<solstice-symbol>` in JSX.

## Draw a symbol

[source/README.md](source/README.md) is the short guide (names, layers, Figma). The full rules:

Draw in `source/_template.svg` (guides, neighbours, parts to copy) or on any 100 × 100 SVG, and
save it as `source/<name>.svg`. How a shape is painted says what it is:

- **a stroke**: a line, always 9 wide, details too, round
  caps and joins.
- **a fill**: a solid, exactly as drawn. With a stroke too, it grows by it and its corners round.
- **white**: cut out of what's under it (the mark in `xmark.circle.fill`).

Draw the filled version as `source/<name>.fill.svg`. Name the groups that act on their own (`body`,
`clapper`), the same in both files. A slashed icon is a drawing of its own (`source/<name>.slash.svg`):
its line goes in a group named `slash`, and the build cuts a gap along it. Settings go in `source/<name>.json`, all optional:

```json
{
  "containers": ["circle", "square"],
  "layers": {
    "clapper": { "level": "secondary" },
    "badge": { "color": "red" },
    "body": { "cutBy": { "layer": "badge", "gap": 5 } }
  },
  "fill": { "layers": { "body": { "level": "secondary" } } }
}
```

- `containers`: makes `<name>.circle`, `<name>.square`; a
  drawing of that name replaces the made one (for an outline too crowded there, like the gear).
- `centre`: the layer that sits on the centre line, when a small extra (an arrowhead) shouldn't
  count.
- `level`: `primary`, `secondary` (lighter in hierarchical) or `tertiary`. `color`: for multicolor.
- `cutBy`: the layer passes behind another. Draw it whole; the build cuts it, and the cut
  stays sharp. A `"width"` meter still follows the value once cut.
- `step`: 1, 2, 3...: lit as the value rises (`"unlit": "hide"` beside `layers`: gone when unlit,
  not dimmed; `"trail"`: a loader, each step fainter than the last). `meter`: `"width"` for a bar, `{ "length": [0, 12] }` for lines,
  `{ "turn": [-165, 75], "about": [50, 59.5] }` for a needle.
- `gap`: `true` on a white layer that is only a gap: never drawn, whatever the rendering (a filled
  calendar's header line). Other white layers are drawn in hierarchical and palette.
- `tone`: `"dim"`: always faint.
- `fill`: what differs in the filled version.

```sh
npm install                  # once
node tools/build.js          # must print OK; commit the source with the generated files
npm test                     # generated files up to date, every name and rendering draws
npm run compare              # which icons changed since the last commit, and by how much
sh tools/build-shaders.sh    # only after editing qml/shaders/erase.frag (needs Qt's qsb)
```

## Symbols

accessibility, airplane, alarm, antenna, archivebox, arrow.2.circlepath, arrow.clockwise,
arrow.counterclockwise, arrow.down, arrow.down.circle, arrow.down.left, arrow.down.right,
arrow.down.right.and.arrow.up.left, arrow.down.to.line, arrow.left, arrow.left.arrow.right,
arrow.left.circle, arrow.left.to.line, arrow.right, arrow.right.circle, arrow.right.to.line,
arrow.trianglehead.2.circlepath, arrow.trianglehead.clockwise,
arrow.trianglehead.counterclockwise, arrow.trianglehead.down.circle,
arrow.trianglehead.down.right.and.arrow.up.left, arrow.trianglehead.down.to.line,
arrow.trianglehead.left.arrow.right, arrow.trianglehead.left.circle,
arrow.trianglehead.left.to.line, arrow.trianglehead.right.circle,
arrow.trianglehead.right.to.line, arrow.trianglehead.turn.down.left,
arrow.trianglehead.turn.up.left, arrow.trianglehead.turn.up.right,
arrow.trianglehead.up.arrow.down, arrow.trianglehead.up.circle,
arrow.trianglehead.up.down.left.right, arrow.trianglehead.up.left.and.arrow.down.right,
arrow.trianglehead.up.right.square, arrow.trianglehead.up.to.line,
arrow.trianglehead.uturn.backward, arrow.trianglehead.uturn.forward, arrow.turn.down.left,
arrow.turn.up.left, arrow.turn.up.right, arrow.up, arrow.up.arrow.down, arrow.up.circle,
arrow.up.down.left.right, arrow.up.left, arrow.up.left.and.arrow.down.right, arrow.up.right,
arrow.up.right.square, arrow.up.to.line, arrow.uturn.backward, arrow.uturn.forward, at, backward,
backward.end, bag, battery, battery.charging, battery.saver, bell, bell.badge, bell.circle,
bell.square, bluetooth, bluetooth.slash, bold, bolt, book, book.closed, bookmark, branch,
briefcase, bubble, bubble.2, bug, building, calendar, calendar.checkmark, calendar.plus, camera,
car, cart, cellular, chart.bar, chart.line, chart.pie, checklist, checkmark, checkmark.circle,
checkmark.shield, checkmark.square, chevron.down, chevron.left, chevron.left.2, chevron.right,
chevron.right.2, chevron.up, chevron.up.chevron.down, circle, circle.lefthalf, clipboard, clock,
clock.arrow.trianglehead.circlepath, cloud, cloud.arrow.trianglehead.down,
cloud.arrow.trianglehead.up, cloud.bolt, cloud.checkmark, cloud.fog, cloud.moon, cloud.rain,
cloud.snow, cloud.sun, code, compass, cpu, creditcard, crop, cross, cube, cup, curlybraces,
cursor, display, doc, doc.plaintext, doc.plus, drop, eject, ellipsis, ellipsis.bubble,
ellipsis.circle, envelope, envelope.open, ethernet, ethernet.slash, exclamationmark,
exclamationmark.circle, exclamationmark.shield, exclamationmark.triangle, extension, eye,
eyedropper, face.smiling, film, flag, flame, flashlight, folder, folder.circle, folder.open,
folder.plus, folder.square, fork.knife, forward, forward.end, gamecontroller, gauge, gear,
gear.circle, gear.square, gift, globe, hand.thumbsdown, hand.thumbsup, headphones, heart,
heart.circle, heart.square, hourglass, house, info.circle, internaldrive, italic, key, key.circle,
key.square, keyboard, laptop, leaf, lightbulb, line.3.horizontal, line.3.horizontal.decrease,
link, list.bullet, loader, location, location.north, location.slash, lock, lock.open,
logo.facebook, logo.instagram, magnifyingglass, magnifyingglass.minus, magnifyingglass.plus, map,
mappin, megaphone, memorychip, mic, minus, minus.circle, minus.square, moon, moon.stars, mouse,
music.note, network, newspaper, number, paintpalette, paperclip, paperplane, pause, pause.circle,
pencil, person, person.2, person.circle, person.plus, phone, phone.circle, phone.down,
phone.square, photo, pin, pip, play, play.circle, play.rectangle, plus, plus.circle, plus.square,
power, powerplug, printer, prohibited, pulse, qrcode, questionmark, questionmark.circle, quote,
record.circle, record.viewfinder, repeat, repeat.trianglehead, rss, scissors, scope, server,
shield, shield.keyhole, shield.person, shuffle, shuffle.trianglehead, sidebar.left,
sidebar.left.open, sidebar.right, sidebar.right.open, sliders, smartphone, snowflake, sparkles,
speaker, speaker.wave.3, square, square.and.arrow.right, square.and.arrow.trianglehead.right,
square.and.arrow.trianglehead.up, square.and.arrow.up, square.and.pencil, square.dashed,
square.grid.2x2, square.grid.3x3, square.on.square, square.split.2x1, square.stack, star,
star.lefthalf, stop, stop.circle, strikethrough, sun, sunrise, sunset, table, tablet, tag,
terminal, text.aligncenter, text.alignleft, text.alignright, text.bubble, text.magnifyingglass,
textformat, theatermask, thermometer, timer, toggle, trash, tray, trophy, tv, underline, video,
viewfinder, wand, watch, waveform, wifi, wifi.exclamationmark, wind, window, wrench, xmark,
xmark.circle, xmark.shield, xmark.square.

Slashed: airplane.slash, bell.slash, camera.slash, cloud.slash, eye.slash, link.slash, mic.slash,
person.slash, pin.slash, speaker.slash, video.slash, wifi.slash.

The names follow a familiar `thing.modifier` convention, but every drawing here is original, except
`phone`, `phone.down` and the `logo.*` symbols (see below).

## Licence

MIT: use the symbols and the renderers for anything, including commercial work, as long as the
copyright notice in [LICENSE](LICENSE) comes with them.

The `logo.*` symbols (`logo.facebook`, `logo.instagram`) are monochrome glyphs of other companies'
logos. Those logos are trademarks of their owners (Facebook and Instagram: Meta Platforms, Inc.);
the MIT licence doesn't cover them, and using them is subject to their owners' brand guidelines.

`phone` (and `phone.down`, the same shape turned over) is derived from the "call" icon of Google's [Material Symbols](https://github.com/google/material-design-icons),
licensed under the Apache License 2.0 (see [LICENSE-APACHE](LICENSE-APACHE)); it was rescaled to this set's
grid, its two pads made bigger, and given a second line along the handle so the pads' hollows run into each other.
