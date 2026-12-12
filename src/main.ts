import './styles.css'
import { createEditor, type NoteRange } from './editor'
import type { EditorState } from '@codemirror/state'
import { Preview } from './preview'
import { ScrollSync } from './scrollsync'
import { kvDel, kvGet, kvSet, type Draft } from './storage'
import { canPickDirectory, ensurePermission, isPdf, openFile, pickDirectory, saveFileAs, writeFile } from './files'
import type { PdfReader } from './pdf'
import { FileTree, getFileByPath, resolvePath } from './tree'
import { initTheme } from './theme'
import { NotesUI, loadNotes, saveNotes, sidecarName, type Anchor, type MdAnchor, type Note, type NotesTarget, type PdfAnchor } from './notes'
import { caretAt, previewIndex, previewSelection, resolveInSource } from './anchor'
import { LANGS, applyStatic, fmtDate, fmtNumber, lang, plural, setLang, t } from './i18n'
import { recentAdd, recentClear, recentList, recentRemove, type RecentEntry } from './recent'
import { smoothWheelZoom } from './zoom'
import { Nav, type Loc } from './nav'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

applyStatic()

const app = $('app')
const sidebar = $('sidebar')
const editorPane = $('editor-pane')
const previewPane = $('preview-pane')
const previewEl = $('preview')
const filenameEl = $('filename')
const statsEl = $('stats')

const WELCOME = t('welcome')

// --- Documents and tabs ---------------------------------------------------------
// Every open document has a tab: Markdown notes and PDFs, in one row. The editor always
// holds one note (doc); a PDF is shown on top of it. Each note keeps its own draft
// (draft:<id> in IndexedDB), position, and, while the app runs, its undo history.

interface MdTab {
  kind: 'md'
  id: string
  name: string
  path: string | null // path inside the open folder
  handle: FileSystemFileHandle | null
  dirty: boolean
  /** Editor state of an inactive tab: text, selection and undo history. */
  state?: EditorState
}

interface PdfDoc {
  kind: 'pdf'
  id: string
  name: string
  path: string | null
  handle: FileSystemFileHandle | null
  /** The file itself when there is no handle (fallback open): such a tab lives until a reload. */
  file?: File
}

type Tab = MdTab | PdfDoc

const newMdTab = (name: string, handle: FileSystemFileHandle | null = null, path: string | null = null): MdTab => ({
  kind: 'md',
  id: crypto.randomUUID(),
  name,
  path,
  handle,
  dirty: false,
})

const tabs: Tab[] = []
let doc: MdTab = newMdTab('untitled.md') // the note in the editor; replaced in init()
let pdf: PdfDoc | null = null // the PDF tab shown now; null: the note is shown

const editor = createEditor(editorPane, onChange, () => {
  sync.onEditorScroll()
  saveViewSoon()
  scheduleAddButton()
})
const preview = new Preview(previewEl, onPreviewRendered, () => scheduleRender())
const sync = new ScrollSync(editor.view, previewPane, previewEl)
const tree = new FileTree($('tree'), (handle, path) => void nav.jump(() => openFromTree(handle, path)))

function updateTitle() {
  if (pdf) {
    filenameEl.textContent = pdf.path ?? pdf.name
    filenameEl.title = t('pdf.readOnly')
    document.title = `${pdf.name} — MD Editor`
    return renderTabs()
  }
  const dot = doc.dirty ? '● ' : ''
  filenameEl.textContent = dot + (doc.path ?? doc.name)
  filenameEl.title = doc.handle ? t('title.linked') : t('title.unsaved')
  document.title = `${dot}${doc.name} — MD Editor`
  renderTabs()
}

const tabsEl = $('tabs')

