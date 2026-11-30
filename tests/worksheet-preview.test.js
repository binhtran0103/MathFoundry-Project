import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { ProblemTemplate, Worksheet, initialDesign } from '../src/models/worksheet.js'

function findElement(node, predicate) {
  let result
  if (Array.isArray(node)) {
    for (const child of node) {
      result = findElement(child, predicate)
      if (result) break
    }
  } else if (node?.props) {
    result = predicate(node) ? node : findElement(node.props.children, predicate)
  }
  return result
}

test('the problem editor accepts a formula and the worksheet recalculates its read-only value', async () => {
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  try {
    const { default: ProblemEditorView } = await server.ssrLoadModule('/src/views/ProblemEditorView.jsx')
    const { default: WorksheetGeneratorView } = await server.ssrLoadModule('/src/views/WorksheetGeneratorView.jsx')
    let design = new ProblemTemplate()
    const [a] = design.operandItems
    const editor = () => ProblemEditorView({ controller: {
      design, designTitle: design.name, selectedObject: a.id,
      canvasLayout: design.layout(), canvasItems: design.canvasItems,
      updateOperandSettings: (id, patch) => {
        design = design.with({ canvasItems: design.mapOperand(id, item => item.withSettings(patch)) })
      },
    } })
    const field = (view, label) => findElement(view, node => node.props['aria-label'] === label)
    field(editor(), 'Operand A generation mode').props.onChange({ target: { value: 'formula' } })
    field(editor(), 'Operand A value formula').props.onChange({ target: { value: '2*B' } })
    let sheet = Worksheet.generate(design, 1)
    const preview = () => WorksheetGeneratorView({ controller: {
      worksheetTemplate: sheet.template, problems: sheet.problems,
      changeOperand: (...args) => { sheet = sheet.changeOperand(...args) },
    } })
    field(preview(), 'Problem 1 operand B').props.onChange({ target: { value: '12' } })
    const calculated = field(preview(), 'Problem 1 operand A')
    assert.equal(calculated.props.readOnly, true)
    assert.equal(calculated.props.value, 24)
    assert.equal(sheet.answerKey.answerAt(0), 36)
  } finally {
    await server.close()
  }
})

test('the add-design picker offers only problem designs saved to the current library', async () => {
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    const { default: useWorksheetController } = await server.ssrLoadModule('/src/controllers/useWorksheetController.js')
    const { default: WorksheetGeneratorView } = await server.ssrLoadModule('/src/views/WorksheetGeneratorView.jsx')
    let saved = []
    const items = {
      get 'mf-saved'() { return saved },
      'mf-public': [{ id: 'public-design', title: 'Public design', kind: 'Problem design' }],
    }
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: { getItem: key => JSON.stringify(items[key] ?? null) },
    })

    function Picker() {
      const view = WorksheetGeneratorView({ controller: useWorksheetController() })
      return findElement(view, node => node.props['aria-label'] === 'Add problem design')
    }
    const markup = () => renderToStaticMarkup(createElement(Picker))
    assert.match(markup(), /<select[^>]* disabled=""/)
    saved = [
      { id: 'saved-design', title: 'My saved design', kind: 'Problem design' },
      { id: 'saved-worksheet', title: 'My saved worksheet', kind: 'Worksheet' },
    ]
    const picker = markup()
    assert.deepEqual([...picker.matchAll(/<option\b[^>]*>([^<]+)<\/option>/g)].map(match => match[1]),
      ['Add a problem design', 'My saved design'])
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    await server.close()
  }
})

