package com.pingwin.vpn

/** One fixed jump per physical keypress. Keep a short cursor for asynchronous players. */
internal class WinkSteps {
    var direction = 0
        private set
    private var fired = false
    private var cursor = -1L
    private var last = -10000L
    fun down(sign: Int) { direction = sign; fired = false }
    fun clear() { direction = 0; fired = false; cursor = -1; last = -10000 }
    fun jump(now: Long, position: Long, duration: Long, held: Boolean): Long? {
        if (fired || direction == 0) return null
        fired = true
        val base = if (cursor >= 0 && now - last in 0L..1600L) cursor else position
        last = now
        cursor = (base + direction * (if (held) 300000L else 30000L)).coerceIn(0L,duration)
        return cursor
    }
    fun up() { direction = 0 }
}
