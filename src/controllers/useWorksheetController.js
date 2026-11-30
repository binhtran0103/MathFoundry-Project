import { useEffect, useRef, useState } from 'react'
import { ProblemTemplate, Worksheet } from '../models/worksheet.js'
import { Operand, Operator, StyleItem } from '../models/problemElements.js'
import { User } from '../models/user.js'
import { catalogDetails, copyCatalogItem, examples, filterCatalog } from '../models/catalog.js'
import { libraryNameMatches, saveBrowserWork } from '../models/library.js'
import { read, write } from '../models/storage.js'
import { workspaceRequest } from '../models/workspaceApi.js'

const savedDesignKey = id => `saved:${id}`
const canvasGridSize = 8

function snapCanvasCoordinate(value, size, objectCenters) {
  let nearest = size / 2 + Math.round((value - size / 2) / canvasGridSize) * canvasGridSize
  let distance = canvasGridSize / 2
  for (const center of objectCenters) {
    const offset = Math.abs(center - value)
    if (offset <= distance) {
      nearest = center
      distance = offset
    }
  }
  return nearest
}

function confirmOverwrite(item, matches) {
  const kind = item.kind.toLowerCase()
  const existing = matches.length === 1 ? `the saved ${kind}` : `all ${matches.length} saved ${kind}s`
  return window.confirm(`Overwrite ${existing} named “${matches[0].title || matches[0].name}” with this version?`)
}

function defaultWorksheet() {
  return Worksheet.generate(new ProblemTemplate(), 12)
}

