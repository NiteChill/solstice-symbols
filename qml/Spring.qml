// (Copied from solstice-shell's engine/motion/Spring.qml: this project stands alone.)
// A damped spring stepped exactly (closed form), so any frame time is stable and a
// gesture's speed carries straight into it. Apple-style parameters: response (s) and
// dampingFraction (1 = no overshoot). Nothing runs by itself: an owner calls step(dt)
// from one FrameAnimation while `moving`.
import QtQuick

QtObject {
    id: spring

    property real value: 0
    property real target: 0
    property real velocity: 0
    property real response: 0.4
    property real dampingFraction: 1
    // Below these the spring is at rest (in its own units: px, px / s). Frames are what
    // costs, so stop as soon as what's left can't be seen: 0.1 px is an eighth of a
    // device pixel at 1.25.
    property real restDistance: 0.1
    property real restSpeed: 3

    readonly property bool moving: _moving
    property bool _moving: false

    onTargetChanged: _moving = true

    // Jump without animating.
    function jump(v) {
        value = v
        target = v
        velocity = 0
        _moving = false
    }

    // Start from a speed (a release).
    function fling(v) {
        velocity = v
        _moving = true
    }

    function step(dt) {
        if (!_moving)
            return false
        const w = 2 * Math.PI / Math.max(response, 0.001)
        const z = dampingFraction
        const x0 = value - target
        const v0 = velocity
        let x, v
        if (Math.abs(z - 1) < 1e-4) {
            const b = v0 + w * x0
            const e = Math.exp(-w * dt)
            x = (x0 + b * dt) * e
            v = (b - w * (x0 + b * dt)) * e
        } else if (z < 1) {
            const wd = w * Math.sqrt(1 - z * z)
            const e = Math.exp(-z * w * dt)
            const c = Math.cos(wd * dt), s = Math.sin(wd * dt)
            const b = (v0 + z * w * x0) / wd
            x = e * (x0 * c + b * s)
            v = e * (v0 * c + (-z * w * b - wd * x0) * s)
        } else {
            const r = Math.sqrt(z * z - 1)
            const r1 = -w * (z - r), r2 = -w * (z + r)
            const c2 = (v0 - r1 * x0) / (r2 - r1)
            const c1 = x0 - c2
            const e1 = Math.exp(r1 * dt), e2 = Math.exp(r2 * dt)
            x = c1 * e1 + c2 * e2
            v = c1 * r1 * e1 + c2 * r2 * e2
        }
        if (Math.abs(x) < restDistance && Math.abs(v) < restSpeed) {
            value = target
            velocity = 0
            _moving = false
            return false
        }
        value = target + x
        velocity = v
        return true
    }

}
