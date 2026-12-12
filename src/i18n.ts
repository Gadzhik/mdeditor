// Interface translations. English is the default; the choice is kept in localStorage.
// Static text in index.html is marked with data-i18n attributes and filled in by applyStatic().

export type Lang = 'en' | 'ru'
export const LANGS: Lang[] = ['en', 'ru']

const en = {
  // toolbar
  'sidebar.title': 'Sidebar (Ctrl+\\)',
  'new': 'New',
  'new.title': 'New document',
  'open': 'Open',
  'open.title': 'Open file (Ctrl+O)',
  'folder': 'Folder',
  'folder.title': 'Open folder',
  'save': 'Save',
  'save.title': 'Save (Ctrl+S), save as (Ctrl+Shift+S)',
  'mode.editor': 'Editor',
  'mode.editor.title': 'Editor only (Alt+1)',
  'mode.split': 'Split',
  'mode.split.title': 'Editor and preview (Alt+2)',
  'mode.preview': 'Read',
  'mode.preview.title': 'Reading mode (Alt+3)',
  'zoom.title': 'Text zoom (Ctrl+= / Ctrl+− / Ctrl+0). Click to reset to 100%',
  'width.title': 'Text width (Alt+[ / Alt+])',
  'width.label': 'Text width',
  'width.full': 'Full width',
  'width.fullValue': 'full width',
  'width.titleValue': 'Text width: {v} (Alt+[ / Alt+])',
  'notes': 'Notes',
  'notes.title': 'Notes on text. Select a passage and press Alt+N to add one',
  'install': 'Install',
  'install.title': 'Install as an app: opens in its own window and can open .md and .pdf files on double-click',
  'theme.title': 'Theme',
  'theme.auto': '◐ Auto',
  'theme.light': '☀ Light',
  'theme.dark': '☾ Dark',
  'lang.title': 'Interface language',
  // sidebar
  'folder.none': 'No folder open',
  'folder.restore': 'Restore access',
  'divider.title': 'Drag to resize',
  'tree.scanning': 'Scanning…',
  'tree.empty': 'No Markdown or PDF files found',
  // pdf
  'pdf.side': 'Panel',
  'pdf.side.title': 'Page thumbnails and outline',
  'pdf.page.title': 'Page number',
  'pdf.zoomOut.title': 'Zoom out (Ctrl+−)',
  'pdf.zoomIn.title': 'Zoom in (Ctrl+=)',
  'pdf.scale.title': 'Zoom',
  'pdf.fitWidth': 'Fit width',
  'pdf.fitPage': 'Whole page',
  'pdf.find': 'Search (Ctrl+F)',
  'pdf.findPrev.title': 'Previous (Shift+Enter)',
  'pdf.findNext.title': 'Next (Enter)',
  'pdf.findNone': 'none',
  'pdf.invert.title': 'Invert pages in dark theme',
  'pdf.close.title': 'Close this PDF tab',
  'pdf.tab.thumbs': 'Pages',
  'pdf.tab.outline': 'Outline',
  'pdf.loading': 'Loading…',
  'pdf.readOnly': 'PDF, read-only',
  'pdf.pageN': 'Page {n}',
  'pdf.noOutline': 'This document has no outline',
  'pdf.password': 'The PDF is password-protected:',
  'pdf.passwordWrong': 'Wrong password. Try again:',
  // notes
  'notes.export': 'Export',
  'notes.export.title': 'Export notes to Markdown',
  'notes.exportFile': 'Save to .md file',
  'notes.exportCopy': 'Copy as Markdown',
  'notes.exportOpen': 'Open in the editor',
  'notes.hide': 'Hide panel',
  'note.add': '＋ Note',
  'note.add.title': 'Add a note to the selection (Alt+N)',
  'note.placeholder': 'Note text (may be left empty to just highlight the passage)',
  'note.delete': 'Delete',
  'note.cancel': 'Cancel',
  'note.save': 'Save',
  'note.edit': 'Edit',
  'notes.empty': 'No notes yet. Select some text and press «＋ Note» or <kbd>Alt+N</kbd>.',
  'notes.orphan': 'passage not found',
  'notes.orphan.title': 'The text this note was attached to has been changed or deleted',
  'notes.orphanExport': '_(passage not found in the text)_',
  'notes.exportHeading': 'Notes: {name}',
  'notes.exportCount': '{count} {word}, exported {date}',
  'notes.deleteConfirm': 'Delete this note?',
  'notes.page': 'p. {n}',
  'notes.line': 'line {n}',
  'notes.whereFile': 'Stored in {file} next to the document',
  'notes.whereBrowser': 'Stored in this browser. Open the folder with the document to keep them in a file next to it',
  // history
  'recent': 'Recent',
  'recent.title': 'Recently opened files',
  'recent.empty': 'No files yet. Files you open appear here, with the place where you stopped reading.',
  'recent.clear': 'Clear history',
  'recent.remove': 'Remove from history',
  'recent.missing': 'File not found, removed from history: {name}',
  'recent.page': 'page {n}',
  'recent.pageOf': 'page {n} of {total}',
  'recent.lineOf': 'line {n} of {total}',
  'tabs.closeDirty': '"{name}" has unsaved changes. Close the tab anyway?',
  'tabs.close': 'Close tab (middle click)',
  'nav.back.title': 'Back (Alt+←, mouse back button)',
  'nav.forward.title': 'Forward (Alt+→, mouse forward button)',
  'nav.home.title': 'Home: back to where you started (Alt+Home)',
  'nav.whereLine': '{name}, line {n}',
  'nav.wherePage': '{name}, page {n}',
  'nav.noHeading': 'No heading “{name}” in this note',
  // misc
  'drop': 'Drop a file (.md, .pdf) or a folder to open it',
  'stats': '{words} {wordsWord} · {lines} {linesWord}',
  'title.linked': 'Linked to a file on disk',
  'title.unsaved': 'Not saved to disk',
  'toast.openFailed': 'Could not open: {e}',
  'toast.pdfFailed': 'Could not open the PDF: {e}',
  'toast.noWrite': 'No write access',
  'toast.saved': 'Saved',
  'toast.saveFailed': 'Save failed: {e}',
  'toast.notesNoFolder': 'No access to the folder: notes were saved in the browser',
  'toast.notesSaveFailed': 'Could not save notes: {e}',
  'toast.noteNotFound': "This note's passage was not found in the text",
  'toast.selectFirst': 'Select a passage of text first',
  'toast.noNotes': 'This document has no notes',
  'toast.notesCopied': 'Notes copied',
  'toast.downloaded': 'File {name} downloaded',
  'toast.savedTo': 'Saved to {name}',
  'toast.exportFailed': 'Export failed: {e}',
  'toast.folderUnsupported': 'Opening folders is only supported in Chrome/Edge',
  'toast.folderFailed': 'Could not open the folder: {e}',
  'toast.linkOutside': 'The link points to a file outside the open folder',
  'toast.installed': 'Installed. Now make it the default app for .md and .pdf (see "mdeditor default")',
  'install.howto':
    'Install it from the browser menu:\n\n' +
    '⋮ (top right) → "Cast, save, and share" → "Install page as app…"\n' +
    '(in some versions: ⋮ → "Install MD Editor…")\n\n' +
    'or click the install icon on the right side of the address bar.\n\n' +
    'Then run "mdeditor default" in a terminal.',
  'files.filter': 'Markdown and PDF',
  'welcome': `# MD Editor

A fast Markdown editor right in your browser.

- **Ctrl+O**: open a file, **Ctrl+S**: save, **Ctrl+Shift+S**: save as
- **Alt+1 / Alt+2 / Alt+3**: editor / split / reading mode
- **Ctrl+\\\\**: sidebar with the folder tree
- **Ctrl+B / Ctrl+I**: bold / italic, **Ctrl+F**: search
- Drag a \`.md\` or \`.pdf\` file or a folder into the window to open it

The draft is saved automatically.

\`\`\`ts
const hello = (name: string) => \`Hello, \${name}!\`
\`\`\`

| Feature | Supported |
|---------|:---------:|
| GFM tables | ✓ |
| Task lists | ✓ |

- [x] Write an editor
- [ ] Write something in it
`,
}