function renderTabs() {
  tabsEl.hidden = tabs.length < 2
  if (tabsEl.hidden) return
  tabsEl.textContent = ''
  for (const tab of tabs) {
    const el = document.createElement('div')
    el.className = 'tab'
    el.dataset.kind = tab.kind
    el.classList.toggle('on', tab.kind === 'pdf' ? tab === pdf : tab === doc && !pdf)
    el.title = tab.path ?? tab.name
    const name = document.createElement('span')
    name.className = 'tab-name'
    name.textContent = (tab.kind === 'md' && tab.dirty ? '● ' : '') + tab.name
    const close = document.createElement('button')
    close.className = 'tab-close'
    close.textContent = '✕'
    close.title = t('tabs.close')
    close.onclick = (e) => {
      e.stopPropagation()
      void closeTab(tab)
    }
    el.append(name, close)
    el.onclick = () => void showTab(tab)
    // middle click closes, as in a browser
    el.onauxclick = (e) => {
      if (e.button === 1) void closeTab(tab)
    }
    el.onmousedown = (e) => {
      if (e.button === 1) e.preventDefault() // no autoscroll
    }
    tabsEl.appendChild(el)
  }
  tabsEl.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** The tab list survives a reload; PDFs without a handle can't be reopened, so they don't. */
function persistTabs() {
  void kvSet(
    'tabs',
    tabs.filter((tab) => tab.kind === 'md' || tab.handle).map(({ kind, id, name, path, handle }) => ({ kind, id, name, path, handle })),
  )
  void kvSet('activeMd', doc.id)
}

/** A new tab goes right after the active one, as in a browser. */
function insertTab(tab: Tab) {
  const active = pdf ?? doc
  const i = tabs.indexOf(active)
  tabs.splice(i < 0 ? tabs.length : i + 1, 0, tab)
  persistTabs()
}

async function findTab(kind: Tab['kind'], handle: FileSystemFileHandle | null, file?: File): Promise<Tab | null> {
  for (const tab of tabs) {
    if (tab.kind !== kind) continue
    if (handle && tab.handle) {
      try {
        if (await tab.handle.isSameEntry(handle)) return tab
      } catch {}
    } else if (!handle && tab.kind === 'pdf' && file && tab.file === file) return tab
  }
  return null
}

/**
 * Text of an inactive note: the file on disk if the note has no unsaved changes and the
 * browser lets us read it (interactive: it may ask), otherwise the saved draft.
 */
async function readMdTab(tab: MdTab, interactive: boolean): Promise<{ text: string; cursor: number; dirty: boolean } | null> {
  const draft = await kvGet<Draft>(`draft:${tab.id}`)
  if (tab.handle && !draft?.dirty) {
    try {
      if (await ensurePermission(tab.handle, 'read', interactive)) {
        return { text: await (await tab.handle.getFile()).text(), cursor: draft?.cursor ?? 0, dirty: false }
      }
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError' && !draft) throw e
    }
  }
  return draft ? { text: draft.text, cursor: draft.cursor, dirty: draft.dirty } : null
}

async function showTab(tab: Tab) {
  if (tab.kind === 'pdf') return activatePdf(tab)
  if (tab === doc) return closePdf()
  try {
    let content: string | EditorState = ''
    let cursor = 0
    if (tab.state) content = tab.state
    else {
      const r = await readMdTab(tab, true)
      if (r) {
        content = r.text
        cursor = r.cursor
        tab.dirty = r.dirty
      }
    }
    closePdf()
    loadDoc(tab, content, cursor, false)
  } catch (err) {
    tabFailed(tab, err as Error)
  }
}

function tabFailed(tab: Tab, err: Error) {
  if ((err as DOMException).name === 'NotFoundError') {
    toast(t('recent.missing', { name: tab.name }))
    if (tab.handle) void recentRemove(tab.handle)
    void closeTab(tab, true)
  } else {
    toast(t('toast.openFailed', { e: err.message }))
  }
}

/** Show a PDF tab; after a restart the click lets the browser ask for permission again. */
async function activatePdf(tab: PdfDoc) {
  if (tab === pdf) return
  try {
    let file = tab.file
    if (!file && tab.handle) {
      if (!(await ensurePermission(tab.handle, 'read'))) return
      file = await tab.handle.getFile()
    }
    if (file) await openPdf(file, tab.handle, tab.path)
  } catch (err) {
    tabFailed(tab, err as Error)
  }
}

/** force: close without asking about unsaved changes (the file is gone). */
async function closeTab(tab: Tab, force = false) {
  const i = tabs.indexOf(tab)
  if (i < 0) return
  if (tab.kind === 'md' && tab.dirty && !force && !confirm(t('tabs.closeDirty', { name: tab.name }))) return
  const wasShown = tab === pdf || (tab === doc && !pdf)
  tabs.splice(i, 1)
  if (tab.kind === 'md') void kvDel(`draft:${tab.id}`)

  if (tab === doc) {
    const shownPdf = pdf
    // the editor needs a note: the nearest one...
    let near: MdTab | undefined
    for (let d = 0; d < tabs.length && !near; d++) {
      for (const j of [i + d, i - 1 - d]) {
        const c = tabs[j]
        if (!near && c?.kind === 'md') near = c
      }
    }
    const nextPdf = shownPdf ?? tabs.slice(i).concat(tabs.slice(0, i).reverse()).find((c): c is PdfDoc => c.kind === 'pdf')
    closePdf()
    if (near) {
      await showTab(near)
      // the note was hidden under a PDF: keep showing that PDF
      if (shownPdf) await activatePdf(shownPdf)
    } else if (nextPdf) {
      // ...or, when only PDFs are left, an empty note that stays out of the tab row
      // until something is typed into it
      loadDoc(newMdTab('untitled.md'), '', 0, false)
      await activatePdf(nextPdf)
    } else {
      // nothing is left open: a fresh empty note
      const fresh = newMdTab('untitled.md')
      tabs.push(fresh)
      loadDoc(fresh, '', 0, false)
    }
  } else if (wasShown) {
    // the neighbour takes its place, as in a browser
    const next = tabs[i] ?? tabs[i - 1]
    closePdf()
    if (next) await showTab(next)
    // the last PDF is gone and the note under it had no tab: now it gets one
    else if (!tabs.includes(doc)) tabs.push(doc)
  }
  persistTabs()
  renderTabs()
}

function toast(msg: string) {
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = msg
  document.body.appendChild(el)
  setTimeout(() => el.remove(), 2500)
}

// --- Rendering ----------------------------------------------------------------

let mode = 'split'
let rafPending = false
let previewStale = true

// at most one render per frame; on large documents the worker itself
// coalesces requests while it is busy parsing
function scheduleRender() {
  previewStale = true
  if (mode === 'editor' || rafPending) return
  rafPending = true
  requestAnimationFrame(() => {
    rafPending = false
    doRender()
  })
}

function doRender() {
  previewStale = false
  preview.render(editor.getValue())
}

let statsTimer = 0
function updateStatsSoon() {
  clearTimeout(statsTimer)
  statsTimer = setTimeout(() => {
    const text = editor.getValue()
    const words = text.match(/\S+/g)?.length ?? 0
    const lines = editor.view.state.doc.lines
    statsEl.textContent = t('stats', {
      words: fmtNumber(words),
      wordsWord: plural(words, { en: ['word', '', 'words'], ru: ['слово', 'слова', 'слов'] }),
      lines: fmtNumber(lines),
      linesWord: plural(lines, { en: ['line', '', 'lines'], ru: ['строка', 'строки', 'строк'] }),
    })
  }, 300)
}

// --- Draft --------------------------------------------------------------------

let draftTimer = 0
function saveDraftNow() {
  clearTimeout(draftTimer)
  if (!tabs.includes(doc)) return // the empty note under the PDFs: nothing to keep
  const draft: Draft = { text: editor.getValue(), name: doc.name, path: doc.path, cursor: editor.cursor(), dirty: doc.dirty, handle: doc.handle }
  return kvSet(`draft:${doc.id}`, draft)
}
function saveDraftSoon() {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(saveDraftNow, 500)
}

// --- Note position and zoom ---------------------------------------------------
// For each file we remember the line at the top edge, the cursor and the text zoom.

interface ViewState {
  line: number
  cursor: number
  zoom: number
  lines?: number // document length when saved, for the "line N of M" in the history
}

const ZOOM_MIN = 0.5
const ZOOM_MAX = 3
const zoomBtn = $('btn-zoom')
let zoom = 1
let viewKey: string | null = null // IndexedDB key of the current document's view state
let viewSeq = 0
let viewReady = false // there is no position to take before the first document loads
let pendingLine: number | null = null // waits for the preview to render
// Back / Forward and links: where the next loaded note should open instead of its saved place
let navLine: number | null = null
let navSlug: string | null = null // a heading, found once the preview is rendered
let lineBeforePdf = 0

/** Source line at the top edge of the visible pane. */
function topLine() {
  return mode === 'preview' ? sync.previewTopLine() : sync.editorTopLine()
}

/** Scroll the visible panes to a line; if the preview is still rendering, finish in onPreviewRendered. */
function restoreLine(line: number) {
  pendingLine = line
  requestAnimationFrame(() => {
    if (mode !== 'preview') sync.scrollEditorToLine(line)
    if (pendingLine !== line) return
    if (mode === 'editor') pendingLine = null
    else if (!previewStale && !preview.busy) {
      sync.scrollPreviewToLine(line)
      pendingLine = null
    }
  })
}

function onPreviewRendered() {
  highlightPreview()
  if (navSlug !== null && !preview.busy) {
    const line = preview.lineOfSlug(navSlug)
    navSlug = null
    if (line !== null) return restoreLine(line)
  }
  if (pendingLine === null) return sync.syncFromEditor()
  if (mode !== 'editor' && !preview.busy) {
    sync.scrollPreviewToLine(pendingLine)
    pendingLine = null
  }
}

async function viewKeyFor(handle: FileSystemFileHandle | null, path: string | null, name: string): Promise<string> {
  // getUniqueId (Chromium) recognises the file even after a rename and outside the open folder
  const h = handle as (FileSystemFileHandle & { getUniqueId?: () => Promise<string> }) | null
  if (h?.getUniqueId) {
    try {
      return `view:id:${await h.getUniqueId()}`
    } catch {}
  }
  if (path && tree.root) return `view:path:${tree.root.name}/${path}`
  return `view:name:${name}`
}

let viewTimer = 0
function saveViewSoon() {
  clearTimeout(viewTimer)
  viewTimer = setTimeout(saveViewNow, 400)
}
function saveViewNow() {
  clearTimeout(viewTimer)
  if (!viewKey || pdf || pendingLine !== null) return
  void kvSet(viewKey, { line: topLine(), cursor: editor.cursor(), zoom, lines: editor.view.state.doc.lines } satisfies ViewState)
}

/** Restore the saved position and zoom of the document loaded into the editor. record: add it to the history. */
async function restoreView(record: boolean) {
  const seq = ++viewSeq
  viewKey = null
  // taken now: the caller clears them once loading has started
  const target = navLine
  const toHeading = navSlug !== null
  navLine = null
  const key = await viewKeyFor(doc.handle, doc.path, doc.name)
  const state = await kvGet<ViewState>(key)
  if (seq !== viewSeq) return // another document was opened while we were reading
  viewKey = key
  if (record && doc.handle) void recentAdd({ name: doc.name, kind: 'md', handle: doc.handle, where: doc.path, posKey: key })
  applyZoom(state?.zoom ?? defaultZoom())
  if (state) editor.setCursor(state.cursor)
  if (target !== null) restoreLine(target)
  else if (state && !toHeading) restoreLine(state.line)
}

function defaultZoom() {
  const z = parseFloat(store.get('mdZoom') ?? '')
  return z >= ZOOM_MIN && z <= ZOOM_MAX ? z : 1
}

function applyZoom(z: number) {
  zoom = z
  app.style.setProperty('--zoom', String(z))
  zoomBtn.textContent = `${Math.round(z * 100)}%`
  zoomBtn.classList.toggle('changed', z !== 1)
  editor.view.requestMeasure()
}

/**
 * Zoom set by the user: keep the position and remember the choice. anchor is the line to keep
 * at the top; a wheel gesture passes the line from its start, so the text doesn't drift.
 */
function changeZoom(z: number, anchor?: number) {
  z = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 100) / 100
  if (z === zoom) return
  const line = anchor ?? (viewReady && !pdf ? topLine() : null)
  applyZoom(z)
  if (line !== null) restoreLine(line)
  store.set('mdZoom', String(z))
  saveViewSoon()
}

