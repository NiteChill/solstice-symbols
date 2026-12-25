// One layer of a drawing (primary, secondary, tertiary) and, inside it, the lighter ones. In
// hierarchical rendering a layer's parts are drawn solid together, then lightened once, so two
// light parts that overlap don't add up. Otherwise plate 1 holds everything, in order.
import QtQuick

Item {
    id: plate
    required property Item host // the SymbolDrawing
    required property int level
    default property alias lighter: under.data
    readonly property bool layered: host.rendering === "hierarchical"
    readonly property real room: Math.ceil(4 * host.unit) // strokes reach a little past the box

    x: level === 1 ? 0 : -room
    y: x
    width: Math.ceil(host.width) + (level === 1 ? 0 : 2 * room)
    height: Math.ceil(host.height) + (level === 1 ? 0 : 2 * room)
    visible: level === 1 || layered && host.groups.some(g => g.layer >= level)
    opacity: level > 1 && layered ? host.layerAlpha(level) / host.layerAlpha(level - 1) : 1
    layer.enabled: level > 1 && visible
    layer.smooth: true
    // Twice the pixels: an icon rarely sits on whole pixels, and its edges must stay crisp.
    readonly property real dpr: Window.window ? Window.window.devicePixelRatio : 1
    layer.textureSize: Qt.size(Math.ceil(width * dpr * 2), Math.ceil(height * dpr * 2))

    Item { id: under; x: -plate.x; y: -plate.y }
    Item {
        x: plate.host.slot.left * plate.host.unit - plate.x
        y: -plate.y
        width: plate.host.box.width
        height: 100
        transform: Scale { xScale: plate.host.unit; yScale: plate.host.unit }
        Repeater {
            model: plate.layered ? plate.host.groups.filter(g => g.layer === plate.level) : plate.level === 1 ? plate.host.groups : []
            SymbolPart {
                readonly property real drawT: plate.host.drawProgress(group.order)
                readonly property var plan: plate.host.drawPlan[group.order] || null
                host: plate.host
                plated: true
                trimEnd: group.kind === "stroke" ? plate.host.minJerk(drawT) : 1
                opacity: stepAlpha * toneAlpha * plate.host.variantAlpha(group.variant) * (group.kind === "solid" ? Math.min(1, drawT * 2.5) : 1)
                pop: group.kind === "solid" && drawT < 1 ? plate.host.popScale(drawT) : 1
                popX: plan ? plan.cx : 50
                popY: plan ? plan.cy : 50
            }
        }
    }
}
