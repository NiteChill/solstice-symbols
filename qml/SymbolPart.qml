// One group of a symbol's parts (same kind, layer, level, variant): a Shape at the drawing's
// stroke, its colour from the layer and rendering mode, its level fading lit / unlit one after
// another, the fill growing into its outline. Made by SymbolDrawing's Repeaters.
import QtQuick
import QtQuick.Shapes
import "geometry.js" as Geo

Shape {
    id: part
    required property var modelData
    required property Item host // the SymbolDrawing
    readonly property var group: modelData
    property bool mask: false
    property real trimEnd: 1
    property real pop: 1          // a solid popping in during a draw-on, around (popX, popY)
    property real popX: 50
    property real popY: 50
    readonly property bool solid: group.kind === "solid"
    // Full-strength colour; the layer's alpha is in `opacity`, and a translucent part is flattened
    // first so it fades as one piece: else overlaps inside it add up (a solid's fill under its
    // stroke shows as a ring; the mic's stand crossing its arc shows as a brighter spot).
    readonly property color ink: mask ? "white" : host.layerColor(group.layer)
    readonly property real layerAlpha: mask ? 1 : host.layerAlpha(group.layer)
    layer.enabled: !mask && opacity < 0.999 && opacity > 0.001
    layer.smooth: true
    readonly property real widthMul: Geo.widthAt(group.parts[0])
    readonly property real width_: group.kind === "erase" ? Geo.eraseWidth(host.stroke * widthMul)
                                                          : host.stroke * widthMul
    // A dim part (data-tone="dim": a battery's empty rest) stays at the unlit alpha.
    readonly property real toneAlpha: !mask && group.tone === "dim" ? host.dim : 1
    // Level: lit at 1, unlit at unlitAlpha, fading one after another.
    readonly property bool lit: host.levelLit(group.level)
    // A part shown only when the value is full (data-when="full": a battery's terminal lights
    // at 100 %), fading in and out.
    readonly property bool whenMet: group.when !== "full" || host.value < 0 || host.value >= 0.995
    property real whenAlpha: whenMet ? 1 : 0
    Behavior on whenAlpha { NumberAnimation { duration: host.levelFade; easing.type: Easing.OutCubic } }
    // Unlit: dimmed, or gone where the symbol says so (data-unlit="hide": the speaker's waves).
    readonly property real unlitAlpha: host.sym && host.sym.unlit === "hide" ? 0 : host.dim
    property real levelAlpha: 1
    Component.onCompleted: levelAlpha = lit ? 1 : unlitAlpha
    onLitChanged: {
        levelAnim.stop()
        const n = host.sym ? host.sym.levels : 0
        levelPause.duration = Math.max(0, host.levelStagger * (lit ? group.level - 1 : n - group.level))
        levelTo.to = lit ? 1 : unlitAlpha
        levelAnim.start()
    }
    SequentialAnimation {
        id: levelAnim
        PauseAnimation { id: levelPause }
        NumberAnimation { id: levelTo; target: part; property: "levelAlpha"; duration: host.levelFade; easing.type: Easing.OutCubic }
    }

    x: -host.box.x0
    preferredRendererType: Shape.CurveRenderer
    // a knocked-out mark cuts as much as its variant shows (it fades with the fill)
    opacity: mask ? (group.knock ? host.variantAlpha(group.variant) : 1) : layerAlpha * levelAlpha * toneAlpha * whenAlpha * host.variantAlpha(group.variant)
    visible: opacity > 0.001 && trimEnd > 0.001
    // The fill grows into its outline.
    transform: [
        Scale {
            readonly property real s: part.group.variant === "fill" ? 0.82 + 0.18 * host.fillAmount : 1
            origin.x: host.box.x0 + host.box.width / 2
            origin.y: 50
            xScale: s
            yScale: s
        },
        Scale { origin.x: part.popX; origin.y: part.popY; xScale: part.pop; yScale: part.pop }
    ]
    ShapePath {
        strokeColor: part.solid && !part.group.grow ? "transparent" : part.ink
        strokeWidth: part.solid ? part.width_ * (part.group.grow || 0) : part.width_
        fillColor: part.solid ? part.ink : "transparent"
        fillRule: part.group.rule === "evenodd" ? ShapePath.OddEvenFill : ShapePath.WindingFill
        capStyle: ShapePath.RoundCap
        joinStyle: ShapePath.RoundJoin
        trim.end: part.trimEnd
        PathSvg { path: Geo.groupPath(part.group.parts, host.stroke, host.value) }
    }
}
