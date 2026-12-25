// A Solstice symbol: sized like the text beside it (size = the text's pixel size; one weight,
// Apple's regular; baselineOffset puts it on the text's cap-height centre, so
// `anchors.baseline: label.baseline` lines it up). Morphs between states (filled,
// value), replaces one symbol with another, gives feedback (bounce, wiggle, emphasized) and
// shows ongoing activity. FORMAT.md describes the data.
//
//   Symbol { name: "wifi"; size: 13; value: 0.6; color: "white" }
//   Symbol { name: "bell.fill" }     (the same as name: "bell"; filled: true)
import QtQuick
import "geometry.js" as Geo
import "symbols.js" as Data

Item {
    id: root

    property string name: ""                // a symbol, or its filled version: bell, bell.fill, bell.slash
    property real size: 13                  // the text's pixel size (1 em)
    property string scaleName: "medium"     // small | medium | large
    property color color: "white"
    property string rendering: "monochrome" // monochrome | hierarchical | palette | multicolor
    property var palette: []                // palette: one colour per layer
    property var colors: ({})               // multicolor: shades by name ({ red: "#e33" }), over the defaults
    property bool filled: false
    property real value: -1                 // variable colour / meter, 0-1; below 0 = all lit
    property string activity: ""            // "" | pulse | breathe | rotate | variable | draw
    property bool emphasized: false         // a lasting scale up
    property string replaceStyle: "downUp"  // downUp | upUp | offUp
    property real capHeight: Geo.CAP_HEIGHT // of the font it sits with, in em
    property real emphasis: 1.2
    property bool square: true              // a square slot (1 em wide); wide symbols keep their width

    readonly property real scaleFactor: Geo.SCALES[scaleName] || 1
    readonly property real unit: size * scaleFactor / 100

    implicitWidth: (front ? front.implicitWidth : 0)
    implicitHeight: 100 * unit
    // The baseline sits capHeight / 2 em under the symbol's centre (y 50 of its drawing).
    baselineOffset: height / 2 + capHeight * size / 2

    // Feedback.
    function bounce() { bounceSpring.fling(-3) }
    function wiggle() { wiggleSpring.fling(220) }

    // Replace: two drawings, the incoming one in front.
    property SymbolDrawing front: null
    property SymbolDrawing back: null
    property string _shown: ""
    // What the name asks for: the symbol (base) and the state it carries.
    function resolved() { return Geo.resolveName(name, Data.symbols) }
    onNameChanged: replace()
    onFilledChanged: morph()
    // The state into the drawing shown; one on its way out keeps its own.
    function morph() {
        if (!front)
            return
        const is = resolved()
        front.filled = filled || is.fill
    }
    readonly property SymbolDrawing a: drawings.count > 1 ? drawings.itemAt(0) : null
    readonly property SymbolDrawing b: drawings.count > 1 ? drawings.itemAt(1) : null
    Component.onCompleted: {
        init()
    }
    function init() {
        if (front || !a || !b)
            return
        front = a
        back = b
        morph()
        a.name = _shown = resolved().base
        a.presence.jump(1)
        b.presence.jump(0)
    }
    function replace() {
        const base = resolved().base
        if (!front)
            return
        if (base === _shown) // bell to bell.fill: the same symbol
            return morph()
        _shown = base
        const out = front
        front = back
        back = out
        out.leaving = true
        out.leaveStyle = replaceStyle
        out.presence.target = 0
        if (replaceStyle === "offUp")
            out.presence.jump(0)
        front.leaving = false
        morph()
        front.name = base
        front.presence.jump(0)
        front.presence.target = 1
    }

    Spring { id: bounceSpring; value: 1; target: 1; response: 0.32; dampingFraction: 0.5; restDistance: 0.002; restSpeed: 0.02 }
    Spring { id: emphasisSpring; value: 1; target: root.emphasized ? root.emphasis : 1; response: 0.35; dampingFraction: 0.7; restDistance: 0.002; restSpeed: 0.02 }
    Spring { id: wiggleSpring; response: 0.22; dampingFraction: 0.25; restDistance: 0.1; restSpeed: 1 }

    // Ongoing activity: a phase running through cycles; a stopped activity finishes its cycle.
    readonly property var periods: ({ pulse: 1.2, breathe: 1.8, rotate: 1.0, variable: 1.4, draw: 1.6, trail: 1.0 })
    readonly property bool trailing: _running === "variable" && !!front && front.trailing
    property string _running: ""
    property real phase: 0                  // 0-1 in the current cycle
    property bool _finishing: false
    onActivityChanged: {
        if (activity !== "") {
            if (activity !== _running)
                phase = 0
            _running = activity
            _finishing = false
        } else if (_running !== "") {
            _finishing = true
        }
    }
    function cycleWave() { return 0.5 + 0.5 * Math.cos(2 * Math.PI * phase) } // 1 at rest

    FrameAnimation {
        running: root._running !== "" || bounceSpring.moving || emphasisSpring.moving
                 || wiggleSpring.moving || (a && a.presence.moving) || (b && b.presence.moving)
        onTriggered: {
            const dt = frameTime
            bounceSpring.step(dt)
            emphasisSpring.step(dt)
            wiggleSpring.step(dt)
            if (a) a.presence.step(dt)
            if (b) b.presence.step(dt)
            if (root._running !== "") {
                let p = root.phase + dt / (root.trailing ? root.periods.trail : root.periods[root._running] || 1)
                if (p >= 1) {
                    if (root._finishing) {
                        root._running = ""
                        root._finishing = false
                        p = 0
                    } else {
                        p -= Math.floor(p)
                    }
                }
                root.phase = p
            }
        }
    }

    Item {
        id: body
        anchors.centerIn: parent
        width: root.width
        height: root.height
        readonly property real wave: root._running === "pulse" || root._running === "breathe" ? root.cycleWave() : 1
        opacity: root._running === "pulse" ? 0.35 + 0.65 * wave
               : root._running === "breathe" ? 1 - 0.3 * (1 - wave) : 1
        scale: bounceSpring.value * emphasisSpring.value * (root._running === "breathe" ? 1 + 0.1 * (1 - wave) : 1)
        rotation: wiggleSpring.value + (root._running === "rotate" ? 360 * root.phase : 0)
        // Translucent: flattened, so overlapping parts don't show through each other.
        layer.enabled: opacity < 0.999
        layer.smooth: true

        Repeater {
            id: drawings
            model: 2
            onCountChanged: root.init()
            SymbolDrawing {
                id: d
                readonly property real p: presence.value
                anchors.centerIn: parent
                visible: p > 0.002
                opacity: Math.max(0, Math.min(1, p))
                layer.enabled: opacity < 0.999 && visible
                layer.smooth: true
                scale: leaving && leaveStyle === "upUp" ? 1 + 0.4 * (1 - p) : 0.5 + 0.5 * p
                stroke: Geo.STROKE / root.scaleFactor
                unit: root.unit
                square: root.square
                color: root.color
                rendering: root.rendering
                palette: root.palette
                colors: root.colors
                value: root.value
                sweep: !leaving && root._running === "variable" ? root.phase : -1
                drawClock: !leaving && root._running === "draw" ? root.phase * root.periods.draw : -1
            }
        }
    }
}
