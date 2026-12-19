// A damped spring stepped exactly (closed form), the same as qml/Spring.qml: Apple-style
// parameters, response (s) and dampingFraction (1 = no overshoot). Nothing runs by itself: the
// owner calls step(dt) each frame while `moving`.
export class Spring {
    constructor({ value = 0, response = 0.4, dampingFraction = 1, restDistance = 0.002, restSpeed = 0.02 } = {}) {
        this.value = value
        this.target = value
        this.velocity = 0
        this.response = response
        this.dampingFraction = dampingFraction
        this.restDistance = restDistance
        this.restSpeed = restSpeed
        this.moving = false
    }

    setTarget(t) {
        if (t === this.target && !this.moving) return
        this.target = t
        this.moving = this.value !== t || this.velocity !== 0
    }

    // Jump without animating.
    jump(v) {
        this.value = v
        this.target = v
        this.velocity = 0
        this.moving = false
    }

    // Start from a speed (a release).
    fling(v) {
        this.velocity = v
        this.moving = true
    }

    step(dt) {
        if (!this.moving) return false
        const w = 2 * Math.PI / Math.max(this.response, 0.001)
        const z = this.dampingFraction
        const x0 = this.value - this.target
        const v0 = this.velocity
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
        if (Math.abs(x) < this.restDistance && Math.abs(v) < this.restSpeed) {
            this.value = this.target
            this.velocity = 0
            this.moving = false
            return false
        }
        this.value = this.target + x
        this.velocity = v
        return true
    }
}