/** Keyboard zoom: 5% steps below 100%, 10% above. */
function stepZoom(dir: 1 | -1) {
  const step = zoom < 1 || (dir < 0 && zoom <= 1) ? 0.05 : 0.1
  // snap to the step grid, so that 1.03 goes to 1.1 rather than 1.13
  const next = dir > 0 ? Math.floor(zoom / step + 1e-6) * step + step : Math.ceil(zoom / step - 1e-6) * step - step
  changeZoom(next)
}

function onChange() {
  // typing into the empty note under the PDFs makes it a real tab
  if (!tabs.includes(doc)) {
    tabs.push(doc)
    persistTabs()
  }
  if (!doc.dirty) {
    doc.dirty = true
    updateTitle()
  }
  scheduleRender()
  saveDraftSoon()
  saveViewSoon()
  notesSyncSoon()
  updateStatsSoon()
}

// --- Documents and files ------------------------------------------------------

const assetCache = new Map<string, Promise<string | null>>()

function assetResolver(filePath: string) {
  return (rel: string) => {
    const root = tree.root
    const p = resolvePath(filePath, rel)
    if (!root || !p) return Promise.resolve(null)
    let url = assetCache.get(p)
    if (!url) {
      url = getFileByPath(root, p)
        .then((h) => h?.getFile())
        .then((f) => (f ? URL.createObjectURL(f) : null))
        .catch(() => null)
      assetCache.set(p, url)
    }
    return url
  }
}

/**
 * Put a note tab into the editor: new text, or the saved state of a tab shown before.
 * record=false: don't add the file to the history (switching tabs, restoring at startup).
 */
function loadDoc(tab: MdTab, content: string | EditorState, cursor = 0, record = true) {
  saveViewNow() // position of the previous document
  flushNotes()
  // the note being left keeps its text, selection and undo history
  if (tab !== doc && tabs.includes(doc)) {
    saveDraftNow()
    doc.state = editor.getState()
  }
  pendingLine = null
  if (typeof content === 'string') editor.setValue(content, cursor)
  else editor.setState(content)
  tab.state = undefined
  doc = tab
  tree.setActive(doc.path)
  preview.setAssetResolver(doc.path && tree.root ? assetResolver(doc.path) : null)
  updateTitle()
  updateStatsSoon()
  previewPane.scrollTop = 0
  scheduleRender()
  saveDraftSoon()
  void restoreView(record)
  void reloadNotes()
}

async function openFromTree(handle: FileSystemFileHandle, path: string) {
  if (pdf && path === doc.path) return closePdf() // the note is already loaded under the PDF
  if (path === (pdf ? pdf.path : doc.path)) return
  try {
    await openAny(await handle.getFile(), handle, path)
  } catch (e) {
    toast(t('toast.openFailed', { e: (e as Error).message }))
  }
}

/** Single entry point for opening: PDFs go to the reader, everything else to the editor. */
async function openAny(file: File, handle: FileSystemFileHandle | null, path: string | null) {
  if (isPdf(file.name)) return openPdf(file, handle, path)
  // an already open file switches to its tab; unless it has unsaved changes, it is reread from disk
  const existing = handle ? ((await findTab('md', handle)) as MdTab | null) : null
  if (existing?.dirty) return showTab(existing)
  const text = await file.text()
  closePdf()
  if (existing) {
    existing.path = path
    return loadDoc(existing, text)
  }
  // the welcome page or an empty untitled note is replaced rather than kept in a tab of its own
  let tab: MdTab
  if (!doc.handle && !doc.dirty && tabs.includes(doc)) {
    tab = doc
    Object.assign(tab, { name: file.name, handle, path })
    persistTabs()
  } else {
    tab = newMdTab(file.name, handle, path)
    insertTab(tab)
  }
  loadDoc(tab, text)
}

/** The file's path inside the open folder, if it is in there. */
async function pathInFolder(handle: FileSystemFileHandle): Promise<string | null> {
  const parts = tree.root ? await tree.root.resolve(handle) : null
  return parts ? parts.join('/') : null
}

async function openFileDialog() {
  try {
    const f = await openFile()
    if (!f) return
    const path = f.handle ? await pathInFolder(f.handle) : null
    await nav.jump(() => openAny(f.file, f.handle, path))
  } catch (e) {
    toast(t('toast.openFailed', { e: (e as Error).message }))
  }
}

async function save(as = false) {
  if (pdf) return
  const text = editor.getValue()
  try {
    if (!as && doc.handle) {
      if (!(await writeFile(doc.handle, text))) return toast(t('toast.noWrite'))
    } else {
      const r = await saveFileAs(doc.name, text)
      if (!r) return
      if (r !== 'downloaded') {
        doc.handle = r
        doc.name = r.name
        doc.path = await pathInFolder(r)
        if (doc.path && !tree.has(doc.path) && tree.root) await tree.load(tree.root)
        tree.setActive(doc.path)
        persistTabs()
        // the position now belongs to the new file
        viewKey = await viewKeyFor(r, doc.path, doc.name)
        saveViewNow()
        void recentAdd({ name: doc.name, kind: 'md', handle: r, where: doc.path, posKey: viewKey })
      }
    }
    doc.dirty = false
    updateTitle()
    saveDraftNow()
    toast(t('toast.saved'))
  } catch (e) {
    toast(t('toast.saveFailed', { e: (e as Error).message }))
  }
}

function newDoc() {
  const tab = newMdTab('untitled.md')
  insertTab(tab)
  closePdf()
  loadDoc(tab, '')
}

// --- PDF -----------------------------------------------------------------------

const pdfPane = $('pdf-pane')
const pdfSide = $('pdf-side')
let readerPromise: Promise<PdfReader> | null = null

/** pdf.js (~1 MB) is loaded only when a PDF is opened for the first time. */
function getReader() {
  readerPromise ??= import('./pdf').then(({ PdfReader }) => {
    const r = new PdfReader({
        container: $<HTMLDivElement>('pdf-container'),
        viewer: $<HTMLDivElement>('pdf-viewer'),
        outline: $('pdf-outline'),
        thumbs: $('pdf-thumbs'),
        page: $<HTMLInputElement>('pdf-page'),
        pageCount: $('pdf-count'),
        scale: $<HTMLSelectElement>('pdf-scale'),
        find: $<HTMLInputElement>('pdf-find'),
        findCount: $('pdf-find-count'),
      })
    r.onNoteClick = (id, near) => notesUI.edit(id, near)
    r.onJump = () => nav.record()
    r.onBack = () => void nav.back()
    r.onForward = () => void nav.forward()
    readerInstance = r
    return r
  })
  return readerPromise
}

function setKind(kind: 'md' | 'pdf') {
  document.body.dataset.kind = kind
  pdfPane.hidden = kind !== 'pdf'
}

function showSide(show: boolean) {
  pdfSide.hidden = !show
  $('pdf-btn-side').classList.toggle('on', show)
  if (show && pdfSide.dataset.tab === 'thumbs') readerPromise?.then((r) => r.revealThumb())
}

function setPdfTab(tab: string) {
  pdfSide.dataset.tab = tab
  for (const b of pdfSide.querySelectorAll<HTMLElement>('.pdf-tabs button')) b.classList.toggle('on', b.dataset.tab === tab)
  if (tab === 'thumbs') readerPromise?.then((r) => r.revealThumb())
}

