// History of opened files. Entries keep the file handle, so a file can be reopened later
// (the browser asks for permission again on a click), and the key of its saved
// reading position, so the list can show where you stopped.

import { kvGet, kvSet } from './storage'

export interface RecentEntry {
  name: string
  kind: 'md' | 'pdf'
  handle: FileSystemFileHandle
  /** Path inside the folder that was open at the time, for display only. */
  where: string | null
  opened: string
  /** IndexedDB key of the reading position (view state for markdown, pdfpos for PDFs). */
  posKey: string | null
}

const KEY = 'recent'
const MAX = 30

// writes go one after another, so that quick successive opens don't lose entries
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn)
  queue = p.catch(() => {})
  return p
}

export async function recentList(): Promise<RecentEntry[]> {
  return (await kvGet<RecentEntry[]>(KEY)) ?? []
}

async function sameFile(a: FileSystemFileHandle, b: FileSystemFileHandle): Promise<boolean> {
  try {
    return await a.isSameEntry(b)
  } catch {
    return false
  }
}

async function without(list: RecentEntry[], handle: FileSystemFileHandle): Promise<RecentEntry[]> {
  const out: RecentEntry[] = []
  for (const e of list) if (!(await sameFile(e.handle, handle))) out.push(e)
  return out
}

/** Put a file at the top of the history. */
export function recentAdd(entry: Omit<RecentEntry, 'opened'>): Promise<void> {
  return serial(async () => {
    const rest = await without(await recentList(), entry.handle)
    await kvSet(KEY, [{ ...entry, opened: new Date().toISOString() }, ...rest].slice(0, MAX))
  })
}

export function recentRemove(handle: FileSystemFileHandle): Promise<void> {
  return serial(async () => kvSet(KEY, await without(await recentList(), handle)))
}

export function recentClear(): Promise<void> {
  return serial(() => kvSet(KEY, []))
}