// Manages worksheet editing, navigation, and workspace actions.
export default function useWorksheetController() {
  const [page, setPage] = useState('Overview')
  const [worksheet, setWorksheet] = useState(defaultWorksheet)
  const [design, setTemplate] = useState(worksheet.template)
  const [title, setTitle] = useState(worksheet.template.name)
  const [designTitle, setDesignTitle] = useState(worksheet.template.name)
  const [editorSavedDesign, setEditorSavedDesign] = useState(null)
  const [count, setCount] = useState(12)
  const [selectedObject, setSelectedObject] = useState('operand-a')
  const [dragPreview, setDragPreview] = useState(null)
  const dragRef = useRef(null)
  const canvasRef = useRef(null)
  const revealElement = useRef(null)
  const canvasLayout = design.layout(undefined, design.canvasHeight ?? 400)
  const { items: canvasItems, canvasWidth, canvasHeight } = canvasLayout
  const problems = worksheet.problems
  const [answers, setShowAnswers] = useState(false)
  const [guestItems, setGuestItems] = useState(() => read('mf-saved', []))
  const [legacyPublicItems] = useState(() => read('mf-public', []).map(item => ({ ...item, browserArchive: true })))
  const [workspace, setWorkspace] = useState({ profile: null, saved: [], published: [] })
  const [catalogError, setCatalogError] = useState('')
  const [catalogRefreshing, setCatalogRefreshing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const { published } = workspace
  const profile = workspace.profile ? new User(workspace.profile, workspace.saved) : null
  const saved = profile?.library ?? guestItems
  const savedDesigns = saved.filter(item => item.kind === 'Problem design')
  const importable = profile?.browserWorkToImport(guestItems) ?? []
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [grade, setGrade] = useState('All grades')
  const [sort, setSort] = useState('popular')
  const [category, setCategory] = useState('')
  const [catalogPreview, setCatalogPreview] = useState(null)
  const [publication, setPublication] = useState(null)
  const [editingPublication, setEditingPublication] = useState(null)
  const activePublication = editingPublication?.kind === (page === 'Design a Problem' ? 'Problem design' : 'Worksheet')
    ? editingPublication : null
  const copiedDesignId = useRef(null)
  const copiedWorksheetId = useRef(null)
  const printRequest = useRef(null)
  const [tab, setTab] = useState('Worksheets')
  const [error, setError] = useState('')
  const [help, setHelp] = useState(false)
  // Shows a temporary notice.
  function toast(message) { setNotice(message); window.setTimeout(() => setNotice(''), 4500) }
  // Loads the workspace on mount and cancels the request on unmount.
  useEffect(() => {
    const request = new AbortController()
    workspaceRequest('workspace', { signal: request.signal })
      .then(setWorkspace)
      .catch(() => {
        if (!request.signal.aborted) {
          setCatalogError('The public catalog is unavailable.')
          toast('Account storage is unavailable. Reload to reconnect.')
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false)
      })
    return () => request.abort()
  }, [])

  // Runs one storage action at a time and reports errors.
  async function runStorageAction(action, reportError = setError) {
    if (loading || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      reportError(error.message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  // Sends a workspace request for the current account.
  function accountRequest(path, options) {
    return workspaceRequest(path, { ...options, accountId: profile.id })
  }

  async function writeAccountWork(item, path, method, body) {
    let result
    let overwriteIds = []
    let cancelled = false
    while (!result && !cancelled) {
      try {
        result = await accountRequest(path, { method, body: { ...body, overwriteIds } })
        setWorkspace(result)
      } catch (error) {
        if (!error.conflicts?.length) throw error
        cancelled = !confirmOverwrite(item, error.conflicts)
        overwriteIds = error.conflicts.map(match => match.id)
      }
    }
    return result
  }

  // Saves guest work in the browser and updates the displayed library.
  function updateGuestLibrary(items) {
    write('mf-saved', items)
    setGuestItems(items)
  }

  async function saveLibraryWork(item, publish) {
    let savedItem
    if (profile) {
      const nextWorkspace = await writeAccountWork(item, 'library', 'POST', { item, publish })
      if (nextWorkspace) {
        savedItem = libraryNameMatches(nextWorkspace.saved, item)[0]
        setCatalogError('')
      }
    } else {
      if (publish) throw new Error('Sign in to publish to the catalog.')
      const result = saveBrowserWork(item, confirmOverwrite)
      if (result) {
        savedItem = result.savedItem
        setGuestItems(result.items)
      }
    }
    return savedItem
  }

  // Opens the account dialog and clears the previous error.
  function openAccount() {
    setError('')
    setModal('profile')
  }
  // Switches pages and clears the current error and search.
  function navigate(next) {
    setPage(next)
    setError('')
    setSearch('')
    if (next === 'Explore catalog') refreshCatalog()
  }

  function refreshCatalog() {
    return runStorageAction(async () => {
      setCatalogRefreshing(true)
      try {
        setWorkspace(await workspaceRequest('workspace'))
        setCatalogError('')
      } finally {
        setCatalogRefreshing(false)
      }
    }, () => setCatalogError('The public catalog is unavailable.'))
  }
  // Loads a worksheet and resets the editor selection and answer display.
  function openWorksheet(next, nextTitle, savedDesign) {
    setEditingPublication(null)
    copiedDesignId.current = null
    copiedWorksheetId.current = null
    const [primary, ...additional] = next.sources
    setWorksheet(savedDesign ? new Worksheet([
      { ...primary, label: nextTitle, key: savedDesignKey(savedDesign.id) }, ...additional,
    ], next.problems) : next)
    setTemplate(next.template)
    setTitle(nextTitle)
    setDesignTitle(nextTitle)
    setEditorSavedDesign(savedDesign ? { id: savedDesign.id, template: next.template, title: nextTitle } : null)
    setCount(next.problems.length)
    setSelectedObject(next.template.canvasItems.find(item => item instanceof Operand)?.id || '')
    setShowAnswers(false)
  }

  // Opens a worksheet or catalog template in the worksheet workshop.
  function openInWorksheetGenerator(item) {
    try {
      const next = profile?.openSavedWork(item.id) || Worksheet.fromItem(item)
      openWorksheet(next, item.title || item.name, savedDesigns.find(entry => entry.id === item.id))
      setShowAnswers(item.showAnswers === true)
      navigate('Create worksheet')
    } catch (error) {
      setError(error.message)
      toast(error.message)
    }
  }

  function openSavedWork(item) {
    if (item.kind !== 'Problem design') {
      openInWorksheetGenerator(item)
      return
    }

    try {
      const template = ProblemTemplate.fromItem(item)
      const nextTitle = item.title || item.name
      setEditingPublication(null)
      copiedDesignId.current = null
      setTemplate(template)
      setDesignTitle(nextTitle)
      setEditorSavedDesign({ id: item.id, template, title: nextTitle })
      setSelectedObject(template.canvasItems.find(element => element instanceof Operand)?.id || '')
      navigate('Design a Problem')
    } catch (error) {
      setError(error.message)
      toast(error.message)
    }
  }

  // Updates the solution expression and marks it as manually edited.
  function setExpression(rule) {
    setTemplate(current => current.with({ rule, expressionEdited: true }))
    setError('')
  }

  // Applies worksheet settings without changing the problem editor.
  function setWorksheetPresentation(patch) {
    setWorksheet(current => current.withPresentation(current.template.with(patch)))
  }

  // Renames an operand in the editor draft.
  function renameOperand(id, input) {
    setTemplate(design.renameOperand(id, input))
    setError('')
  }

  // Changes the generation settings for the specified operand.
  function updateOperandSettings(id, patch) {
    setTemplate(current => current.with({
      canvasItems: current.mapOperand(id, operand => operand.withSettings(patch)),
    }))
    setError('')
  }

  // Generates problems with the current design and canvas dimensions.
  function generateEditorWorksheet() {
    return Worksheet.generateFromSources([{
      template: design, layout: canvasLayout, label: designTitle.trim() || 'Untitled problem',
    }], count)
  }

  const sourceOptions = savedDesigns
    .map(item => ({ key: savedDesignKey(item.id), label: item.title || item.name, item }))
    .filter(option => !worksheet.sources.some(source => source.key === option.key))

  // A changed design list starts a new alternating sequence.
  function applyWorksheetSources(sources) {
    const { grade, tags, operandFont } = worksheet.template
    const next = Worksheet.generateFromSources(sources, count)
    setWorksheet(next.withPresentation(next.template.with({ grade, tags, operandFont })))
    setError('')
  }

  function addWorksheetSource(key) {
    const option = sourceOptions.find(option => option.key === key)
    if (!option || worksheet.sources.length >= 30) return
    try {
      const source = Worksheet.fromItem(option.item).sources[0]
      applyWorksheetSources([...worksheet.sources, { ...source, key, label: option.label }])
    } catch (error) {
      setError(error.message)
    }
  }

  function removeWorksheetSource(index) {
    if (worksheet.sources.length === 1) return
    try {
      applyWorksheetSources(worksheet.sources.filter((_, position) => position !== index))
    } catch (error) {
      setError(error.message)
    }
  }

  function changeProblemSource(index, sourceIndex) {
    try {
      setWorksheet(worksheet.changeProblemSource(index, sourceIndex))
      setError('')
    } catch (error) {
      setError(error.message)
    }
  }

  // Generates problems from the source currently in the worksheet preview.
  function regenerateWorksheet() {
    try {
      setWorksheet(worksheet.regenerate(count))
      setError('')
      toast('Worksheet created from your problem layout.')
    } catch (error) {
      setError(error.message)
    }
  }

  // Sends the editor design to the generator using its saved ID when available.
  function generateFromCanvas() {
    try {
      const savedDesign = editorSavedDesign?.template === design && editorSavedDesign.title === designTitle
        ? savedDesigns.find(item => item.id === editorSavedDesign.id)
        : undefined
      const next = savedDesign ? Worksheet.generateFromSources([{
        ...Worksheet.fromItem(savedDesign).sources[0], key: savedDesignKey(savedDesign.id), label: designTitle,
      }], count) : generateEditorWorksheet()
      setWorksheet(next)
      copiedWorksheetId.current = null
      if (editingPublication?.kind === 'Worksheet') setEditingPublication(null)
      setTitle(designTitle)
      navigate('Create worksheet')
      toast('Worksheet created from your problem layout.')
    } catch (error) {
      setError(error.message)
    }
  }

  // Edits or rerolls one operand in a worksheet problem.
  function changeOperand(index, name, value) {
    try {
      setWorksheet(worksheet.changeOperand(index, name, value))
      setError('')
    } catch (error) {
      setError(error.message)
    }
  }

  // Toggles answer visibility for the current worksheet.
  function setAnswers(show) {
    setShowAnswers(show)
  }

  // Updates the canvas items and applies any additional design changes.
  function updateElements(items, patch) {
    setTemplate(current => current.withElements(items).with(patch))
    setError('')
  }

  // Adds an operand to the canvas and selects it for editing.
  function addOperand(type = 'operand') {
    const next = design.appendOperand(canvasWidth, type)
    const { id } = next.canvasItems.at(-1)
    revealElement.current = id
    setTemplate(next)
    setSelectedObject(id)
    setError('')
  }

  // Updates the selected fraction’s answer space or generation constraint.
  function updateFractionSettings(id, patch) {
    setTemplate(current => current.with({
      canvasItems: current.canvasItems.map(item => item.id === id ? item.with(patch) : item),
    }))
  }
  // Scrolls a newly added operand or operator into view.
  useEffect(() => {
    const id = revealElement.current
    const canvas = canvasRef.current
    if (id && canvas) {
      revealElement.current = null
      const item = [...canvas.querySelectorAll('[data-canvas-id]')].find(node => node.dataset.canvasId === id)
      if (item) {
        const viewport = canvas.parentElement
        const visible = viewport.getBoundingClientRect()
        const element = item.getBoundingClientRect()
        if (element.left < visible.left) viewport.scrollLeft += element.left - visible.left - 12
        if (element.right > visible.right) viewport.scrollLeft += element.right - visible.right + 12
      }
    }
  }, [design])
  // Checks the drop position and applies a valid canvas change.
  function commitCanvasDrop(payload, x, y, snapToGrid = false) {
    const canvas = canvasRef.current
    let id
    if (canvas) {
      const [type, paletteValue] = payload.split(':')
      const value = type === 'operator' ? '+' : paletteValue
      const replaced = canvasItems.find(item => item.id === value && type === 'move') ||
        (type === 'style' && canvasItems.find(item => item.type === 'style'))
      const nodes = new Map([...canvas.querySelectorAll('[data-canvas-id]')].map(node => [node.dataset.canvasId, node]))
      const existing = replaced && nodes.get(replaced.id)
      const verticalBar = type === 'bar' && value === '|'
      const width = existing?.offsetWidth || ({ answer: 120, bar: verticalBar ? 4 : 160, style: 108, operator: 48 })[type]
      const height = existing?.offsetHeight || ({ answer: 56, bar: verticalBar ? 160 : 4, style: 32, operator: 48 })[type]
      const clampX = x => Math.max(width / 2, Math.min(canvasWidth - width / 2, x))
      const clampY = y => Math.max(height / 2, Math.min(canvasHeight - height / 2, y))
      const rawX = clampX(x)
      const rawY = clampY(y)
      const others = canvasItems.filter(item => item !== replaced).map(item => {
        const node = nodes.get(item.id)
        return { x: item.x * canvasWidth / 100, y: item.y * canvasHeight / 100, width: node.offsetWidth, height: node.offsetHeight }
      })
      const overlaps = (x, y) => others.some(item =>
        Math.abs(x - item.x) < (width + item.width) / 2 - 1 &&
        Math.abs(y - item.y) < (height + item.height) / 2 - 1)
      let px = rawX
      let py = rawY
      if (snapToGrid) {
        const snappedX = clampX(snapCanvasCoordinate(rawX, canvasWidth, others.map(item => item.x)))
        const snappedY = clampY(snapCanvasCoordinate(rawY, canvasHeight, others.map(item => item.y)))
        if (!overlaps(snappedX, snappedY)) {
          px = snappedX
          py = snappedY
        }
      }
      if (overlaps(px, py)) {
        setError('That position overlaps another object. Move it to a clear space.')
      } else {
        const position = { x: px / canvasWidth * 100, y: py / canvasHeight * 100 }
        id = replaced?.id || crypto.randomUUID()
        const geometry = { id, value, ...position }
        let element
        if (replaced) element = replaced.with(type === 'move' ? position : { ...position, value })
        else if (type === 'operator') element = new Operator(geometry)
        else if (type === 'style') element = new StyleItem(geometry)
        else element = new StyleItem({ ...geometry, type, width, height })

        const items = replaced ? canvasItems.map(item => item.id === id ? element : item) : [...canvasItems, element]
        const patch = type === 'operator' ? { operator: value } : type === 'style' ? { style: value } : {}
        updateElements(items, patch)
        setSelectedObject(id)
      }
    }
    return id
  }

  // Places an operator between adjacent operands.
  function addOperator() {
    const isTerm = item => item?.type === 'operand' || item?.type === 'fraction'
    const arithmetic = canvasItems.filter(item => isTerm(item) || item instanceof Operator)
      .sort((left, right) => left.x - right.x)
    const rightIndex = arithmetic.findIndex((item, index) => isTerm(item) && isTerm(arithmetic[index - 1]))
    if (rightIndex === -1) {
      setError('Add an operand to open another gap, or drag the operator to a clear space on the canvas.')
    } else {
      const left = arithmetic[rightIndex - 1]
      const right = arithmetic[rightIndex]
      revealElement.current = commitCanvasDrop('operator',
        (left.x + right.x) * canvasWidth / 200,
        (left.y + right.y) * canvasHeight / 200)
    }
  }
  // Starts dragging an existing canvas object.
  function beginCanvasDrag(event, item) {
    if (event.button !== 0 || dragRef.current) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId, payload: `move:${item.id}`, id: item.id,
      startX: event.clientX, startY: event.clientY,
      offsetX: event.clientX - (rect.left + rect.width / 2),
      offsetY: event.clientY - (rect.top + rect.height / 2), moved: false,
    }
    setDragPreview(null)
  }
  // Starts dragging a new object from the palette.
  function beginPaletteDrag(event, payload) {
    if (event.button !== 0 || dragRef.current) return
    event.preventDefault()
    dragRef.current = {
      pointerId: event.pointerId, payload, startX: event.clientX, startY: event.clientY,
      offsetX: 0, offsetY: 0, moved: false,
    }
    setDragPreview(null)
  }
  // Changes the value of the selected canvas object.
  function updateSelectedObject(value) {
    const item = canvasItems.find(object => object.id === selectedObject)
    if (!item) return
    const items = canvasItems.map(object => object.id === item.id ? object.with({ value }) : object)
    updateElements(items, item instanceof Operator ? { operator: value } : { style: value })
  }
  // Resizes a selected answer space or divider if there is room.
  function resizeAnswerObject(dimension, rawValue) {
    const selected = canvasItems.find(object => object.id === selectedObject && ['answer','bar'].includes(object.type))
    if (!selected) return
    const value = Math.max(40, Math.min(dimension === 'width' ? canvasWidth : canvasHeight, Number(rawValue) || 40))
    const width = dimension === 'width' ? value : selected.width
    const height = dimension === 'height' ? value : selected.height
    const collision = canvasItems.some(item => {
      let overlaps = false
      if (item.id !== selected.id) {
        const otherWidth = item.width ?? (item.type === 'operand' ? 72 : item.type === 'operator' ? 48 : 108)
        const otherHeight = item.height ?? (item.type === 'style' ? 32 : 48)
        const dx = Math.abs(selected.x - item.x) * canvasWidth / 100
        const dy = Math.abs(selected.y - item.y) * canvasHeight / 100
        overlaps = dx < (width + otherWidth) / 2 - 1 && dy < (height + otherHeight) / 2 - 1
      }
      return overlaps
    })
    if (collision) {
      setError('That size overlaps another object. Make it smaller or move it.')
    } else {
      setTemplate(current => current.with({ canvasItems: current.canvasItems.map(item => item.id === selected.id ? item.with({ [dimension]: value }) : item) }))
      setError('')
    }
  }
  // Registers pointer listeners for canvas and palette dragging.
  useEffect(() => {
    // Tracks pointer movement and updates the drag preview.
    const onMove = event => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3) drag.moved = true
      if (drag.moved) {
        const item = drag.id && canvasItems.find(object => object.id === drag.id)
        const label = item?.label ?? (drag.payload === 'operator' ? 'Operator' : drag.payload.split(':')[1])
        setDragPreview({ item, label, x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY })
      }
    }
    // Finishes the drag and applies the drop when appropriate.
    const finishDrag = (event, cancelled = false) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      dragRef.current = null
      if (!cancelled) {
        if (!drag.moved) {
          if (drag.id) setSelectedObject(drag.id)
        } else {
          const canvas = canvasRef.current
          const target = canvas?.ownerDocument.elementFromPoint(event.clientX, event.clientY)
          if (canvas?.contains(target)) {
            const rect = canvas.getBoundingClientRect()
            // Convert the dragged center from viewport coordinates to canvas layout pixels.
            const scaleX = rect.width / canvas.offsetWidth
            const scaleY = rect.height / canvas.offsetHeight
            const x = (event.clientX - drag.offsetX - rect.left) / scaleX - canvas.clientLeft
            const y = (event.clientY - drag.offsetY - rect.top) / scaleY - canvas.clientTop
            commitCanvasDrop(drag.payload, x, y, !event.shiftKey)
          }
        }
      }
      setDragPreview(null)
    }
    const onUp = event => finishDrag(event)
    const onCancel = event => finishDrag(event, true)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  })
  // Opens a read-only preview from the saved catalog snapshot.
  function previewCatalogItem(item) {
    try {
      setCatalogPreview({ item, worksheet: Worksheet.fromItem(item) })
      setModal('catalog-preview')
      setError('')
    } catch (error) {
      toast(error.message)
    }
  }

  // Opens an independent draft or generates fresh problems from the catalog design.
  function openCatalogItem(item, action) {
    try {
      const copy = copyCatalogItem(item)
      const source = Worksheet.fromItem(copy)
      const isDesign = copy.kind === 'Problem design'
      const next = action === 'generate' && copy.problems
        ? source.regenerate(copy.count)
        : source
      const nextTitle = copy.title || copy.name
      if (isDesign && (action === 'copy' || action === 'edit-publication')) {
        setEditingPublication(null)
        setTemplate(source.template)
        setDesignTitle(nextTitle)
        setEditorSavedDesign(null)
        setSelectedObject(source.template.canvasItems.find(element => element instanceof Operand)?.id || '')
        copiedDesignId.current = copy.id
        navigate('Design a Problem')
      } else {
        const draft = isDesign ? new Worksheet([{
          ...next.sources[0], label: nextTitle,
        }], next.problems) : next
        openWorksheet(draft, nextTitle)
        copiedWorksheetId.current = copy.id
        setShowAnswers(copy.showAnswers === true)
        navigate('Create worksheet')
      }
      if (action === 'edit-publication') setEditingPublication(item)
      setModal(null)
      if (action === 'print') {
        window.cancelAnimationFrame(printRequest.current)
        printRequest.current = window.requestAnimationFrame(() => window.print())
      }
    } catch (error) {
      setError(error.message)
      toast(error.message)
    }
  }

  function openPublication(item = null) {
    setPublication(item ? { item } : activePublication ? { item: activePublication, replace: true } : null)
    setError('')
    setModal(profile ? 'publish' : 'profile')
  }

  function publishFromLibrary(item) {
    setPublication({ item, fromLibrary: true })
    setError('')
    setModal(profile ? 'publish' : 'profile')
  }

  function submitPublication(form) {
    try {
      const details = catalogDetails(Object.fromEntries(new FormData(form)))
      if (publication?.fromLibrary) {
        const { item } = publication
        return runStorageAction(async () => {
          setWorkspace(await accountRequest(`library/${item.id}/publish`, { method: 'POST', body: details }))
          setCatalogError('')
          setModal(null)
          toast(`${item.kind} published to the catalog.`)
        })
      } else if (publication && !publication.replace) {
        runStorageAction(async () => {
          const nextWorkspace = await writeAccountWork({ ...details, kind: publication.item.kind },
            `catalog/${publication.item.publicationId}`, 'PATCH', details)
          if (!nextWorkspace) return
          if (editingPublication?.id === publication.item.id) {
            setEditingPublication(nextWorkspace.published.find(item => item.id === publication.item.id))
          }
          setModal(null)
          toast('Catalog listing updated.')
        })
      } else {
        save(page === 'Design a Problem' ? 'Problem design' : 'Worksheet', details, publication?.item)
      }
    } catch (error) {
      setError(error.message)
    }
  }

  function unpublish(item) {
    return runStorageAction(async () => {
      setWorkspace(await accountRequest(`catalog/${item.publicationId}`, { method: 'DELETE' }))
      if (editingPublication?.id === item.id) setEditingPublication(null)
      toast('Removed from the public catalog.')
    }, toast)
  }

  // Saves the current work, optionally publishing a separate public snapshot.
  function save(kind, details, replacement) {
    const inEditor = page === 'Design a Problem'
    const workTitle = details?.title || (inEditor ? designTitle : title).trim()
    const copyId = inEditor && kind === 'Problem design' ? copiedDesignId
      : !inEditor && kind === 'Worksheet' ? copiedWorksheetId : null
    let request
    if (!workTitle) {
      setError('Enter a title before saving.')
    } else {
      try {
        let next = worksheet
        if (inEditor) next = generateEditorWorksheet()
        else if (kind === 'Problem design' && worksheet.sources.length > 1) {
          next = Worksheet.generate(worksheet.template, count, worksheet.layout)
        } else if (!details && problems.length !== count) {
          next = worksheet.regenerate(count)
        }
        const item = next.toItem({ title: workTitle, kind })
        if (kind === 'Worksheet') item.showAnswers = !inEditor && answers
        if (details) Object.assign(item, details)
        else if (copyId?.current) item.id = copyId.current
        request = runStorageAction(async () => {
          let savedItem
          if (profile && replacement) {
            item.id = replacement.publicationId
            const nextWorkspace = await writeAccountWork(item, `catalog/${item.id}`, 'PATCH', { ...details, item })
            if (nextWorkspace) {
              savedItem = item
              setEditingPublication(nextWorkspace.published.find(entry => entry.publicationId === item.id))
              setCatalogError('')
            }
          } else {
            savedItem = await saveLibraryWork(item, Boolean(details))
          }
          if (!savedItem) return
          if (!details) {
            if (copyId) copyId.current = null
            if (inEditor && kind === 'Problem design') {
              setEditorSavedDesign({ id: savedItem.id, template: design, title: designTitle })
            }
          }
          setModal(null)
          toast(replacement ? 'Catalog publication updated.' : details
            ? `${kind} published to the catalog.` : `${kind} saved to your library.`)
        })
      } catch (error) {
        setError(error.message)
      }
    }
    return request
  }
  // Removes an item from the current library.
  function remove(id) {
    return runStorageAction(async () => {
      if (profile) {
        setWorkspace(await accountRequest(`library/${id}`, { method: 'DELETE' }))
      } else {
        updateGuestLibrary(read('mf-saved', []).filter(item => item.id !== id))
      }
      toast('Removed from your library.')
    }, toast)
  }
  const ownPublications = published.filter(item => item.publicationId)
  const catalog = filterCatalog([...published, ...legacyPublicItems, ...examples], { search, category, grade, tab, sort })
  // Signs in or registers an account and loads its workspace.
  function authenticate(form, register) {
    const body = Object.fromEntries(new FormData(form))
    return runStorageAction(async () => {
      setWorkspace(await workspaceRequest(register ? 'register' : 'login', { method: 'POST', body }))
      setModal(null)
      toast(register ? 'Your account is ready.' : 'Signed in.')
    })
  }
  // Ends the current session and returns to the guest workspace.
  function signOut() {
    return runStorageAction(async () => {
      setWorkspace(await accountRequest('logout', { method: 'POST' }))
      const initial = defaultWorksheet()
      openWorksheet(initial, initial.template.name)
      setModal(null)
      navigate('Overview')
      toast('Signed out.')
    })
  }
  // Copies eligible browser-saved items into the signed-in library.
  function importBrowserWork() {
    return runStorageAction(async () => {
      let imported = false
      for (const item of importable) {
        const result = await writeAccountWork(item, 'library', 'POST', {
          item: { ...item, importedBrowserItemId: item.id }, publish: false,
        })
        if (result) imported = true
      }
      if (imported) toast('Browser work copied to your private library.')
    }, toast)
  }
  // Removes a canvas object and clears its selection when needed.
  function removeCanvasItem(id) {
    updateElements(canvasItems.filter(item => item.id !== id))
    if (selectedObject === id) setSelectedObject('')
  }
  return {
    page, design, designTitle, setDesignTitle, title, setTitle, count, setCount, problems,
    openSavedWork, useTemplate: openInWorksheetGenerator,
    worksheetTemplate: worksheet.template, setWorksheetPresentation, regenerateWorksheet,
    worksheetSources: worksheet.sources, sourceOptions, addWorksheetSource, removeWorksheetSource, changeProblemSource,
    category, setCategory, catalogError, catalogLoading: loading || catalogRefreshing, refreshCatalog, ownPublications,
    catalogPreview, previewCatalogItem, openCatalogItem, publication, activePublication, openPublication, publishFromLibrary, submitPublication, unpublish,
    answerKey: answers ? worksheet.answerKey : null, selectedObject, selectCanvasItem: setSelectedObject, dragPreview, canvasRef, canvasGridSize, canvasLayout, canvasItems, setExpression, addOperand, addOperator, updateFractionSettings, answers, setAnswers, saved, profile, modal, setModal, notice, search, setSearch, grade, setGrade, sort, setSort, tab, setTab, error, setError, help, setHelp, toast, navigate, renameOperand, updateOperandSettings, generateFromCanvas, changeOperand, beginCanvasDrag, beginPaletteDrag, updateSelectedObject, resizeAnswerObject, save, remove, catalog, authenticate, signOut, openAccount, importBrowserWork, importableCount: importable.length, busy: busy || loading, removeCanvasItem
  }
}