async function openPdf(file: File, handle: FileSystemFileHandle | null, path: string | null) {
  if (!pdf) {
    saveViewNow()
    flushNotes()
    lineBeforePdf = topLine() // hidden panes lose their scroll position
  }
  // an already open file switches to its tab instead of opening a second one
  let me = (await findTab('pdf', handle, file)) as PdfDoc | null
  const isNew = !me
  if (me) me.path = path
  else {
    me = { kind: 'pdf', id: crypto.randomUUID(), name: file.name, path, handle, file: handle ? undefined : file }
    insertTab(me)
  }
  if (pdf === me) return
  pdf = me
  setKind('pdf')
  tree.setActive(path)
  updateTitle()
  $('pdf-loading').hidden = false
  try {
    const reader = await getReader()
    await reader.open(await file.arrayBuffer())
    if (pdf !== me) return
    // the Outline tab is only worth opening if the file has one
    const tab = store.get('pdfTab') ?? (reader.hasOutline ? 'outline' : 'thumbs')
    setPdfTab(tab === 'outline' && !reader.hasOutline ? 'thumbs' : tab)
    showSide(store.get('pdfSide') !== '0')
    // without a handle (fallback open) the PDF cannot be reopened after a reload
    if (handle) {
      kvSet('lastPdf', { name: me.name, path: me.path, handle })
      void recentAdd({ name: file.name, kind: 'pdf', handle, where: path, posKey: reader.positionKey })
    }
    else kvDel('lastPdf')
    void reloadNotes()
  } catch (e) {
    if (pdf !== me) return
    closePdf()
    if (isNew) {
      tabs.splice(tabs.indexOf(me), 1)
      persistTabs()
      renderTabs()
    }
    toast(t('toast.pdfFailed', { e: (e as Error).message }))
  } finally {
    if (pdf === me) $('pdf-loading').hidden = true
  }
}

/** Hide the PDF and show the note; the PDF stays open in its tab. */
function closePdf() {
  if (!pdf) return
  pdf = null
  readerPromise?.then((r) => r.close())
  kvDel('lastPdf')
  setKind('md')
  tree.setActive(doc.path)
  updateTitle()
  editor.view.requestMeasure()
  if (previewStale) scheduleRender()
  restoreLine(lineBeforePdf)
  void reloadNotes()
}

$('pdf-close').onclick = () => pdf && closeTab(pdf)
$('pdf-zoom-in').onclick = () => getReader().then((r) => r.zoomIn())
$('pdf-zoom-out').onclick = () => getReader().then((r) => r.zoomOut())
$('pdf-find-next').onclick = () => getReader().then((r) => r.search(false, true))
$('pdf-find-prev').onclick = () => getReader().then((r) => r.search(true, true))
$('pdf-btn-side').onclick = () => {
  const show = !!pdfSide.hidden
  showSide(show)
  store.set('pdfSide', show ? '1' : '0')
}
pdfSide.querySelector<HTMLElement>('.pdf-tabs')!.onclick = (e) => {
  const tab = (e.target as HTMLElement).dataset.tab
  if (!tab) return
  setPdfTab(tab)
  store.set('pdfTab', tab)
}
$('pdf-invert').onclick = () => {
  const on = pdfPane.classList.toggle('invert')
  store.set('pdfInvert', on ? '1' : '0')
}

// --- Notes on text ------------------------------------------------------------
// Stored in <file>.notes.json next to the document (if a folder is open), otherwise in the browser.

let readerInstance: PdfReader | null = null
let notesTarget: NotesTarget | null = null
let notesSeq = 0
const orphans = new Set<string>() // notes whose passage is not found in the text
const previewNoteRanges = new Map<string, Range>()
const supportsHighlights = typeof Highlight !== 'undefined' && 'highlights' in CSS
const isMdNote = (n: Note): n is Note & { anchor: MdAnchor } => n.anchor.kind === 'md'
const isPdfNote = (n: Note): n is Note & { anchor: PdfAnchor } => n.anchor.kind === 'pdf'

const notesUI = new NotesUI({
  reveal: revealNote,
  locate(n) {
    if (n.anchor.kind === 'pdf') return { label: t('notes.page', { n: n.anchor.page }), order: n.anchor.page + (n.anchor.rects[0]?.y ?? 0) }
    const r = editor.noteRanges().find((x) => x.id === n.id)
    const line = r ? editor.view.state.doc.lineAt(r.from).number - 1 : n.anchor.line
    return { label: t('notes.line', { n: line + 1 }), order: r ? r.from : 1e12 + n.anchor.line }
  },
  isOrphan: (n) => orphans.has(n.id),
  changed() {
    syncMdAnchors()
    applyNotes(true)
    void persistNotes(true)
  },
})

async function parentDir(path: string): Promise<FileSystemDirectoryHandle | null> {
  let dir = tree.root
  if (!dir) return null
  try {
    for (const seg of path.split('/').slice(0, -1)) dir = await dir.getDirectoryHandle(seg)
    return dir
  } catch {
    return null
  }
}

/** Load the notes of the shown document (PDF or markdown). */
async function reloadNotes() {
  const seq = ++notesSeq
  const cur = pdf
  let target: NotesTarget
  if (cur) {
    const reader = await getReader()
    target = { dir: cur.path ? await parentDir(cur.path) : null, fileName: cur.name, fallbackKey: `notes:pdf:${reader.docKey}` }
  } else {
    const key = await viewKeyFor(doc.handle, doc.path, doc.name)
    target = { dir: doc.path ? await parentDir(doc.path) : null, fileName: doc.name, fallbackKey: key.replace(/^view:/, 'notes:') }
  }
  const list = await loadNotes(target)
  if (seq !== notesSeq) return // another document was opened while we were reading
  notesTarget = target
  notesUI.set(
    list,
    target.dir
      ? t('notes.whereFile', { file: sidecarName(target.fileName) })
      : t('notes.whereBrowser'),
  )
  applyNotes(true)
}

/** resolve: find the notes' passages in the text again (after loading or a change to the list). */
function applyNotes(resolve: boolean) {
  const list = notesUI.notes
  if (pdf) {
    orphans.clear()
    readerInstance?.setNotes(list.filter(isPdfNote).map((n) => ({ id: n.id, title: n.text, rects: n.anchor.rects })))
  } else if (resolve) {
    const md = list.filter(isMdNote)
    const found = resolveInSource(editor.getValue(), md.map((n) => n.anchor))
    orphans.clear()
    const ranges: NoteRange[] = []
    md.forEach((n, i) => {
      const r = found[i]
      if (r) ranges.push({ id: n.id, from: r.from, to: r.to, title: n.text })
      else orphans.add(n.id)
    })
    editor.setNoteRanges(ranges)
    highlightPreview()
  }
  notesUI.render()
}

/** Preview highlighting via the CSS Custom Highlight API: the DOM is untouched, so preview patches don't interfere. */
function highlightPreview() {
  previewNoteRanges.clear()
  if (!supportsHighlights) return
  const live = pdf ? [] : editor.noteRanges()
  if (!live.length) return void CSS.highlights.delete('note')
  const idx = previewIndex(previewEl)
  const st = editor.view.state
  for (const r of live) {
    // search by the passage's current text from the editor
    const range = idx.find({
      kind: 'md',
      line: st.doc.lineAt(r.from).number - 1,
      quote: st.sliceDoc(r.from, r.to),
      prefix: st.sliceDoc(Math.max(0, r.from - 60), r.from),
      suffix: st.sliceDoc(r.to, r.to + 60),
    })
    if (range) previewNoteRanges.set(r.id, range)
  }
  CSS.highlights.set('note', new Highlight(...previewNoteRanges.values()))
}