test('the worksheet switch reveals the current answers in the printable preview', async () => {
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  try {
    const { default: WorksheetGeneratorView } = await server.ssrLoadModule('/src/views/WorksheetGeneratorView.jsx')
    const design = new ProblemTemplate({
      ...initialDesign,
      a: { mode: 'random', min: 2, max: 3, multiple: 1 },
      b: { mode: 'fixed', value: 4 },
    })
    const layout = design.layout()
    const customLayout = {
      ...layout,
      items: [...layout.items, { id: 'answer', type: 'answer', x: 90, y: 75 }],
    }
    let sheet = Worksheet.fromItem({
      design,
      problems: [{ a: 2, b: 4, layout: customLayout }, { a: 3, b: 4 }],
    })
    let answers = false
    let count = 2
    const render = () => WorksheetGeneratorView({
      controller: {
        count, title: 'Practice', problems: sheet.problems, worksheetTemplate: sheet.template,
        answers, answerKey: answers ? sheet.answerKey : null,
        setAnswers: show => { answers = show },
        changeOperand: (...args) => { sheet = sheet.changeOperand(...args) },
        regenerateWorksheet: () => { sheet = Worksheet.generate(sheet.template, count, sheet.layout) },
      },
    })
    const click = predicate => findElement(render(), predicate).props.onClick()
    const markup = () => renderToStaticMarkup(render())
    const toggle = node => node.props.role === 'switch'
    const original = sheet.problems
    const hidden = markup()
    assert.match(hidden, /aria-checked="false"/)
    assert.match(hidden, /snapshot-answer-space"[^>]*><\/div>/)
    assert.doesNotMatch(hidden, /class="snapshot-answer"/)

    click(toggle)
    assert.match(markup(), /aria-checked="true"/)
    assert.match(markup(), /snapshot-answer-space"[^>]*>6<\/div>/)
    assert.match(markup(), /class="snapshot-answer">Answer 7<\/div>/)
    assert.equal(sheet.problems, original)
    click(toggle)
    assert.equal(markup(), hidden)
    assert.equal(sheet.problems, original)

    click(toggle)
    const operand = findElement(render(), node => node.props['aria-label'] === 'Problem 1 operand A')
    operand.props.onChange({ target: { value: '3' } })
    assert.match(markup(), /snapshot-answer-space"[^>]*>7<\/div>/)
    click(node => node.props.title === 'Reroll operand A')
    assert.match(markup(), /snapshot-answer-space"[^>]*>6<\/div>/)

    for (count of [3, 1]) {
      click(node => node.props.className === 'secondary full')
      const displayed = [...markup().matchAll(/class="snapshot-answer">Answer (\d+)<\/div>/g)]
        .map(match => Number(match[1]))
      assert.equal(displayed.length, count)
      assert.deepEqual(displayed, sheet.problems.map(problem => problem.values.A + problem.values.B))
    }
  } finally {
    await server.close()
  }
})

test('operand and fraction drag previews match their canvas contents and size', async () => {
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  try {
    const { default: ProblemEditorView } = await server.ssrLoadModule('/src/views/ProblemEditorView.jsx')
    const base = new ProblemTemplate().withElements([]).appendOperand(700, 'fraction')
    const [fraction] = base.canvasItems
    const [operand] = new ProblemTemplate().operandItems
    const items = [operand.with({ value: 'LongOperandLabel', x: fraction.x, y: fraction.y }),
      ...[null, 'numerator', 'denominator'].map(answerPart => fraction.with({ answerPart }))]
    for (const element of items) {
      const design = base.withElements([element])
      const canvasLayout = design.layout()
      const [item] = canvasLayout.items
      const view = ProblemEditorView({ controller: {
        design, canvasLayout, canvasItems: canvasLayout.items,
        dragPreview: { item, label: item.label, x: 240, y: 180 },
      } })
      const placed = findElement(view, node => node.props['data-canvas-id'] === item.id)
      const preview = findElement(view, node => node.props.className?.includes('canvas-object-drag-preview'))
      assert.equal(preview.props['aria-hidden'], 'true')
      assert.ok(preview.props.className.split(' ').includes(item.type + '-object'))
      assert.equal(preview.props.style.width, placed.props.style.width)
      assert.equal(preview.props.style.height, placed.props.style.height)
      assert.equal(renderToStaticMarkup(preview.props.children), renderToStaticMarkup(placed.props.children))
    }
  } finally {
    await server.close()
  }
})

// Check the printable positions on a non-square canvas with unequal operand lengths.
test('a fraction centers both worksheet values equally far above and below its bar', async () => {
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  try {
    const { default: WorksheetGeneratorView } = await server.ssrLoadModule('/src/views/WorksheetGeneratorView.jsx')
    const design = new ProblemTemplate().withElements([]).appendOperand(900, 'fraction')
    const sheet = Worksheet.generate(design, 1, design.layout(900, 350))
      .changeOperand(0, 'A', 7).changeOperand(0, 'B', 125)
    const preview = WorksheetGeneratorView({ controller: {
      worksheetTemplate: design, problems: sheet.problems,
    } })
    const [group] = design.canvasItems
    const position = id => findElement(preview, node => node.key === id).props.style
    const numerator = position(group.numerator.id)
    const denominator = position(group.denominator.id)
    const bar = position(group.id)
    assert.equal(numerator.left, bar.left)
    assert.equal(denominator.left, bar.left)
    assert.equal(numerator.height, denominator.height)
    const above = parseFloat(bar.top) - parseFloat(numerator.top)
    const below = parseFloat(denominator.top) - parseFloat(bar.top)
    assert.ok(above > 0 && Math.abs(above - below) < 1e-9)
    assert.equal(bar.width, numerator.width)
    assert.ok(parseFloat(bar.height) < parseFloat(numerator.height))
  } finally {
    await server.close()
  }
})

// Both answer slots use the teacher's formula and survive a save/load cycle.
test('the fraction answer space shows the algebraic solution only on the answer key', async () => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  try {
    const { default: WorksheetGeneratorView } = await server.ssrLoadModule('/src/views/WorksheetGeneratorView.jsx')
    const base = new ProblemTemplate().withElements([]).appendOperand(700, 'fraction').appendOperand(700, 'fraction')
    const [left, right] = base.canvasItems
    const fixed = (operand, value) => operand.withSettings({ mode: 'fixed', value })
    for (const answerPart of ['numerator', 'denominator']) {
      const topBlank = answerPart === 'numerator'
      const design = base.withElements([
        left.with({ numerator: fixed(left.numerator, 1), denominator: fixed(left.denominator, 2) }),
        new ProblemTemplate().canvasItems[1].with({ value: '=', x: (left.x + right.x) / 2 }),
        right.with({ answerPart, numerator: fixed(right.numerator, 2), denominator: fixed(right.denominator, 4) }),
      ]).with({ rule: topBlank ? 'A * D / B' : 'C * B / A', expressionEdited: true })
      const record = Worksheet.generate(design, 1).toItem({ title: 'Missing fraction part', kind: 'Worksheet' })
      const sheet = Worksheet.fromItem(JSON.parse(JSON.stringify(record)))
      assert.equal(Object.hasOwn(sheet.problems[0].values, right[answerPart].value), false)
      for (const answers of [false, true]) {
        const view = WorksheetGeneratorView({ controller: {
          worksheetTemplate: sheet.template, problems: sheet.problems,
          answers, answerKey: answers ? sheet.answerKey : null,
        } })
        const space = findElement(view, node => node.key === right[answerPart].id)
        assert.match(space.props.className, /snapshot-answer-space/)
        assert.equal(space.props.children, answers ? (topBlank ? 2 : 4) : null)
        assert.equal(findElement(view, node => node.props.className === 'snapshot-answer'), undefined)
      }
    }
  } finally {
    await server.close()
  }
})

test('worksheet slot controls switch designs and stay out of read-only previews', async () => {
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  try {
    const { default: WorksheetGeneratorView } = await server.ssrLoadModule('/src/views/WorksheetGeneratorView.jsx')
    const addition = new ProblemTemplate()
    const fraction = addition.withElements([]).appendOperand(700, 'fraction')
    let sheet = Worksheet.generateFromSources([
      { template: addition, layout: addition.layout(), label: 'Addition' },
      { template: fraction, layout: fraction.layout(), label: 'Fractions' },
    ], 2)
    const render = previewOnly => WorksheetGeneratorView({ previewOnly, controller: {
      worksheetTemplate: sheet.template, worksheetSources: sheet.sources, problems: sheet.problems,
      changeProblemSource: (...args) => { sheet = sheet.changeProblemSource(...args) },
    } })
    const picker = (view, number) => findElement(view, node => node.props['aria-label'] === `Problem ${number} design`)
    const originalSecond = sheet.problems[1]
    assert.equal(picker(render(), 1).props.value, 0)
    assert.equal(picker(render(), 2).props.value, 1)
    picker(render(), 1).props.onChange({ target: { value: '1' } })
    assert.equal(picker(render(), 1).props.value, 1)
    assert.equal(sheet.problems[1], originalSecond)
    const markup = renderToStaticMarkup(render(true))
    assert.equal([...markup.matchAll(/class="snapshot-token snapshot-bar"/g)].length, 2)
    assert.doesNotMatch(markup, /problem-design-select/)
  } finally {
    await server.close()
  }
})

test('catalog previews render the saved worksheet and expose the print and copy actions', async () => {
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-preview-test',
    server: { middlewareMode: true, ws: false },
  })
  try {
    const { default: CatalogPreview } = await server.ssrLoadModule('/src/views/components/CatalogPreview.jsx')
    const design = new ProblemTemplate({
      ...initialDesign,
      a: { mode: 'fixed', value: 2 },
      b: { mode: 'fixed', value: 4 },
    })
    const original = Worksheet.generate(design, 2).changeOperand(0, 'A', 7)
    const item = { ...original.toItem({ title: 'Shared practice', kind: 'Worksheet' }), showAnswers: true }
    const actions = []
    const render = () => CatalogPreview({
      controller: {
        catalogPreview: { item, worksheet: Worksheet.fromItem(item) },
        openCatalogItem: (selected, action) => actions.push([selected.id, action]),
      },
    })
    const markup = renderToStaticMarkup(render())
    assert.match(markup, /Shared practice/)
    assert.match(markup, /readOnly="" value="7"/i)
    assert.match(markup, /class="snapshot-answer">Answer 11<\/div>/)
    assert.doesNotMatch(markup, /Reroll operand/)
    findElement(render(), node => node.type === 'button' && node.props.children === 'Print').props.onClick()
    findElement(render(), node => node.type === 'button' && node.props.children === 'Copy and Edit').props.onClick()
    assert.deepEqual(actions, [[item.id, 'print'], [item.id, 'copy']])

    item.showAnswers = false
    assert.doesNotMatch(renderToStaticMarkup(render()), /class="snapshot-answer"/)

    item.kind = 'Problem design'
    const problemMarkup = renderToStaticMarkup(render())
    assert.match(problemMarkup, /Solution expression/)
    assert.match(problemMarkup, /Use Problem/)
    assert.doesNotMatch(problemMarkup, />Print<\/button>/)
  } finally {
    await server.close()
  }
})
