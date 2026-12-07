// Smooth zoom from Ctrl+wheel and touchpad pinch (which browsers report as Ctrl+wheel).
// The zoom changes in proportion to how far the wheel moved instead of a fixed step per
// event: a touchpad sends dozens of tiny events per gesture, a mouse one big event per notch.
// The shown zoom then glides towards the target over a few frames, so a mouse notch
// doesn't jump either.

/** Zoom factor for one wheel event: about 7% per mouse wheel notch (deltaY 100). */
export function wheelFactor(e: WheelEvent): number {
  const px = e.deltaMode === 1 ? e.deltaY * 20 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY
  return Math.exp(-Math.max(-150, Math.min(150, px)) * 0.0007)
}

/**
 * Collects wheel events into a target zoom and animates towards it. `start` is called once
 * at the beginning of a gesture and returns the current zoom; `apply` gets each intermediate
 * zoom along with the latest wheel event (for its cursor position).
 */
export function smoothWheelZoom(opts: {
  start: (e: WheelEvent) => number
  apply: (zoom: number, e: WheelEvent) => void
  min: number
  max: number
}) {
  let target = 0
  let shown = 0
  let frame = 0
  let idle = 0
  let ended = false // no wheel events for a while: forget the target once the animation stops
  let last: WheelEvent | null = null

  const step = () => {
    frame = 0
    if (!target || !last) return
    // cover 35% of the remaining way each frame: a notch settles in about 150 ms
    shown += (target - shown) * 0.35
    const done = Math.abs(target - shown) / target < 0.002
    if (done) shown = target
    opts.apply(shown, last)
    if (!done) frame = requestAnimationFrame(step)
    else if (ended) target = 0
  }

  return (e: WheelEvent) => {
    if (!target) target = shown = opts.start(e)
    target = Math.min(opts.max, Math.max(opts.min, target * wheelFactor(e)))
    last = e
    ended = false
    // the target lives through the whole gesture: restarting from the rounded zoom
    // after every tiny pinch event would lose its fraction of a percent
    clearTimeout(idle)
    idle = setTimeout(() => {
      ended = true
      if (!frame) target = 0
    }, 300)
    if (!frame) frame = requestAnimationFrame(step)
  }
}