/** Copy note positions shifted by edits into their anchors. Returns true if anything changed. */
function syncMdAnchors(): boolean {
  if (pdf) return false
  const st = editor.view.state
  const live = new Map(editor.noteRanges().map((r) => [r.id, r]))
  let changed = false
  for (const n of notesUI.notes) {
    if (!isMdNote(n)) continue
    const r = live.get(n.id)
    if (!r) {
      orphans.add(n.id) // the whole passage was deleted; leave the anchor as is
      continue
    }
    const quote = st.sliceDoc(r.from, r.to)
    const line = st.doc.lineAt(r.from).number - 1
    if (quote === n.anchor.quote && line === n.anchor.line) continue
    n.anchor = { kind: 'md', line, quote, prefix: st.sliceDoc(Math.max(0, r.from - 60), r.from), suffix: st.sliceDoc(r.to, r.to + 60) }
    changed = true
  }
  return changed
}

let notesTimer = 0
function notesSyncSoon() {
  if (!notesUI.notes.length) return
  clearTimeout(notesTimer)
  notesTimer = setTimeout(flushNotes, 1500)
}
function flushNotes() {
  clearTimeout(notesTimer)
  if (!notesUI.notes.length || pdf) return
  if (syncMdAnchors()) void persistNotes(false)
  notesUI.render()
}

async function persistNotes(interactive: boolean) {
  const target = notesTarget
  if (!target) return
  try {
    const where = await saveNotes(target, notesUI.notes, interactive)
    if (where === 'browser' && target.dir) toast(t('toast.notesNoFolder'))
  } catch (e) {
    toast(t('toast.notesSaveFailed', { e: (e as Error).message }))
  }
}

function revealNote(n: Note) {
  nav.record()
  if (n.anchor.kind === 'pdf') return readerInstance?.revealNote(n.id, n.anchor.rects)
  const r = editor.noteRanges().find((x) => x.id === n.id)
  if (!r) return toast(t('toast.noteNotFound'))
  if (mode === 'preview') sync.scrollPreviewToLine(Math.max(0, editor.view.state.doc.lineAt(r.from).number - 4))
  else editor.reveal(r.from, r.to) // in Split the preview follows via synced scrolling
  const range = previewNoteRanges.get(n.id)
  if (range && supportsHighlights) {
    CSS.highlights.set('note-active', new Highlight(range))
    setTimeout(() => CSS.highlights.delete('note-active'), 1600)
  }
}

/** The current selection: in the PDF, the preview or the editor. */
function currentSelection(): { anchor: Anchor; rect: DOMRect } | null {
  if (pdf) return readerInstance?.selection() ?? null
  const inPreview = previewSelection(previewEl)
  if (inPreview) return inPreview
  const v = editor.view
  const sel = v.state.selection.main
  if (mode === 'preview' || sel.empty || !v.hasFocus) return null
  const a = v.coordsAtPos(sel.from)
  const b = v.coordsAtPos(sel.to)
  if (!a || !b) return null
  const st = v.state
  return {
    anchor: {
      kind: 'md',
      line: st.doc.lineAt(sel.from).number - 1,
      quote: st.sliceDoc(sel.from, sel.to),
      prefix: st.sliceDoc(Math.max(0, sel.from - 60), sel.from),
      suffix: st.sliceDoc(sel.to, sel.to + 60),
    },
    rect: new DOMRect(Math.min(a.left, b.left), Math.min(a.top, b.top), Math.abs(b.right - a.left), Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top)),
  }
}

function addFromSelection() {
  const s = currentSelection()
  if (!s) return toast(t('toast.selectFirst'))
  addBtn.hidden = true
  notesUI.create(s.anchor, s.rect)
}

// the «＋ Note» button next to the selection
const addBtn = $('note-add')
let addFrame = 0
function scheduleAddButton() {
  cancelAnimationFrame(addFrame)
  addFrame = requestAnimationFrame(updateAddButton)
}
function updateAddButton() {
  const s = notesUI.isEditing ? null : currentSelection()
  if (!s) return void (addBtn.hidden = true)
  addBtn.hidden = false
  const w = addBtn.offsetWidth
  const left = Math.max(8, Math.min(s.rect.right - w / 2, innerWidth - w - 8))
  const top = s.rect.bottom + 44 < innerHeight ? s.rect.bottom + 8 : Math.max(8, s.rect.top - 40)
  addBtn.style.left = `${left}px`
  addBtn.style.top = `${top}px`
}
document.addEventListener('selectionchange', scheduleAddButton)
document.addEventListener('scroll', scheduleAddButton, { capture: true, passive: true })
// pointerdown + preventDefault: otherwise clicking the button would clear the selection
addBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  addFromSelection()
})

// clicking a highlighted passage in the preview opens its note
previewEl.addEventListener('click', (e) => {
  if (!previewNoteRanges.size || (e.target as Element).closest('a') || !getSelection()?.isCollapsed) return
  const p = caretAt(e.clientX, e.clientY)
  if (!p) return
  for (const [id, r] of previewNoteRanges) {
    try {
      if (r.isPointInRange(p.node, p.offset)) return notesUI.edit(id, r.getBoundingClientRect())
    } catch {
      // node from another document or already removed
    }
  }
})

const notesPanel = $('notes-panel')
function showNotesPanel(show: boolean) {
  notesPanel.hidden = !show
  $('btn-notes').classList.toggle('on', show)
  store.set('notesPanel', show ? '1' : '0')
}
$('btn-notes').onclick = () => showNotesPanel(!!notesPanel.hidden)
$('notes-close').onclick = () => showNotesPanel(false)

// --- Exporting notes to Markdown ---

const exportMenu = $('notes-export-menu')
$('notes-export').onclick = () => {
  if (!notesUI.notes.length) return toast(t('toast.noNotes'))
  exportMenu.hidden = !exportMenu.hidden
}
document.addEventListener('pointerdown', (e) => {
  if (!exportMenu.hidden && !$('notes-export-wrap').contains(e.target as Node)) exportMenu.hidden = true
})
exportMenu.onclick = async (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-export]')?.dataset.export
  if (!action) return
  exportMenu.hidden = true
  flushNotes() // positions after the latest edits
  const docName = pdf ? pdf.name : doc.name
  const md = notesUI.toMarkdown(docName)
  const fileName = `${docName.replace(/\.(md|markdown|mdown|mkd)$/i, '')}.notes.md`
  try {
    if (action === 'copy') {
      await navigator.clipboard.writeText(md)
      toast(t('toast.notesCopied'))
    } else if (action === 'file') {
      const r = await saveFileAs(fileName, md)
      if (r) toast(r === 'downloaded' ? t('toast.downloaded', { name: fileName }) : t('toast.savedTo', { name: r.name }))
    } else if (action === 'open') {
      // a new unsaved document in its own tab: it can be extended and saved with Ctrl+S
      const tab = newMdTab(fileName)
      tab.dirty = true
      insertTab(tab)
      closePdf()
      loadDoc(tab, md, 0, false)
    }
  } catch (err) {
    toast(t('toast.exportFailed', { e: (err as Error).message }))
  }
}

// --- Folder -------------------------------------------------------------------

const folderName = $('folder-name')
const restoreBtn = $('btn-restore')

async function openFolder(dir: FileSystemDirectoryHandle) {
  for (const url of assetCache.values()) url.then((u) => u && URL.revokeObjectURL(u))
  assetCache.clear()
  restoreBtn.hidden = true
  folderName.textContent = dir.name
  setSidebar(true)
  kvSet('dir', dir)
  await tree.load(dir)
  // the current documents may be inside the new folder
  for (const tab of tabs) tab.path = tab.handle ? await pathInFolder(tab.handle) : null
  persistTabs()
  tree.setActive(pdf ? pdf.path : doc.path)
  preview.setAssetResolver(doc.path ? assetResolver(doc.path) : null)
  updateTitle()
  scheduleRender()
  void reloadNotes() // notes can now be stored in a file next to the document
}

