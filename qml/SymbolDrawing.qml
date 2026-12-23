// One symbol drawn from its source (symbols.js): the parts grouped into Shapes by kind, layer,
// level and variant, each at the symbols' one stroke. Owns the state morphs (outline to
// fill, the slash drawing on, levels lighting one after another). Symbol.qml wraps two of these
// (for replacing one symbol with another) and adds feedback and activities.
import QtQuick
import QtQuick.Shapes
import "geometry.js" as Geo
import "symbols.js" as Data

Item {
    id: drawing

    property string name: ""
    property real stroke: Geo.STROKE      // units (100 = 1 em)
    property real unit: 0.13                 // px per unit
    property color color: "white"
    property string rendering: "monochrome"  // monochrome | hierarchical | palette | multicolor
    property var palette: []
    property var colors: ({})                // multicolor: shades by name, over Geo.COLORS
    property bool filled: false
    property bool slashed: false
    property real value: -1                  // levels and meters, 0-1; below 0 = every level lit
    property real sweep: -1                  // an activity cycling the levels, 0-1; below 0 = off
    property real drawClock: -1              // seconds into a draw-on (Symbol's "draw"); below 0 = drawn
    property real dim: 0.25                  // unlit levels
    property int levelFade: 160              // ms, each level's fade
    property int levelStagger: 50            // ms between levels changing together

    // Set by Symbol while replacing: leaving = on its way out.
    property bool leaving: false
    property string leaveStyle: "downUp"
    readonly property Spring presence: Spring {
        response: drawing.leaving ? 0.25 : 0.32
        dampingFraction: drawing.leaving ? 1 : 0.72
        restDistance: 0.002
        restSpeed: 0.02
    }

    readonly property var sym: Data.symbols[name] || null
    readonly property var box: sym ? Geo.boxAt(sym) : ({ x0: 0, width: 0 })
    property bool square: true   // the square slot (Geo.slotAt); wide symbols keep their width
    readonly property var slot: sym ? Geo.slotAt(sym, square) : ({ left: 0, full: 0 })
    readonly property real fullWidth: slot.full

    implicitWidth: fullWidth * unit
    implicitHeight: 100 * unit

    // Morphs.
    property alias fillAmount: fillSpring.value
    property alias slashAmount: slashSpring.value
    Spring { id: fillSpring; response: 0.3; dampingFraction: 1; restDistance: 0.002; restSpeed: 0.02 }
    Spring { id: slashSpring; response: 0.35; dampingFraction: 1; restDistance: 0.002; restSpeed: 0.02 }
    onFilledChanged: fillSpring.target = filled && sym && sym.hasFill ? 1 : 0
    onSlashedChanged: slashSpring.target = slashed && sym && sym.hasSlash ? 1 : 0
    onSymChanged: {
        fillSpring.jump(filled && sym && sym.hasFill ? 1 : 0)
        slashSpring.jump(slashed && sym && sym.hasSlash ? 1 : 0)
        rebuild()
    }
    Component.onCompleted: {
        fillSpring.jump(filled && sym && sym.hasFill ? 1 : 0)
        slashSpring.jump(slashed && sym && sym.hasSlash ? 1 : 0)
        rebuild()
    }
    FrameAnimation {
        running: fillSpring.moving || slashSpring.moving
        onTriggered: {
            fillSpring.step(frameTime)
            slashSpring.step(frameTime)
        }
    }

    // Parts grouped: one Shape per group. Rebuilt only when the symbol changes.
    property var groups: []      // drawn under the erase
    property var slashGroups: [] // drawn on top
    property var eraseGroups: []
    property var knockGroups: [] // cut out in monochrome, drawn on top otherwise
    function rebuild() {
        const base = {}, top = {}, erase = {}, knock = {}
        const order = []
        if (sym) {
            for (const p of sym.parts) {
                const key = [p.kind, p.layer, p.level, p.variant, p.widthMul, p.rule, p.grow, p.tone || "", p.color || ""].join("|")
                const into = p.kind === "erase" ? erase : p.knock ? knock : p.variant === "slash" ? top : base
                if (!into[key]) {
                    into[key] = { kind: p.kind, layer: p.layer, level: p.level, variant: p.variant, knock: !!p.knock,
                                  widthMul: p.widthMul, rule: p.rule, grow: p.grow, tone: p.tone || "", color: p.color || "", parts: [] }
                    order.push([into, key])
                }
                into[key].parts.push(p)
            }
        }
        const pick = (o) => order.filter(e => e[0] === o).map(e => o[e[1]])
        groups = pick(base)
        slashGroups = pick(top)
        eraseGroups = pick(erase)
        knockGroups = pick(knock)
    }

    // Draw-on, like a pen: the parts one after another, each starting when the one
    // before is 65 % done; a stroke's time grows with its length and follows the minimum-jerk
    // curve (how a hand moves: it speeds up, peaks mid-stroke, settles); a solid pops in.
    readonly property var drawPlan: {
        const plan = []
        let t = 0
        for (let i = 0; i < groups.length; i++) {
            const g = groups[i]
            if (variantAlpha(g.variant) < 0.5) { plan.push(null); continue }
            let len = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
            const pts = Geo.flatten(Geo.groupPath(g.parts, stroke, 1))
            for (let k = 0; k < pts.length; k++) {
                if (k > 0) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])
                x0 = Math.min(x0, pts[k][0]); x1 = Math.max(x1, pts[k][0])
                y0 = Math.min(y0, pts[k][1]); y1 = Math.max(y1, pts[k][1])
            }
            const dur = g.kind === "solid" ? 0.26 : Math.max(0.14, Math.min(0.42, 0.1 + 0.0019 * len))
            plan.push({ start: t, dur: dur, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 })
            t += 0.65 * dur
        }
        return plan
    }
    function drawProgress(i) {
        const p = drawPlan[i]
        if (drawClock < 0 || !p) return 1
        return Math.max(0, Math.min(1, (drawClock - p.start) / p.dur))
    }
    function minJerk(t) { return t * t * t * (10 - 15 * t + 6 * t * t) }
    function popScale(t) { // 0.55 -> 1 with a small overshoot
        const c = 1.9, u = t - 1
        return 0.55 + 0.45 * (1 + (c + 1) * u * u * u + c * u * u)
    }

    readonly property bool knocking: rendering !== "hierarchical" && rendering !== "palette"
                                     && knockGroups.some(g => variantAlpha(g.variant) > 0.001)
    readonly property bool erasing: knocking || eraseGroups.some(g => g.variant !== "slash" || slashSpring.value > 0.001)

    function levelLit(level) {
        if (level === 0 || !sym)
            return true
        if (sweep >= 0)
            return level <= Math.floor(sweep * (sym.levels + 1))
        if (value < 0)
            return true
        return value > (level - 1) / sym.levels
    }
    function variantAlpha(variant) {
        if (variant === "outline")
            return sym && sym.hasFill ? 1 - fillSpring.value : 1
        if (variant === "fill")
            return fillSpring.value
        if (variant === "unslashed")
            return 1 - slashSpring.value
        return 1
    }
    function layerColor(group) {
        if (rendering === "palette" && palette && palette[group.layer - 1] !== undefined)
            return Qt.color(palette[group.layer - 1])
        if (rendering === "multicolor" && group.color)
            return Qt.color((colors && colors[group.color]) || Geo.COLORS[group.color])
        return drawing.color
    }
    function layerAlpha(layer) {
        return rendering === "hierarchical" ? [1, 0.5, 0.25][layer - 1] : 1
    }

    // What's under the erase.
    Item {
        id: content
        anchors.fill: parent
        Item {
            x: drawing.slot.left * drawing.unit
            width: drawing.box.width
            height: 100
            transform: Scale { xScale: drawing.unit; yScale: drawing.unit }
            Repeater {
                model: drawing.groups
                SymbolPart {
                    required property int index
                    readonly property real drawT: drawing.drawProgress(index)
                    readonly property var plan: drawing.drawPlan[index] || null
                    host: drawing
                    trimEnd: group.kind === "stroke" ? drawing.minJerk(drawT) : 1
                    opacity: layerAlpha * levelAlpha * toneAlpha * drawing.variantAlpha(group.variant) * (group.kind === "solid" ? Math.min(1, drawT * 2.5) : 1)
                    pop: group.kind === "solid" && drawT < 1 ? drawing.popScale(drawT) : 1
                    popX: plan ? plan.cx : 50
                    popY: plan ? plan.cy : 50
                }
            }
        }
    }

    // The erase shapes, as a mask, and the drawing with them cut out (only while there are some).
    Item {
        id: eraser
        anchors.fill: parent
        Item {
            x: drawing.slot.left * drawing.unit
            width: drawing.box.width
            height: 100
            transform: Scale { xScale: drawing.unit; yScale: drawing.unit }
            Repeater {
                model: drawing.erasing ? drawing.eraseGroups.concat(drawing.knocking ? drawing.knockGroups : []) : []
                SymbolPart { host: drawing; mask: true; trimEnd: group.variant === "slash" ? drawing.slashAmount : 1 }
            }
        }
    }
    readonly property real dpr: Window.window ? Window.window.devicePixelRatio : 1
    ShaderEffect {
        anchors.fill: parent
        visible: drawing.erasing
        property var source: ShaderEffectSource {
            sourceItem: drawing.erasing ? content : null
            hideSource: true
            live: true
            textureSize: Qt.size(Math.ceil(drawing.width * drawing.dpr), Math.ceil(drawing.height * drawing.dpr))
        }
        property var eraser: ShaderEffectSource {
            sourceItem: drawing.erasing ? eraser : null
            hideSource: true
            live: true
            textureSize: Qt.size(Math.ceil(drawing.width * drawing.dpr), Math.ceil(drawing.height * drawing.dpr))
        }
        fragmentShader: "erase.frag.qsb"
    }

    // Knocked-out marks, drawn in their own layer where the layers have their own looks.
    Item {
        anchors.fill: parent
        Item {
            x: drawing.slot.left * drawing.unit
            width: drawing.box.width
            height: 100
            transform: Scale { xScale: drawing.unit; yScale: drawing.unit }
            Repeater {
                model: drawing.rendering === "hierarchical" || drawing.rendering === "palette" ? drawing.knockGroups : []
                SymbolPart { host: drawing }
            }
        }
    }

    // The slash, over everything.
    Item {
        anchors.fill: parent
        Item {
            x: drawing.slot.left * drawing.unit
            width: drawing.box.width
            height: 100
            transform: Scale { xScale: drawing.unit; yScale: drawing.unit }
            Repeater {
                model: drawing.slashGroups
                SymbolPart { host: drawing; trimEnd: drawing.slashAmount }
            }
        }
    }
}