export type Key = keyof typeof en

const ru: Record<Key, string> = {
  'sidebar.title': 'Боковая панель (Ctrl+\\)',
  'new': 'Новый',
  'new.title': 'Новый документ',
  'open': 'Открыть',
  'open.title': 'Открыть файл (Ctrl+O)',
  'folder': 'Папка',
  'folder.title': 'Открыть папку',
  'save': 'Сохранить',
  'save.title': 'Сохранить (Ctrl+S), сохранить как (Ctrl+Shift+S)',
  'mode.editor': 'Редактор',
  'mode.editor.title': 'Только редактор (Alt+1)',
  'mode.split': 'Split',
  'mode.split.title': 'Редактор и превью (Alt+2)',
  'mode.preview': 'Чтение',
  'mode.preview.title': 'Режим чтения (Alt+3)',
  'zoom.title': 'Масштаб текста (Ctrl+= / Ctrl+− / Ctrl+0). Клик возвращает 100%',
  'width.title': 'Ширина текста (Alt+[ / Alt+])',
  'width.label': 'Ширина текста',
  'width.full': 'Во всю ширину',
  'width.fullValue': 'во всю ширину',
  'width.titleValue': 'Ширина текста: {v} (Alt+[ / Alt+])',
  'notes': 'Заметки',
  'notes.title': 'Заметки к тексту. Выделите фрагмент и нажмите Alt+N, чтобы добавить',
  'install': 'Установить',
  'install.title': 'Установить как приложение: откроется отдельным окном и сможет открывать .md и .pdf по двойному клику',
  'theme.title': 'Тема',
  'theme.auto': '◐ Авто',
  'theme.light': '☀ Светлая',
  'theme.dark': '☾ Тёмная',
  'lang.title': 'Язык интерфейса',
  'folder.none': 'Папка не открыта',
  'folder.restore': 'Восстановить доступ',
  'divider.title': 'Перетащите, чтобы изменить ширину',
  'tree.scanning': 'Сканирую…',
  'tree.empty': 'Markdown- и PDF-файлов не найдено',
  'pdf.side': 'Панель',
  'pdf.side.title': 'Миниатюры страниц и оглавление',
  'pdf.page.title': 'Номер страницы',
  'pdf.zoomOut.title': 'Уменьшить (Ctrl+−)',
  'pdf.zoomIn.title': 'Увеличить (Ctrl+=)',
  'pdf.scale.title': 'Масштаб',
  'pdf.fitWidth': 'По ширине',
  'pdf.fitPage': 'Страница целиком',
  'pdf.find': 'Поиск (Ctrl+F)',
  'pdf.findPrev.title': 'Предыдущее (Shift+Enter)',
  'pdf.findNext.title': 'Следующее (Enter)',
  'pdf.findNone': 'нет',
  'pdf.invert.title': 'Инвертировать страницы в тёмной теме',
  'pdf.close.title': 'Закрыть вкладку с этим PDF',
  'pdf.tab.thumbs': 'Страницы',
  'pdf.tab.outline': 'Оглавление',
  'pdf.loading': 'Загрузка…',
  'pdf.readOnly': 'PDF, только чтение',
  'pdf.pageN': 'Страница {n}',
  'pdf.noOutline': 'В документе нет оглавления',
  'pdf.password': 'PDF защищён паролем:',
  'pdf.passwordWrong': 'Неверный пароль. Ещё раз:',
  'notes.export': 'Экспорт',
  'notes.export.title': 'Экспорт заметок в Markdown',
  'notes.exportFile': 'Сохранить в файл .md',
  'notes.exportCopy': 'Скопировать как Markdown',
  'notes.exportOpen': 'Открыть в редакторе',
  'notes.hide': 'Скрыть панель',
  'note.add': '＋ Заметка',
  'note.add.title': 'Добавить заметку к выделенному (Alt+N)',
  'note.placeholder': 'Текст заметки (можно оставить пустым — тогда это просто выделение)',
  'note.delete': 'Удалить',
  'note.cancel': 'Отмена',
  'note.save': 'Сохранить',
  'note.edit': 'Изменить',
  'notes.empty': 'Заметок пока нет. Выделите текст и нажмите «＋ Заметка» или <kbd>Alt+N</kbd>.',
  'notes.orphan': 'фрагмент не найден',
  'notes.orphan.title': 'Текст, к которому относилась заметка, изменён или удалён',
  'notes.orphanExport': '_(фрагмент не найден в тексте)_',
  'notes.exportHeading': 'Заметки: {name}',
  'notes.exportCount': '{count} {word}, экспорт {date}',
  'notes.deleteConfirm': 'Удалить заметку?',
  'notes.page': 'стр. {n}',
  'notes.line': 'строка {n}',
  'notes.whereFile': 'Хранятся в файле {file} рядом с документом',
  'notes.whereBrowser': 'Хранятся в этом браузере. Откройте папку с документом, чтобы они сохранялись в файл рядом с ним',
  'recent': 'Недавние',
  'recent.title': 'Недавно открытые файлы',
  'recent.empty': 'Пока пусто. Здесь появятся открытые файлы вместе с местом, где вы остановились.',
  'recent.clear': 'Очистить историю',
  'recent.remove': 'Убрать из истории',
  'recent.missing': 'Файл не найден и убран из истории: {name}',
  'recent.page': 'стр. {n}',
  'recent.pageOf': 'стр. {n} из {total}',
  'recent.lineOf': 'строка {n} из {total}',
  'tabs.closeDirty': 'В «{name}» есть несохранённые изменения. Всё равно закрыть вкладку?',
  'tabs.close': 'Закрыть вкладку (средняя кнопка мыши)',
  'nav.back.title': 'Назад (Alt+←, боковая кнопка мыши)',
  'nav.forward.title': 'Вперёд (Alt+→, боковая кнопка мыши)',
  'nav.home.title': 'Домой: туда, откуда начали (Alt+Home)',
  'nav.whereLine': '{name}, строка {n}',
  'nav.wherePage': '{name}, стр. {n}',
  'nav.noHeading': 'В заметке нет заголовка «{name}»',
  'drop': 'Отпустите файл (.md, .pdf) или папку, чтобы открыть',
  'stats': '{words} {wordsWord} · {lines} {linesWord}',
  'title.linked': 'Связан с файлом на диске',
  'title.unsaved': 'Не сохранён на диск',
  'toast.openFailed': 'Не удалось открыть: {e}',
  'toast.pdfFailed': 'Не удалось открыть PDF: {e}',
  'toast.noWrite': 'Нет доступа на запись',
  'toast.saved': 'Сохранено',
  'toast.saveFailed': 'Ошибка сохранения: {e}',
  'toast.notesNoFolder': 'Нет доступа к папке: заметки сохранены в браузере',
  'toast.notesSaveFailed': 'Не удалось сохранить заметки: {e}',
  'toast.noteNotFound': 'Фрагмент этой заметки не найден в тексте',
  'toast.selectFirst': 'Сначала выделите фрагмент текста',
  'toast.noNotes': 'У этого документа нет заметок',
  'toast.notesCopied': 'Заметки скопированы',
  'toast.downloaded': 'Файл {name} скачан',
  'toast.savedTo': 'Сохранено в {name}',
  'toast.exportFailed': 'Не удалось экспортировать: {e}',
  'toast.folderUnsupported': 'Открытие папок поддерживается только в Chrome/Edge',
  'toast.folderFailed': 'Не удалось открыть папку: {e}',
  'toast.linkOutside': 'Ссылка ведёт на файл вне открытой папки',
  'toast.installed': 'Установлено. Теперь сделайте его программой по умолчанию для .md и .pdf (см. «mdeditor default»)',
  'install.howto':
    'Установите через меню браузера:\n\n' +
    '⋮ (справа вверху) → «Трансляция, сохранение и отправка» → «Установить страницу как приложение…»\n' +
    '(в некоторых версиях: ⋮ → «Установить MD Editor…»)\n\n' +
    'или нажмите значок установки в правой части адресной строки.\n\n' +
    'Затем выполните в терминале: mdeditor default',
  'files.filter': 'Markdown и PDF',
  'welcome': `# MD Editor

Быстрый Markdown-редактор прямо в браузере.

- **Ctrl+O**: открыть файл, **Ctrl+S**: сохранить, **Ctrl+Shift+S**: сохранить как
- **Alt+1 / Alt+2 / Alt+3**: редактор / split / режим чтения
- **Ctrl+\\\\**: боковая панель с деревом папки
- **Ctrl+B / Ctrl+I**: жирный / курсив, **Ctrl+F**: поиск
- Перетащите \`.md\` или \`.pdf\` файл либо папку в окно, чтобы открыть

Черновик сохраняется автоматически.

\`\`\`ts
const hello = (name: string) => \`Привет, \${name}!\`
\`\`\`

| Возможность | Есть |
|-------------|:----:|
| GFM-таблицы | ✓ |
| Списки задач | ✓ |

- [x] Написать редактор
- [ ] Написать что-нибудь в нём
`,
}

