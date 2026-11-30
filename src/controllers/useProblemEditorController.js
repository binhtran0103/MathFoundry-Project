// Manages the problem design draft, including canvas elements, operand settings, and the solution expression.
// Handles selection, dragging, and placement, and turns the design into worksheets or library items.

import { useEffect, useRef, useState } from 'react'
import { savedDesignKey } from '../models/library.js'
import { Operand, Operator, StyleItem } from '../models/problemElements.js'
import { Worksheet } from '../models/worksheet.js'

const canvasGridSize = 8

// Snaps to the center-aligned grid or a nearby object center, favoring objects on ties.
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

// Exposes the design, canvas state, and actions used by the problem editor.
export default function useProblemEditorController(initialTemplate, setError) {
  const [design, setTemplate] = useState(initialTemplate)
  const [designTitle, setDesignTitle] = useState(initialTemplate.name)
  const [editorSavedDesign, setEditorSavedDesign] = useState(null)
  const [selectedObject, setSelectedObject] = useState('operand-a')
  const [dragPreview, setDragPreview] = useState(null)
  const dragRef = useRef(null)
  const canvasRef = useRef(null)
  const revealElement = useRef(null)
  const copiedDesignId = useRef(null)
  const canvasLayout = design.layout(undefined, design.canvasHeight ?? 400)
  const { items: canvasItems, canvasWidth, canvasHeight } = canvasLayout

  // Loads a template and title, selects its first standalone operand, and records its saved or copied identity.
  function loadDesign(template, title, { savedDesign, copiedId } = {}) {
    setTemplate(template)
    setDesignTitle(title)
    setEditorSavedDesign(savedDesign ? { id: savedDesign.id, template, title } : null)
    setSelectedObject(template.canvasItems.find(item => item instanceof Operand)?.id || '')
    copiedDesignId.current = copiedId ?? null
  }

  // Generates a single-source worksheet, reusing the saved source if the design and title still match.
  function generateEditorWorksheet(count, savedDesigns = []) {
    const savedDesign = editorSavedDesign?.template === design && editorSavedDesign.title === designTitle
      ? savedDesigns.find(item => item.id === editorSavedDesign.id)
      : undefined
    const source = savedDesign ? {
      ...Worksheet.fromItem(savedDesign).sources[0],
      key: savedDesignKey(savedDesign.id),
      label: designTitle,
    } : {
      template: design, layout: canvasLayout, label: designTitle.trim() || 'Untitled problem',
    }
    return Worksheet.generateFromSources([source], count)
  }

  // Serializes the draft as the requested item type and preserves a catalog copy's ID when saving a private design.
  function createDesignItem(count, title, kind, publishing) {
    const item = generateEditorWorksheet(count).toItem({ title, kind })
    if (kind === 'Worksheet') item.showAnswers = false
    if (!publishing && kind === 'Problem design' && copiedDesignId.current) item.id = copiedDesignId.current
    return item
  }

  // Records the saved library identity and clears the temporary copy ID.
  function markDesignSaved(savedItem) {
    copiedDesignId.current = null
    setEditorSavedDesign({ id: savedItem.id, template: design, title: designTitle })
  }

  // Updates the solution expression and marks it as manually edited.
  function setExpression(rule) {
    setTemplate(current => current.with({ rule, expressionEdited: true }))
    setError('')
  }

  // Renames an operand and updates references in the solution expression and operand formulas.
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

  // Updates the canvas items, refreshes the automatic expression, and applies any additional template changes.
  function updateElements(items, patch) {
    setTemplate(current => current.withElements(items).with(patch))
    setError('')
  }

  // Adds an operand or fraction, selects it, and requests that it scroll into view.
  function addOperand(type = 'operand') {
    const next = design.appendOperand(canvasWidth, type)
    const { id } = next.canvasItems.at(-1)
    revealElement.current = id
    setTemplate(next)
    setSelectedObject(id)
    setError('')
  }

  // Applies settings to the fraction with the given ID, such as its answer part or numerator and denominator relation.
  function updateFractionSettings(id, patch) {
    setTemplate(current => current.with({
      canvasItems: current.canvasItems.map(item => item.id === id ? item.with(patch) : item),
    }))
  }
  // Scrolls horizontally to reveal a newly added operand, fraction, or operator.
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
  // Clamps the drop to the canvas, tries optional snapping, and applies the change if it avoids overlap.
  // Returns the ID of the placed object when the drop succeeds.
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
      // Keeps the object's center far enough from the left and right edges for its width.
      const clampX = x => Math.max(width / 2, Math.min(canvasWidth - width / 2, x))
      // Keeps the object's center far enough from the top and bottom edges for its height.
      const clampY = y => Math.max(height / 2, Math.min(canvasHeight - height / 2, y))
      const rawX = clampX(x)
      const rawY = clampY(y)
      const others = canvasItems.filter(item => item !== replaced).map(item => {
        const node = nodes.get(item.id)
        return { x: item.x * canvasWidth / 100, y: item.y * canvasHeight / 100, width: node.offsetWidth, height: node.offsetHeight }
      })
      // Checks whether an object at the proposed center would overlap another object.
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

  // Tries to place an operator midway between the first pair of adjacent operands or fractions.
  function addOperator() {
    // Identifies canvas elements that can sit on either side of an operator.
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
  // Tracks a drag on an existing object and records the pointer's offset from its center.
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
  // Tracks a drag from the palette with the new object's center at the pointer.
  function beginPaletteDrag(event, payload) {
    if (event.button !== 0 || dragRef.current) return
    event.preventDefault()
    dragRef.current = {
      pointerId: event.pointerId, payload, startX: event.clientX, startY: event.clientY,
      offsetX: 0, offsetY: 0, moved: false,
    }
    setDragPreview(null)
  }
  // Changes the selected operator or style value and updates the corresponding template setting.
  function updateSelectedObject(value) {
    const item = canvasItems.find(object => object.id === selectedObject)
    if (!item) return
    const items = canvasItems.map(object => object.id === item.id ? object.with({ value }) : object)
    updateElements(items, item instanceof Operator ? { operator: value } : { style: value })
  }
  // Clamps the requested dimension of an answer space or divider and rejects sizes that overlap other objects.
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
  // Registers window pointer listeners for canvas and palette dragging and removes them on cleanup.
  useEffect(() => {
    // Tracks the active pointer and shows a drag preview once it moves more than three pixels.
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
    // Selects an existing object on a click, commits an in-canvas drop, or clears a cancelled drag.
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
    // Processes a pointer release as a click or drop.
    const onUp = event => finishDrag(event)
    // Abandons the active drag when the browser cancels the pointer.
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

  // Removes a canvas object and clears its selection when needed.
  function removeCanvasItem(id) {
    updateElements(canvasItems.filter(item => item.id !== id))
    if (selectedObject === id) setSelectedObject('')
  }

  return {
    design, designTitle, setDesignTitle, selectedObject, selectCanvasItem: setSelectedObject,
    dragPreview, canvasRef, canvasGridSize, canvasLayout, canvasItems,
    setExpression, renameOperand, updateOperandSettings, updateFractionSettings, addOperand, addOperator,
    beginCanvasDrag, beginPaletteDrag, updateSelectedObject, resizeAnswerObject, removeCanvasItem,
    loadDesign, generateEditorWorksheet, createDesignItem, markDesignSaved,
  }
}
