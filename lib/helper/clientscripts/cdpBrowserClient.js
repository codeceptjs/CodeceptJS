export default function installCodeceptClient(xpathNeedsPolyfill) {
  if (window.__codecept) return
  const strategies = {
    css: (value, root) => Array.from((root || document).querySelectorAll(value)),
    xpath: (value, root) => {
      const out = []
      const res = document.evaluate(value, root || document.body || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
      for (let i = 0; i < res.snapshotLength; i++) out.push(res.snapshotItem(i))
      return out
    },
    role: (value, root) => {
      let matches = Array.from((root || document).querySelectorAll('*')).filter(el => resolveRole(el) === value.role)
      if (value.text) {
        const matchFn = value.exact ? t => t === value.text : t => t.indexOf(value.text) !== -1
        matches = matches.filter(el => roleTextCandidates(el).some(matchFn))
      }
      return matches
    },
    shadow: (path, root) => {
      let scope = root || document
      for (let i = 0; i < path.length; i++) {
        if (i === path.length - 1) return Array.from(scope.querySelectorAll(path[i]))
        const host = scope.querySelector(path[i])
        if (!host || !host.shadowRoot) return []
        scope = host.shadowRoot
      }
      return []
    },
  }
  const find = (candidates, root) => {
    for (const c of candidates) {
      let els = []
      try {
        els = strategies[c.type](c.value, root)
      } catch (e) {
        els = []
      }
      if (els.length) return els
    }
    return []
  }
  const isElementVisible = el => {
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return true
    if (style.display !== 'inline' && style.display !== 'contents') return false
    return Array.from(el.children).some(isElementVisible)
  }
  const INTERACTIVE = 'a[href], button, input, select, textarea, label, summary, option, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]'
  const clickTarget = (el, x, y) => {
    if (el.matches(INTERACTIVE) || typeof document.elementFromPoint !== 'function') return el
    let hit = document.elementFromPoint(x, y)
    if (!hit || hit === el || !el.contains(hit)) return el
    const control = hit.closest(INTERACTIVE)
    if (control && el.contains(control)) return control
    while (hit && !(hit instanceof HTMLElement)) hit = hit.parentElement
    return hit && el.contains(hit) ? hit : el
  }
  const SKIP_TEXT_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1 }
  const BLOCK_TEXT_TAGS = { DIV: 1, P: 1, BR: 1, LI: 1, TR: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, SECTION: 1, ARTICLE: 1, UL: 1, OL: 1, TABLE: 1, FORM: 1 }
  const visibleText = root => {
    const out = []
    const walk = node => {
      if (node.nodeType === 3) {
        out.push(node.nodeValue)
        return
      }
      if (node.nodeType !== 1 || SKIP_TEXT_TAGS[node.tagName]) return
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden') return
      for (const child of node.childNodes) walk(child)
      if (BLOCK_TEXT_TAGS[node.tagName]) out.push('\n')
    }
    // Walk the root's children directly, rather than calling walk(root) itself: a block-level
    // root (e.g. an <h1> passed as the target element for grabTextFrom) must not get its own
    // trailing block-separator newline appended, since that's only meant to separate it from a
    // following sibling, which doesn't exist from the root's own point of view. The root's own
    // visibility is still honored first, matching walk()'s check for every other node.
    const start = root || document.body
    if (start.nodeType === 1) {
      const rootStyle = getComputedStyle(start)
      if (rootStyle.display === 'none' || rootStyle.visibility === 'hidden') return ''
    }
    for (const child of start.childNodes) walk(child)
    return out.join('')
  }
  const containsText = (needle, opts) => {
    opts = opts || {}
    const norm = s => s.replace(/\s+/g, ' ')
    const raw = document.body ? (opts.useWalker ? visibleText(document.body) : document.body.innerText) : ''
    let hay = norm(raw || '')
    let needleNorm = norm(needle)
    const hayCmp = opts.ignoreCase ? hay.toLowerCase() : hay
    const needleCmp = opts.ignoreCase ? needleNorm.toLowerCase() : needleNorm
    const idx = hayCmp.indexOf(needleCmp)
    if (idx === -1) return { found: false, snippet: null, text: hay }
    const from = Math.max(0, idx - 60)
    return { found: true, snippet: hay.slice(from, idx + needleNorm.length + 60) }
  }
  const IMPLICIT_ROLES = {
    BUTTON: () => 'button',
    A: el => (el.hasAttribute('href') ? 'link' : null),
    AREA: el => (el.hasAttribute('href') ? 'link' : null),
    INPUT: el => {
      const type = (el.getAttribute('type') || 'text').toLowerCase()
      switch (type) {
        case 'checkbox':
          return 'checkbox'
        case 'radio':
          return 'radio'
        case 'button':
        case 'submit':
        case 'reset':
        case 'image':
          return 'button'
        case 'search':
          return 'searchbox'
        case 'number':
          return 'spinbutton'
        case 'range':
          return 'slider'
        case 'email':
        case 'tel':
        case 'text':
        case 'url':
        case '':
          return 'textbox'
        default:
          return null
      }
    },
    SELECT: el => (el.multiple || el.hasAttribute('multiple') || (el.size && el.size > 1) ? 'listbox' : 'combobox'),
    TEXTAREA: () => 'textbox',
    H1: () => 'heading',
    H2: () => 'heading',
    H3: () => 'heading',
    H4: () => 'heading',
    H5: () => 'heading',
    H6: () => 'heading',
    IMG: el => (el.hasAttribute('alt') ? 'img' : null),
    NAV: () => 'navigation',
    UL: () => 'list',
    OL: () => 'list',
    LI: () => 'listitem',
    TABLE: () => 'table',
    FORM: () => 'form',
    OPTION: () => 'option',
  }
  const resolveRole = el => {
    const explicit = el.getAttribute && el.getAttribute('role')
    if (explicit) return explicit.trim().split(/\s+/)[0]
    const fn = IMPLICIT_ROLES[el.tagName]
    return fn ? fn(el) : null
  }
  const roleTextCandidates = el => {
    const out = []
    const labelledBy = el.getAttribute && el.getAttribute('aria-labelledby')
    if (labelledBy) {
      labelledBy.split(/\s+/).forEach(id => {
        const ref = document.getElementById(id)
        if (ref) out.push(visibleText(ref))
      })
    }
    const ariaLabel = el.getAttribute && el.getAttribute('aria-label')
    if (ariaLabel) out.push(ariaLabel)
    if (el.id) {
      document.querySelectorAll('label[for]').forEach(l => {
        if (l.getAttribute('for') === el.id) out.push(visibleText(l))
      })
    }
    const wrappingLabel = el.closest && el.closest('label')
    if (wrappingLabel) out.push(visibleText(wrappingLabel))
    if ('value' in el && el.value) out.push(String(el.value))
    const placeholder = el.getAttribute && el.getAttribute('placeholder')
    if (placeholder) out.push(placeholder)
    out.push(visibleText(el))
    const alt = el.getAttribute && el.getAttribute('alt')
    if (alt) out.push(alt)
    const title = el.getAttribute && el.getAttribute('title')
    if (title) out.push(title)
    return out.map(t => (t || '').trim()).filter(Boolean)
  }
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }))
  const isEditable = el => el.isContentEditable === true || el.getAttribute('contenteditable') === 'true'
  const getVal = el => (isEditable(el) ? el.textContent : el.value)
  const selectAllContents = el => {
    if (typeof el.setSelectionRange === 'function' && 'value' in el) {
      try {
        el.setSelectionRange(0, el.value.length)
        return
      } catch (e) {
        // some input types (e.g. number/email) don't support setSelectionRange — fall through
      }
    }
    const sel = window.getSelection && window.getSelection()
    if (!sel) return
    const range = document.createRange()
    range.selectNodeContents(el)
    sel.removeAllRanges()
    sel.addRange(range)
  }
  const dispatchInputEvent = (el, type, data) => {
    const Ctor = typeof InputEvent === 'function' ? InputEvent : Event
    el.dispatchEvent(new Ctor(type, { inputType: 'insertText', data, bubbles: true, cancelable: true }))
  }
  // Fills a contenteditable or textarea/input host with input-event fidelity, since a blunt
  // `.textContent =`/`.value =` assignment bypasses the events rich text editors (ProseMirror,
  // Quill, CKEditor, ...) and widgets that use a hidden textarea as their live input-capture
  // surface (Monaco, ...) actually listen to. Tries the browser's real editing command first
  // (fires a genuine, trusted `input` event through the native editing pipeline on engines that
  // implement it), verifying it actually landed rather than trusting its return value; if that's
  // unavailable or didn't land, falls back to a synthetic `beforeinput` + direct DOM mutation +
  // `input` sequence, relying on MutationObserver-based reconciliation for editors that adopt
  // external DOM changes.
  const fillEditable = (el, text) => {
    const editable = isEditable(el)
    el.focus()
    selectAllContents(el)
    let landed = false
    try {
      if (document.execCommand('insertText', false, text)) {
        // A real editing command can normalize whitespace/newlines (e.g. `\n` becoming a `<div>`
        // line break), so strict string equality is the wrong bar — this only needs to confirm
        // *some* real insertion happened, not byte-for-byte equality.
        const current = editable ? el.textContent : el.value
        landed = text.length === 0 ? current === '' : current.length > 0
      }
    } catch (e) {
      landed = false
    }
    if (!landed) {
      selectAllContents(el)
      dispatchInputEvent(el, 'beforeinput', text)
      if (editable) el.textContent = text
      else el.value = text
      dispatchInputEvent(el, 'input', text)
    }
    fire(el, 'change')
  }
  const setVal = (el, v) => {
    if (isEditable(el)) el.textContent = v
    else el.value = v
  }
  // A `fillField` locator often resolves to a wrapper element (e.g. `<div id="editor">`) rather
  // than the actual editable surface a rich text editor library mounts inside it (a nested
  // contenteditable div, or a hidden `<textarea>` it keeps in sync) — generic, shape-based, no
  // editor names: prefer the container itself if it already qualifies, else the first editable or
  // textarea descendant, else fall back to the container so plain fields are unaffected. `nested`
  // marks a descendant found this way (as opposed to a locator that matched a real form field
  // directly), since only that case needs the extra select-all/execCommand fidelity in `fill` —
  // every direct, ordinary field locator elsewhere keeps the plain, unaffected value-set path.
  const findFillTarget = container => {
    if (isEditable(container) || container.tagName === 'TEXTAREA' || container.tagName === 'INPUT' || container.tagName === 'SELECT') {
      return { el: container, editable: isEditable(container), nested: false }
    }
    const descendants = container.querySelectorAll ? container.querySelectorAll('*') : []
    for (const child of descendants) {
      if (isEditable(child)) return { el: child, editable: true, nested: true }
    }
    for (const child of descendants) {
      if (child.tagName === 'TEXTAREA') return { el: child, editable: false, nested: true }
    }
    return { el: container, editable: false, nested: false }
  }
  const isAriaCheckable = el => el.getAttribute && el.getAttribute('aria-checked') != null
  const isChecked = el => (isAriaCheckable(el) ? el.getAttribute('aria-checked') === 'true' : el.checked === true)
  const focusLabelledControl = label => {
    let control = null
    if (label.htmlFor) control = document.getElementById(label.htmlFor)
    if (!control) control = label.querySelector('input, select, textarea, button, [contenteditable="true"]')
    if (control && !control.disabled && control.focus) control.focus()
  }
  const setChecked = (el, value) => {
    if (isAriaCheckable(el)) {
      if (isChecked(el) !== value) el.click()
      if (isChecked(el) !== value) el.setAttribute('aria-checked', String(value))
      return isChecked(el) === value
    }
    if (el.checked !== value) el.click()
    if (el.checked !== value) {
      el.checked = value
      fire(el, 'change')
    }
    return el.checked === value
  }
  const actions = {
    count: els => els.length,
    texts: (els, p) => els.map(el => (p && p.visible ? visibleText(el) : el.innerText !== undefined ? String(el.innerText) : String(el.textContent))),
    values: els => els.map(el => String(getVal(el))),
    attrs: (els, p) => els.map(el => el.getAttribute(p.name)),
    html: els => els.map(el => el.outerHTML),
    innerHtml: els => els.map(el => el.innerHTML),
    outerHTML: els => (els[0] ? els[0].outerHTML : null),
    absoluteXPath: els => {
      const el = els[0]
      if (!el) return null
      const parts = []
      let current = el
      while (current && current.nodeType === 1) {
        let index = 0
        let sibling = current.previousSibling
        while (sibling) {
          if (sibling.nodeType === 1 && sibling.tagName === current.tagName) index++
          sibling = sibling.previousSibling
        }
        const tagName = current.tagName.toLowerCase()
        parts.unshift(index > 0 ? `${tagName}[${index + 1}]` : tagName)
        current = current.parentElement
      }
      return `//${parts.join('/')}`
    },
    attrsMap: (els, p) => els.map(el => {
      const out = {}
      for (const attr of p.attrs) {
        const value = el[attr]
        // a property like disabled is false when the element has no such attribute
        if (value === false && !el.hasAttribute(attr)) out[attr] = false
        // a property like tabIndex can be 0 when the element has no such attribute
        else if (typeof value === 'number') out[attr] = String(value)
        else out[attr] = value || el.getAttribute(attr)
      }
      return out
    }),
    cssProps: (els, p) => els.map(el => {
      const cs = getComputedStyle(el)
      const o = {}
      for (const k of p.props) o[k] = cs[k]
      return o
    }),
    dblclick: els => {
      els[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
      return true
    },
    rightclick: els => {
      els[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
      return true
    },
    focus: els => {
      els[0].focus()
      return true
    },
    blur: els => {
      els[0].blur()
      return true
    },
    element: els => els[0],
    rect: els => {
      if (els[0].scrollIntoView) els[0].scrollIntoView({ block: 'center', inline: 'center' })
      const r = els[0].getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    },
    click: els => {
      const el = els[0]
      const r = el.getBoundingClientRect()
      const x = r.x + r.width / 2
      const y = r.y + r.height / 2
      const target = clickTarget(el, x, y)
      if (!target.disabled) {
        const init = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: x, clientY: y }
        const fire = (Ctor, type, buttons) => target.dispatchEvent(new Ctor(type, { ...init, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true }))
        const Pointer = typeof PointerEvent === 'function' ? PointerEvent : null
        if (Pointer) fire(Pointer, 'pointerdown', 1)
        const focusAllowed = fire(MouseEvent, 'mousedown', 1)
        if (focusAllowed && typeof target.focus === 'function') target.focus()
        if (Pointer) fire(Pointer, 'pointerup', 0)
        fire(MouseEvent, 'mouseup', 0)
      }
      target.click()
      if (target.tagName === 'LABEL') focusLabelledControl(target)
      return true
    },
    fill: (els, p) => {
      const target = findFillTarget(els[0])
      const el = target.el
      if (target.editable || (target.nested && el.tagName === 'TEXTAREA')) {
        fillEditable(el, p.value)
        return true
      }
      if (el.focus) el.focus()
      setVal(el, p.value)
      fire(el, 'input')
      fire(el, 'change')
      return true
    },
    append: (els, p) => {
      const el = els[0]
      setVal(el, String(getVal(el) || '') + p.value)
      fire(el, 'input')
      fire(el, 'change')
      return true
    },
    clear: els => {
      const el = els[0]
      setVal(el, '')
      fire(el, 'input')
      fire(el, 'change')
      return true
    },
    check: els => setChecked(els[0], true),
    uncheck: els => setChecked(els[0], false),
    select: (els, p) => {
      const el = els[0]
      const values = Array.isArray(p.value) ? p.value : [p.value]
      const matches = (val, text) => values.includes(val) || values.includes(text)

      if (el.tagName === 'SELECT') {
        const opts = Array.from(el.options || [])
        let found = false
        if (el.multiple || el.hasAttribute('multiple')) {
          opts.forEach(o => {
            const match = matches(o.value, o.textContent.trim())
            o.selected = match
            if (match) found = true
          })
        } else {
          const opt = opts.find(o => matches(o.value, o.textContent.trim()))
          if (opt) {
            el.value = opt.value
            found = true
          }
        }
        if (!found) return false
        opts.forEach(o => (o.selected ? o.setAttribute('selected', 'selected') : o.removeAttribute('selected')))
        fire(el, 'input')
        fire(el, 'change')
        return true
      }

      if (resolveRole(el) === 'radiogroup') {
        if (values.length > 1) return '__RADIOGROUP_MULTI__'
        const radios = Array.from(el.querySelectorAll('[role="radio"]'))
        const [wanted] = values
        const named = (radio, matchFn) => roleTextCandidates(radio).some(matchFn)
        const radio = radios.find(r => named(r, t => t === wanted)) || radios.find(r => named(r, t => t.indexOf(wanted) !== -1))
        if (!radio) return false
        radio.click()
        return true
      }

      // ARIA combobox/listbox widgets: click the trigger (if any) to reveal the
      // listbox, then click each matching [role="option"].
      let container = el
      if (el.getAttribute && el.getAttribute('role') === 'combobox') {
        el.click()
        container = (el.parentElement && el.parentElement.querySelector('[role="listbox"]')) || el.parentElement
      }
      if (!container) return false
      const options = Array.from(container.querySelectorAll('[role="option"]'))
      let found = false
      values.forEach(v => {
        const opt = options.find(o => (o.dataset && o.dataset.value === v) || o.textContent.trim() === v)
        if (opt) {
          opt.click()
          found = true
        }
      })
      return found
    },
    checked: els => isChecked(els[0]),
    mark: (els, p) => {
      const el = els[0]
      if (!el) return null
      el.setAttribute(p.attr, '1')
      return { isFileInput: el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'file' }
    },
    unmark: (els, p) => {
      if (els[0]) els[0].removeAttribute(p.attr)
      return true
    },
    dropFile: (els, p) => {
      const el = els[0]
      if (!el) return false
      const binaryStr = atob(p.base64Content)
      const bytes = new Uint8Array(binaryStr.length)
      for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i)
      const fileObj = new File([bytes], p.fileName, { type: p.mimeType })
      // Duck-typed dataTransfer on a plain Event, rather than real DataTransfer/DragEvent
      // instances: dropzone handlers only ever read e.dataTransfer.files, and this avoids
      // depending on DragEvent/DataTransfer constructors some engines don't implement.
      const files = [fileObj]
      const dataTransfer = { files, items: { add() {} }, types: ['Files'], getData: () => '', setData: () => {} }
      const dispatch = type => {
        const ev = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(ev, 'dataTransfer', { value: dataTransfer })
        el.dispatchEvent(ev)
      }
      dispatch('dragenter')
      dispatch('dragover')
      dispatch('drop')
      return true
    },
    visibleCount: els => els.filter(isElementVisible).length,
  }
  const candidatesNeedXPath = (candidates, within) => {
    const hasXPath = arr => Array.isArray(arr) && arr.some(c => c && c.type === 'xpath')
    if (hasXPath(candidates)) return true
    if (!within) return false
    const layers = Array.isArray(within[0]) ? within : [within]
    return layers.some(hasXPath)
  }
  window.__codecept = {
    run(candidates, action, payload, within, selection) {
      if (window.__codecept.xpathNeedsPolyfill && !window.__codeceptXPathPolyfill && candidatesNeedXPath(candidates, within)) {
        return '__NO_XPATH__'
      }
      let root
      if (within) {
        const layers = Array.isArray(within[0]) ? within : [within]
        for (const layer of layers) {
          const scopeEls = find(layer, root)
          if (!scopeEls.length) return { found: 0, withinMissing: true }
          root = scopeEls[0]
        }
      }
      let els = candidates === null ? [root] : find(candidates, root)
      if (selection && els.length > 1) {
        if (selection.index != null) {
          const idx = selection.index > 0 ? selection.index - 1 : els.length + selection.index
          if (idx < 0 || idx >= els.length) return { found: els.length, outOfBounds: true, requestedIndex: selection.index }
          els = [els[idx]]
        } else if (selection.strict) {
          return { found: els.length, strictViolation: true }
        }
      }
      if (!els.length && action !== 'count' && action !== 'visibleCount') return { found: 0 }
      return { found: els.length, result: actions[action](els, payload || {}) }
    },
    visibleText,
    containsText,
    xpathNeedsPolyfill: !!xpathNeedsPolyfill,
  }
}