const dicts: Record<Lang, Record<Key, string>> = { en, ru }

function load(): Lang {
  try {
    const v = localStorage.getItem('lang') as Lang | null
    return v && LANGS.includes(v) ? v : 'en'
  } catch {
    return 'en'
  }
}

export const lang: Lang = load()

/** Store the language; the page is reloaded to apply it everywhere. */
export function setLang(l: Lang) {
  try {
    localStorage.setItem('lang', l)
  } catch {}
}

export function t(key: Key, params?: Record<string, string | number>): string {
  let s = dicts[lang][key] ?? en[key]
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
  return s
}

/** Plural form of a counted noun: forms are [one, few, many]; English uses only one and many. */
export function plural(n: number, forms: Record<Lang, [string, string, string]>): string {
  const [one, few, many] = forms[lang]
  if (lang === 'en') return n === 1 ? one : many
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

export const fmtNumber = (n: number) => n.toLocaleString(lang)

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString(lang, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Translate the static markup: data-i18n sets the text, data-i18n-title the tooltip,
 * data-i18n-placeholder the placeholder.
 */
export function applyStatic(root: ParentNode = document) {
  document.documentElement.lang = lang
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as Key)
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle as Key)
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-placeholder]'))
    (el as HTMLInputElement).placeholder = t(el.dataset.i18nPlaceholder as Key)
}