async function openFolderDialog() {
  if (!canPickDirectory) return toast(t('toast.folderUnsupported'))
  try {
    const dir = await pickDirectory()
    if (dir) await openFolder(dir)
  } catch (e) {
    toast(t('toast.folderFailed', { e: (e as Error).message }))
  }
}

// --- Layout -------------------------------------------------------------------

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v)
    } catch {}
  },
}

function setMode(m: string) {
  // the line visible now must stay at the top in the new mode too
  const line = viewReady && !pdf && m !== mode ? topLine() : null
  mode = m
  app.dataset.mode = m
  for (const b of document.querySelectorAll<HTMLElement>('#mode-switch button')) b.classList.toggle('on', b.dataset.mode === m)
  store.set('mode', m)
  editor.view.requestMeasure()
  if (m !== 'editor' && previewStale) doRender()
  if (m === 'editor') editor.view.focus()
  if (line !== null) restoreLine(line)
}

function setSidebar(show: boolean) {
  sidebar.hidden = !show
  store.set('sidebar', show ? '1' : '0')
}

function setSplit(ratio: number) {
  app.style.setProperty('--split', String(ratio))
}

const divider = $('divider')
divider.addEventListener('pointerdown', (e) => {
  divider.setPointerCapture(e.pointerId)
  document.body.classList.add('resizing')
  const move = (ev: PointerEvent) => {
    const left = editorPane.getBoundingClientRect().left
    const right = app.getBoundingClientRect().right
    setSplit(Math.min(0.85, Math.max(0.15, (ev.clientX - left) / (right - left))))
  }
  const up = () => {
    divider.removeEventListener('pointermove', move)
    document.body.classList.remove('resizing')
    store.set('split', app.style.getPropertyValue('--split'))
  }
  divider.addEventListener('pointermove', move)
  divider.addEventListener('pointerup', up, { once: true })
})
divider.addEventListener('dblclick', () => {
  setSplit(0.5)
  store.set('split', '0.5')
})

// --- Events -------------------------------------------------------------------

$('btn-new').onclick = newDoc
$('btn-open').onclick = openFileDialog
$('btn-folder').onclick = openFolderDialog
$('btn-save').onclick = () => save(false)
$('btn-sidebar').onclick = () => setSidebar(!!sidebar.hidden)
$('mode-switch').onclick = (e) => {
  const m = (e.target as HTMLElement).dataset.mode
  if (m) setMode(m)
}
initTheme($('btn-theme'))

// interface language: the button shows the current one and switches to the next
const langBtn = $('btn-lang')
langBtn.textContent = lang.toUpperCase()
langBtn.onclick = () => {
  setLang(LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length])
  // the draft, position and notes are saved on beforeunload and restored after the reload
  location.reload()
}
zoomBtn.onclick = () => changeZoom(1)
previewPane.addEventListener('scroll', saveViewSoon, { passive: true })

// Ctrl+wheel and touchpad pinch: smooth note text zoom (the PDF reader has its own handler)
let wheelAnchor: number | null = null
const wheelZoom = smoothWheelZoom({
  min: ZOOM_MIN,
  max: ZOOM_MAX,
  start() {
    wheelAnchor = viewReady ? topLine() : null
    return zoom
  },
  apply: (z) => changeZoom(z, wheelAnchor ?? undefined),
})
app.addEventListener(
  'wheel',
  (e) => {
    if (pdf || !(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    wheelZoom(e)
  },
  { passive: false },
)

// --- Preview text width ---

const DEFAULT_WIDTH = 1200
const widthBtn = $('btn-width')
const widthPop = $('width-pop')
const widthRange = $<HTMLInputElement>('width-range')
const widthFull = $<HTMLInputElement>('width-full')
const widthVal = $('width-val')

/** 0 means the full window width. */
function setReadWidth(px: number) {
  const full = px === 0
  app.style.setProperty('--read-width', full ? 'none' : `${px}px`)
  widthFull.checked = full
  widthRange.disabled = full
  if (!full) widthRange.value = String(px)
  widthVal.textContent = full ? t('width.fullValue') : `${px} px`
  widthBtn.title = t('width.titleValue', { v: widthVal.textContent })
  store.set('readWidth', String(px))
}

function toggleWidthPop(show = !!widthPop.hidden) {
  widthPop.hidden = !show
  widthBtn.classList.toggle('on', show)
}

widthBtn.onclick = () => toggleWidthPop()
widthRange.oninput = () => setReadWidth(+widthRange.value)
widthRange.ondblclick = () => setReadWidth(DEFAULT_WIDTH)
widthFull.onchange = () => setReadWidth(widthFull.checked ? 0 : +widthRange.value)
document.addEventListener('pointerdown', (e) => {
  if (!widthPop.hidden && !$('width-ctl').contains(e.target as Node)) toggleWidthPop(false)
})

/** Keyboard width step: Alt+[ narrower, Alt+] wider. */
function stepReadWidth(dir: -1 | 1) {
  const cur = widthFull.checked ? +widthRange.max : +widthRange.value
  const next = Math.min(+widthRange.max, Math.max(+widthRange.min, cur + dir * 100))
  setReadWidth(next)
}

/** PDF reader keys. Returns true if the event was handled. */
function handlePdfKey(e: KeyboardEvent, mod: boolean, k: string): boolean {
  const run = (fn: (r: PdfReader) => void) => {
    e.preventDefault()
    getReader().then(fn)
    return true
  }
  if (mod && !e.altKey && k === 'f') return run((r) => r.focusFind())
  if (mod && !e.altKey && (e.code === 'Equal' || e.code === 'NumpadAdd')) return run((r) => r.zoomIn())
  if (mod && !e.altKey && (e.code === 'Minus' || e.code === 'NumpadSubtract')) return run((r) => r.zoomOut())
  if (mod && !e.altKey && (e.code === 'Digit0' || e.code === 'Numpad0')) return run((r) => r.zoomReset())
  // nothing to save, and editor modes don't apply to PDFs
  if ((mod && !e.altKey && k === 's') || (e.altKey && !mod && /^Digit[123]$/.test(e.code))) {
    e.preventDefault()
    return true
  }
  return false
}

window.addEventListener(
  'keydown',
  (e) => {
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    // Alt+Left / Alt+Right / Alt+Home: history, as in browsers and VS Code (also over the editor's own Alt+arrows)
    if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home')) {
      e.preventDefault()
      e.stopPropagation()
      void (e.key === 'ArrowLeft' ? nav.back() : e.key === 'ArrowRight' ? nav.forward() : nav.home())
      return
    }
    if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyN') {
      e.preventDefault()
      return addFromSelection()
    }
    if (pdf && handlePdfKey(e, mod, k)) return
    if (mod && !e.altKey && (e.code === 'Equal' || e.code === 'NumpadAdd')) {
      e.preventDefault()
      stepZoom(1)
    } else if (mod && !e.altKey && (e.code === 'Minus' || e.code === 'NumpadSubtract')) {
      e.preventDefault()
      stepZoom(-1)
    } else if (mod && !e.altKey && (e.code === 'Digit0' || e.code === 'Numpad0')) {
      e.preventDefault()
      changeZoom(1)
    } else if (mod && !e.altKey && k === 's') {
      e.preventDefault()
      save(e.shiftKey)
    } else if (mod && !e.altKey && !e.shiftKey && k === 'o') {
      e.preventDefault()
      openFileDialog()
    } else if (mod && e.key === '\\') {
      e.preventDefault()
      setSidebar(!!sidebar.hidden)
    } else if (e.altKey && !mod && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
      e.preventDefault()
      stepReadWidth(e.code === 'BracketLeft' ? -1 : 1)
    } else if (e.key === 'Escape' && !widthPop.hidden) {
      toggleWidthPop(false)
    } else if (e.altKey && !mod && !e.shiftKey && /^Digit[123]$/.test(e.code)) {
      e.preventDefault()
      setMode(['editor', 'split', 'preview'][+e.code.slice(5) - 1])
    }
  },
  true,
)

