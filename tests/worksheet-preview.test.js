import assert from 'node:assert/strict'
import test from 'node:test'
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
        worksheetDesignSelection: '', savedDesignOptions: [],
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
      worksheetTemplate: design, problems: sheet.problems, savedDesignOptions: [],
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
