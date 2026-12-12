// Back / Forward / Home: a browser-like history of jumps (links, outline, opened files).
// stack[idx] is the current place; its position is filled in when we leave it.
import { kvGet, kvSet } from './storage'

export interface Loc {
  tabId: string
  kind: 'md' | 'pdf'
  name: string
  path: string | null
  handle: FileSystemFileHandle | null
  line?: number // md: source line at the top of the view
  page?: number // pdf
  frac?: number // pdf: offset inside the page, 0..1
}

export interface NavHost {
  /** The place on screen now, or null if it cannot be returned to. */
  current(): Loc | null
  /** Show a place; false if it no longer exists. */
  go(loc: Loc): Promise<boolean>
  /** Called whenever the history changes (buttons, titles). */
  changed(): void
}

const MAX = 100
const KEY = 'nav'

/** Two places count as one if the view hardly moved. */
function same(a: Loc | null, b: Loc | null) {
  if (!a || !b || a.tabId !== b.tabId) return false
  if (a.kind === 'pdf') return a.page === b.page && Math.abs((a.frac ?? 0) - (b.frac ?? 0)) < 0.15
  return Math.abs((a.line ?? 0) - (b.line ?? 0)) < 3
}

export class Nav {
  private stack: (Loc | null)[] = [null]
  private idx = 0
  private navigating = false

  constructor(private host: NavHost) {}

  async load() {
    const s = await kvGet<{ stack: (Loc | null)[]; idx: number }>(KEY)
    if (s?.stack?.length && s.idx >= 0 && s.idx < s.stack.length) {
      this.stack = s.stack
      this.idx = s.idx
    }
    this.host.changed()
  }

  private save() {
    void kvSet(KEY, { stack: this.stack, idx: this.idx })
    this.host.changed()
  }

  get canBack() {
    return this.idx > 0
  }
  get canForward() {
    return this.idx < this.stack.length - 1
  }
  /** Where Back, Forward and Home lead, for the button titles. */
  peek(dir: 'back' | 'forward' | 'home'): Loc | null {
    const i = dir === 'back' ? this.idx - 1 : dir === 'forward' ? this.idx + 1 : 0
    return i === this.idx ? null : (this.stack[i] ?? null)
  }

  /** A jump is about to leave `from`. */
  record(from: Loc | null = this.host.current()) {
    if (this.navigating || !from) return
    this.stack.length = this.idx + 1
    // scrolled back by hand to the place recorded last: reuse that entry
    if (same(this.stack[this.idx - 1] ?? null, from)) return this.save()
    this.stack[this.idx] = from
    this.stack.push(null)
    this.idx++
    if (this.stack.length > MAX) {
      const cut = this.stack.length - MAX
      this.stack.splice(0, cut)
      this.idx -= cut
    }
    this.save()
  }

  /** Run an action that may move to another place; it is recorded only if it did. */
  async jump<T>(fn: () => Promise<T>): Promise<T> {
    if (this.navigating) return fn()
    const from = this.host.current()
    const r = await fn()
    if (from && !same(from, this.host.current())) this.record(from)
    return r
  }

  back() {
    return this.move(-1)
  }
  forward() {
    return this.move(1)
  }
  home() {
    return this.idx > 0 ? this.move(-this.idx) : Promise.resolve()
  }

  private async move(step: number) {
    if (this.navigating) return
    let target = this.idx + step
    if (target < 0 || target >= this.stack.length) return
    const here = this.host.current()
    if (here) this.stack[this.idx] = here
    this.navigating = true
    try {
      const dir = Math.sign(step)
      // a place that is gone is dropped; the next one in the same direction is tried
      while (target >= 0 && target < this.stack.length) {
        const loc = this.stack[target]
        if (loc && (await this.host.go(loc))) {
          this.idx = target
          break
        }
        this.stack.splice(target, 1)
        if (target < this.idx) this.idx--
        if (dir > 0) continue
        target--
      }
    } finally {
      this.navigating = false
      if (this.idx >= this.stack.length) this.idx = this.stack.length - 1
      if (this.idx < 0) {
        this.stack = [null]
        this.idx = 0
      }
      this.save()
    }
  }
}