// links: "#heading" in this note, other files in the folder, "file.md#heading", "file.pdf#page=N"
previewEl.addEventListener('click', (e) => {
  const a = (e.target as Element).closest('a')
  const href = a?.getAttribute('href')
  if (!href || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return
  e.preventDefault()
  void followLink(href)
})

async function followLink(href: string) {
  const at = href.indexOf('#')
  const file = at < 0 ? href : href.slice(0, at)
  let hash = ''
  try {
    hash = at < 0 ? '' : decodeURIComponent(href.slice(at + 1))
  } catch {
    hash = href.slice(at + 1)
  }
  if (!file) return goToHeading(hash)
  const p = doc.path && tree.root ? resolvePath(doc.path, file) : null
  const handle = p ? tree.fileHandle(p) : null
  if (!p || !handle) return toast(t('toast.linkOutside'))
  if (p === doc.path) return goToHeading(hash)
  const page = /^page=(\d+)$/i.exec(hash)?.[1]
  await nav.jump(async () => {
    navSlug = hash && !isPdf(p) ? hash.toLowerCase() : null
    await openFromTree(handle, p)
    if (page && pdf?.path === p) (await getReader()).jumpTo({ page: +page })
    if (doc.path !== p) navSlug = null // the file did not open
  })
}

/** Scroll to a heading of the shown note, remembering where we were. */
function goToHeading(slug: string) {
  if (!slug) return
  const line = preview.lineOfSlug(slug.toLowerCase())
  if (line === null) return toast(t('nav.noHeading', { name: slug }))
  if (Math.abs(topLine() - line) >= 1) nav.record()
  restoreLine(line)
}

// --- Back / Forward / Home -----------------------------------------------------

/** The place on screen, for the history. The empty note under the PDFs has no tab to return to. */
function currentLoc(): Loc | null {
  if (pdf) {
    const p = readerInstance?.position()
    return p ? { tabId: pdf.id, kind: 'pdf', name: pdf.name, path: pdf.path, handle: pdf.handle, page: p.page, frac: p.frac } : null
  }
  if (!viewReady || !tabs.includes(doc)) return null
  return { tabId: doc.id, kind: 'md', name: doc.name, path: doc.path, handle: doc.handle, line: pendingLine ?? topLine() }
}

const sameFile = async (a: FileSystemFileHandle | null, b: FileSystemFileHandle | null) => !!a && !!b && (await a.isSameEntry(b))

async function goLoc(loc: Loc): Promise<boolean> {
  let tab: Tab | null = tabs.find((x) => x.id === loc.tabId) ?? (loc.handle ? await findTab(loc.kind, loc.handle) : null)
  if (tab && tab.kind !== loc.kind) tab = null
  try {
    if (loc.kind === 'md') {
      const line = loc.line ?? 0
      if (tab && tab === doc) {
        closePdf()
        restoreLine(line)
        return true
      }
      navLine = line
      if (tab) await showTab(tab)
      else if (loc.handle && (await ensurePermission(loc.handle, 'read'))) await openAny(await loc.handle.getFile(), loc.handle, loc.path)
      else return false
      return !pdf && (doc === tab || (await sameFile(doc.handle, loc.handle)))
    }
    if (tab) await showTab(tab)
    else if (loc.handle && (await ensurePermission(loc.handle, 'read'))) await openPdf(await loc.handle.getFile(), loc.handle, loc.path)
    else return false
    if (!pdf || (pdf !== tab && !(await sameFile(pdf.handle, loc.handle)))) return false
    readerInstance?.jumpTo({ page: loc.page ?? 1, frac: loc.frac })
    return true
  } catch (err) {
    if ((err as DOMException).name === 'NotFoundError') {
      toast(t('recent.missing', { name: loc.name }))
      if (loc.handle) void recentRemove(loc.handle)
    } else {
      toast(t('toast.openFailed', { e: (err as Error).message }))
    }
    return false
  } finally {
    navLine = null
  }
}

function describeLoc(loc: Loc) {
  return loc.kind === 'pdf'
    ? t('nav.wherePage', { name: loc.name, n: loc.page ?? 1 })
    : t('nav.whereLine', { name: loc.name, n: Math.floor(loc.line ?? 0) + 1 })
}

const navButtons = [
  ['btn-back', 'back'],
  ['btn-forward', 'forward'],
  ['btn-home', 'home'],
] as const

function updateNav() {
  for (const [id, dir] of navButtons) {
    const b = $<HTMLButtonElement>(id)
    const to = nav.peek(dir)
    b.disabled = dir === 'forward' ? !nav.canForward : !nav.canBack
    b.title = t(`nav.${dir}.title`) + (to ? `\n${describeLoc(to)}` : '')
  }
}

const nav = new Nav({ current: currentLoc, go: goLoc, changed: updateNav })
$('btn-back').onclick = () => void nav.back()
$('btn-forward').onclick = () => void nav.forward()
$('btn-home').onclick = () => void nav.home()
// the side buttons of the mouse, as in a browser
window.addEventListener('mousedown', (e) => {
  if (e.button === 3 || e.button === 4) e.preventDefault()
})
window.addEventListener('mouseup', (e) => {
  if (e.button !== 3 && e.button !== 4) return
  e.preventDefault()
  void (e.button === 3 ? nav.back() : nav.forward())
})

// drag & drop of a file or folder
const dropzone = $('dropzone')
let dragDepth = 0
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return
  dragDepth++
  dropzone.hidden = false
})
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0
    dropzone.hidden = true
  }
})
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault()
})
window.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  dragDepth = 0
  dropzone.hidden = true
  const item = [...(e.dataTransfer?.items ?? [])].find((i) => i.kind === 'file')
  if (!item) return
  // both calls must be synchronous inside the drop handler
  type WithHandle = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }
  const handlePromise = (item as WithHandle).getAsFileSystemHandle?.()
  const file = item.getAsFile()
  try {
    const handle = await handlePromise
    if (handle?.kind === 'directory') return void (await openFolder(handle as FileSystemDirectoryHandle))
    if (handle) {
      const fh = handle as FileSystemFileHandle
      const [f, path] = [await fh.getFile(), await pathInFolder(fh)]
      await nav.jump(() => openAny(f, fh, path))
    } else if (file) {
      await nav.jump(() => openAny(file, null, null))
    }
  } catch (e) {
    toast(t('toast.openFailed', { e: (e as Error).message }))
  }
})

window.addEventListener('beforeunload', (e) => {
  saveDraftNow()
  saveViewNow()
  flushNotes()
  // the text is safe in the draft, but the file on disk would stay outdated
  if (tabs.some((tab) => tab.kind === 'md' && tab.dirty && tab.handle)) e.preventDefault()
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    saveDraftNow()
    saveViewNow()
  }
})

// --- History of opened files -------------------------------------------------

const recentPop = $('recent-pop')
const recentListEl = $('recent-list')

async function progressLabel(e: RecentEntry): Promise<string> {
  if (!e.posKey) return ''
  if (e.kind === 'pdf') {
    const p = await kvGet<{ page: number; pages?: number }>(e.posKey)
    if (!p) return ''
    return p.pages ? t('recent.pageOf', { n: p.page, total: p.pages }) : t('recent.page', { n: p.page })
  }
  const v = await kvGet<ViewState>(e.posKey)
  if (!v) return ''
  const n = Math.floor(v.line) + 1
  return v.lines ? t('recent.lineOf', { n: Math.min(n, v.lines), total: v.lines }) : t('notes.line', { n })
}

