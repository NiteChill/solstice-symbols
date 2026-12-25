# Drawing an icon

## The short version

1. Draw it in a 100 × 100 frame, with 9 strokes.
2. Group and name the parts that act on their own.
3. Export as SVG into this folder: `lamp.svg`, and `lamp.fill.svg` for the filled version.
4. Run `npm run build`. The finished icon appears in `icons/`.

## Names

Name the object, not the action: `trash`, not `delete`. (The action goes in `keywords.json`, so
search finds it.) Lowercase English, words separated by dots, from general to precise:

| | |
| --- | --- |
| `bell` | the icon |
| `bell.badge` | a variation of it |
| `cloud.sun` | two objects, the main one first |
| `bell.fill` | the filled version: you draw it |
| `bell.slash` | the slashed version: an icon of its own, you draw it |
| `bell.circle`, `bell.square` | made for you: ask for them in `bell.json` |
| `bell.slash.fill`, `bell.circle.fill` | `fill` always comes last |

## Drawing

- **Stroke** 9 everywhere, details too, centred, round caps, round joins.
- **Size**: round icons 90 across, wide ones 92 × 76, tall ones 64 × 84, all centred.
- **Space**: leave about a stroke (9) between parts.
- **Corners**: about 2 for ordinary corners, 10 to 18 for big soft shapes.
- **Keep it simple**: the object and one detail at most. If it doesn't read at 16 px, take it out.
- Keep strokes as strokes: don't outline them.

**The filled version**: start from a copy. Give the main shape a fill *and* keep its stroke, so both
versions are the same size. Draw what should be cut out of it in **white**.

**The slashed version** (`bell.slash.svg`): start from a copy, and add one line in a group named `slash`.
The build cuts the gap along it. If the slash leaves only a sliver of something, take it out.

## Layers

A layer is a **named group**. Make one for each thing that could move, fade or have its own colour:

- bell: `body`, `clapper`
- cloud.sun: `cloud`, `sun`, `rays`

A one-piece icon (heart, folder) needs none. Use the same names in the filled version. When a shape
passes behind another, draw it **whole**: the build cuts it.

## In Figma

1. Make a 100 × 100 frame. (To start from an existing icon, drag its SVG from this folder.)
2. Draw with the pen or shapes. Stroke: 9, **Center**, cap **Round**, join **Round**.
3. Select the shapes of a layer, group them (Ctrl+G) and rename the group (Ctrl+R): `body`.
4. Select the frame, then Export, SVG. In the export's `...` menu, turn on **Include "id"
   attribute**: without it the layer names are lost.
5. Save it here as `lamp.svg`.

Don't use Outline stroke, effects, masks or text. `_template.svg` has guides and other icons to
compare with: drag it in next to your frame.

## Settings (only if needed)

`lamp.json`, next to the drawing. Or just say what you want, and let Claude write it.

```json
{
  "containers": ["circle", "square"],
  "layers": {
    "shade": { "color": "yellow" },
    "foot": { "level": "secondary" }
  }
}
```

`secondary` is the lighter part in hierarchical mode. Every setting is in the main
[README](../README.md#draw-a-symbol).

## Checking

- `npm run build`: makes the icons, and says what's wrong with a drawing.
- `npm run compare`: lists which icons changed since the last commit.
- `npm test`: checks everything.