async function renderRecent() {
  const list = await recentList()
  const labels = await Promise.all(list.map(progressLabel))
  recentListEl.textContent = ''
  $('recent-clear').hidden = !list.length
  if (!list.length) {
    const p = document.createElement('p')
    p.className = 'recent-empty'
    p.textContent = t('recent.empty')
    recentListEl.appendChild(p)
    return
  }
  list.forEach((e, i) => {
    const row = document.createElement('div')
    row.className = 'recent-item'
    const open = document.createElement('button')
    open.className = 'recent-open'
    open.title = e.where ?? e.name
    const name = document.createElement('span')
    name.className = 'recent-name'
    name.textContent = e.name
    if (e.kind === 'pdf') {
      const badge = document.createElement('span')
      badge.className = 'recent-badge'
      badge.textContent = 'PDF'
      name.append(' ', badge)
    }
    const meta = document.createElement('span')
    meta.className = 'recent-meta'
    meta.textContent = [labels[i], fmtDate(e.opened)].filter(Boolean).join(' · ')
    open.append(name, meta)
    open.onclick = () => void openRecent(e)
    const del = document.createElement('button')
    del.className = 'recent-del icon'
    del.textContent = '✕'
    del.title = t('recent.remove')
    del.onclick = async () => {
      await recentRemove(e.handle)
      await renderRecent()
    }
    row.append(open, del)
    recentListEl.appendChild(row)
  })
}

/** Reopen a file from the history; the click lets the browser ask for permission again. */
async function openRecent(e: RecentEntry) {
  toggleRecent(false)
  try {
    if (!(await ensurePermission(e.handle, 'read'))) return
    const file = await e.handle.getFile()
    const path = await pathInFolder(e.handle)
    await nav.jump(() => openAny(file, e.handle, path))
  } catch (err) {
    if ((err as DOMException).name === 'NotFoundError') {
      toast(t('recent.missing', { name: e.name }))
      await recentRemove(e.handle)
    } else {
      toast(t('toast.openFailed', { e: (err as Error).message }))
    }
  }
}

function toggleRecent(show = !!recentPop.hidden) {
  recentPop.hidden = !show
  $('btn-recent').classList.toggle('on', show)
  if (show) void renderRecent()
}

$('btn-recent').onclick = () => toggleRecent()
$('recent-clear').onclick = async () => {
  await recentClear()
  await renderRecent()
}
document.addEventListener('pointerdown', (e) => {
  if (!recentPop.hidden && !$('recent-ctl').contains(e.target as Node)) toggleRecent(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !recentPop.hidden) toggleRecent(false)
})

// --- Installing as an app and opening files from the system -------------------

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

// The Install button is always visible while the editor runs in a tab rather than as an installed app.
// Chromium sends beforeinstallprompt only after some interaction with the page,
// so until then the button explains how to install from the browser menu.
type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let installPrompt: InstallPrompt | null = null
const installBtn = $('btn-install')
const standalone = matchMedia('(display-mode: standalone)').matches
installBtn.hidden = standalone || !('serviceWorker' in navigator)
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installPrompt = e as InstallPrompt
  installBtn.hidden = false
})
window.addEventListener('appinstalled', () => {
  installBtn.hidden = true
  toast(t('toast.installed'))
})
installBtn.onclick = async () => {
  if (installPrompt) {
    await installPrompt.prompt()
    installPrompt = null
    return
  }
  alert(t('install.howto'))
}

interface LaunchParams {
  files: FileSystemHandle[]
}
/** A file the app was opened with from the file manager (File Handling API). */
function handleLaunches() {
  const queue = (window as unknown as { launchQueue?: { setConsumer(cb: (p: LaunchParams) => void): void } }).launchQueue
  queue?.setConsumer(async ({ files }) => {
    const h = files?.find((f): f is FileSystemFileHandle => f.kind === 'file')
    if (!h) return
    try {
      const [f, path] = [await h.getFile(), await pathInFolder(h)]
      await nav.jump(() => openAny(f, h, path))
    } catch (e) {
      toast(t('toast.openFailed', { e: (e as Error).message }))
    }
  })
}

// --- Startup ------------------------------------------------------------------

async function init() {
  const split = parseFloat(store.get('split') ?? '')
  if (split > 0 && split < 1) setSplit(split)
  const savedWidth = parseInt(store.get('readWidth') ?? '', 10)
  setReadWidth(savedWidth === 0 || savedWidth >= 500 ? savedWidth : DEFAULT_WIDTH)
  setMode(store.get('mode') ?? 'split')
  setSidebar(store.get('sidebar') === '1')
  showNotesPanel(store.get('notesPanel') === '1')
  if (!canPickDirectory) $('btn-folder').hidden = true
  if (store.get('pdfInvert') === '0') pdfPane.classList.remove('invert')
  setKind('md')

  type SavedTab = Pick<Tab, 'kind' | 'id' | 'name' | 'path' | 'handle'>
  const [savedTabs, activeMd, last, dir] = await Promise.all([
    kvGet<SavedTab[]>('tabs'),
    kvGet<string>('activeMd'),
    kvGet<{ name: string; path: string | null; handle: FileSystemFileHandle | null }>('lastPdf'),
    kvGet<FileSystemDirectoryHandle>('dir'),
  ])

  if (dir) {
    folderName.textContent = dir.name
    if (await ensurePermission(dir, 'read', false)) {
      tree.root = dir
      await tree.load(dir)
    } else {
      // the browser requires a user gesture to grant access again
      restoreBtn.hidden = false
      restoreBtn.onclick = async () => {
        if (await ensurePermission(dir, 'read')) await openFolder(dir)
      }
    }
  }

  // the tabs of the previous session
  if (savedTabs) {
    for (const s of savedTabs) tabs.push(s.kind === 'md' ? { ...s, kind: 'md', dirty: false } : { ...s, kind: 'pdf' })
  } else {
    // before tabs there was one draft and, later, a list of PDFs
    const [oldDraft, oldPdfs] = await Promise.all([kvGet<Draft>('draft'), kvGet<{ name: string; path: string | null; handle: FileSystemFileHandle | null }[]>('pdfTabs')])
    if (oldDraft) {
      const tab = newMdTab(oldDraft.name, oldDraft.handle ?? null, oldDraft.path)
      tabs.push(tab)
      await kvSet(`draft:${tab.id}`, oldDraft)
    }
    for (const p of oldPdfs ?? (last?.handle ? [last] : [])) {
      if (p.handle) tabs.push({ kind: 'pdf', id: crypto.randomUUID(), name: p.name, path: p.path, handle: p.handle })
    }
    void kvDel('draft')
    void kvDel('pdfTabs')
  }
  const isMd = (x: Tab): x is MdTab => x.kind === 'md'
  const first = tabs.filter(isMd).find((x) => x.id === activeMd) ?? tabs.find(isMd)
  if (first) {
    const r = await readMdTab(first, false).catch(() => null)
    first.dirty = r?.dirty ?? false
    loadDoc(first, r?.text ?? '', r?.cursor ?? 0, false)
  } else {
    // only PDFs were open: an empty note under them, without a tab; nothing at all: the welcome page
    const onlyPdfs = tabs.length > 0
    const note = newMdTab(onlyPdfs ? 'untitled.md' : 'welcome.md')
    if (!onlyPdfs) tabs.push(note)
    loadDoc(note, onlyPdfs ? '' : WELCOME, 0, false)
  }
  persistTabs()
  viewReady = true
  editor.view.focus()
  // the last shown PDF, if the browser still remembers the read permission;
  // otherwise its tab waits for a click, which lets the browser ask again
  if (last?.handle && (await ensurePermission(last.handle, 'read', false))) {
    try {
      await openPdf(await last.handle.getFile(), last.handle, last.path)
    } catch {
      kvDel('lastPdf')
    }
  }

  // the empty note under the PDFs is on screen when the last PDF could not be reopened: give it a tab
  if (!pdf && !tabs.includes(doc)) {
    tabs.unshift(doc)
    persistTabs()
    renderTabs()
  }

  await nav.load()

  // a file opened from the system is handled last: it takes priority over the draft and the previous PDF
  handleLaunches()
}

init()
