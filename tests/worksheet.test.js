import assert from 'node:assert/strict'
import test from 'node:test'
import { Operand, OperandConstraint, Operator, ProblemElement } from '../src/models/problemElements.js'
import { AnswerKey, ProblemInstance, ProblemTemplate, Worksheet, initialDesign, solveExpression } from '../src/models/worksheet.js'

// Creates a test template with fixed operands and an addition rule.
function fixedAddition(operandCount) {
  let template = new ProblemTemplate()
  for (let index = 2; index < operandCount; index++) template = template.appendOperand(template.canvasWidth || 700)
  const operands = template.canvasItems.filter(item => item instanceof Operand)
  template = template.with({
    canvasItems: template.canvasItems.map(item => item instanceof Operand
      ? item.withSettings({ mode: 'fixed', value: 1 })
      : item),
    rule: operands.map(item => item.value).join(' + '),
    expressionEdited: true,
  })
  return { template, operands }
}

test('operands are distinct elements and continue beyond Z', () => {
  const { template, operands } = fixedAddition(32)
  assert.equal(operands[25].value, 'Z')
  assert.equal(operands[26].value, 'AA')
  assert.equal(new Set(operands.map(item => item.id)).size, 32)
  assert.ok(operands.every(item => item instanceof ProblemElement && item.constraint instanceof OperandConstraint))
  assert.ok(template.canvasWidth > 700)
  assert.equal(Worksheet.generate(template, 6).answerKey.answerAt(0), 32)

  const withoutLast = template.withElements(template.canvasItems.slice(0, -1))
  const appended = withoutLast.appendOperand(template.canvasWidth)
  assert.equal(appended.canvasItems.at(-1).value, 'AG')
  assert.equal(appended.rule, template.rule)
})

test('a worksheet round trips with shared layout, operand settings, and editable instances', () => {
  const { template } = fixedAddition(28)
  const sheet = Worksheet.generate(template, 6).changeOperand(0, 'AB', 9)
  const payload = JSON.parse(JSON.stringify(sheet.toItem({ title: 'Many operands', kind: 'Worksheet' })))
  assert.equal(payload.layout.items, undefined)
  assert.ok(payload.problems.every(problem => problem.layout === undefined))

  const restored = Worksheet.fromItem(payload)
  assert.ok(restored.template.canvasItems[1] instanceof Operator)
  assert.ok(restored.template.canvasItems.at(-1) instanceof Operand)
  assert.ok(restored.problems[0] instanceof ProblemInstance)
  assert.ok(restored.answerKey instanceof AnswerKey)
  assert.equal(restored.problems[0].layout.items, restored.template.canvasItems)
  assert.equal(restored.answerKey.answerAt(0), 36)
  assert.equal(restored.answerKey.answerAt(1), 28)
  assert.equal(restored.changeOperand(0, 'AB').answerKey.answerAt(0), 28)
})

test('a saved design keeps its worksheet canvas dimensions when reopened for editing', () => {
  const template = new ProblemTemplate()
  const sheet = Worksheet.generate(template, 6, template.layout(515, 280))
  const saved = JSON.parse(JSON.stringify(sheet.toItem({ title: 'Custom canvas', kind: 'Problem design' })))
  assert.equal(saved.design.canvasWidth, undefined)
  assert.equal(saved.design.canvasHeight, undefined)

  const reopened = ProblemTemplate.fromItem(saved)
  assert.deepEqual(reopened.layout(), Worksheet.fromItem(saved).layout)
  const expanded = reopened.appendOperand(reopened.layout().canvasWidth)
  const layout = expanded.layout()
  assert.ok(layout.canvasWidth > 515)
  assert.equal(layout.canvasHeight, 280)
  for (const [index, item] of reopened.canvasItems.entries()) {
    assert.ok(Math.abs(layout.items[index].x * layout.canvasWidth - item.x * 515) < 1e-8)
  }
})

test('mixed worksheets alternate designs and retain manual assignments across regeneration and storage', () => {
  const { template: addition } = fixedAddition(2)
  const { template: sum } = fixedAddition(3)
  const product = sum.with({ rule: 'A * (B + C)', style: 'vertical' })
    .with({ canvasItems: sum.canvasItems.map(item => item.value === 'A'
      ? item.withSettings({ mode: 'fixed', value: 5 })
      : item) })
  const productLayout = product.layout(850, 310)
  const sheet = Worksheet.generateFromSources([
    { template: addition, layout: addition.layout(), label: 'Addition' },
    { template: product, layout: productLayout, label: 'Products and sums' },
  ], 4)
  assert.deepEqual(sheet.answerKey.solutions, [2, 10, 2, 10])
  const edited = sheet.changeProblemSource(0, 1).changeOperand(0, 'C', 3)
  assert.equal(edited.problems[1], sheet.problems[1])
  assert.deepEqual(edited.answerKey.solutions, [20, 10, 2, 10])
  assert.equal(edited.problems[0].layout, productLayout)

  const saved = JSON.parse(JSON.stringify(edited.toItem({ title: 'Mixed review', kind: 'Worksheet' })))
  assert.equal(saved.additionalSources[0].layout.items, undefined)
  assert.equal(saved.problems[0].expression, undefined)
  const restored = Worksheet.fromItem(saved)
  assert.equal(restored.sources[1].label, 'Products and sums')
  assert.equal(restored.problems[0].layout.canvasHeight, 310)
  assert.equal(restored.changeOperand(0, 'A').answerKey.answerAt(0), 20)
  const regenerated = restored.regenerate(6)
  assert.deepEqual(regenerated.problems.map(problem => problem.sourceIndex), [1, 1, 0, 1, 0, 1])
  assert.deepEqual(regenerated.answerKey.solutions, [10, 10, 2, 10, 2, 10])
})

test('legacy worksheet records restore their operand settings and saved values', () => {
  const item = {
    design: {
      ...initialDesign,
      rule: 'A + B + C',
      operands: { C: { mode: 'fixed', value: 7 } },
      canvasItems: [
        { id: 'a', type: 'operand', value: 'A', x: 10, y: 50 },
        { id: 'plus-1', type: 'operator', value: '+', x: 30, y: 50 },
        { id: 'b', type: 'operand', value: 'B', x: 50, y: 50 },
        { id: 'plus-2', type: 'operator', value: '+', x: 70, y: 50 },
        { id: 'c', type: 'operand', value: 'C', x: 90, y: 50 },
      ],
    },
    problems: [{ values: { A: 2, B: 3, C: 10 }, expression: 'A + B + C', answer: 15 }],
  }
  const sheet = Worksheet.fromItem(item)
  assert.equal(sheet.template.canvasItems.at(-1).constraint.value, 7)
  assert.equal(sheet.answerKey.answerAt(0), 15)
  assert.equal(sheet.changeOperand(0, 'C').answerKey.answerAt(0), 12)

  const binary = Worksheet.fromItem({ design: initialDesign, problems: [{ a: 6, b: 8 }] })
  assert.equal(binary.answerKey.answerAt(0), 14)
})

test('expression parsing distinguishes adjacent operands from multi-letter labels', () => {
  assert.equal(solveExpression('AA + B * C ^ 2', { AA: 1, B: 2, C: 3 }), 19)
  assert.equal(solveExpression('2 ^ 3 ^ 2', {}), 512)
  assert.throws(() => solveExpression('A B + AB', { A: 1, B: 2, AB: 3 }), /operator between operands/)
})

test('worksheet expressions can omit operands from the canvas', () => {
  const { template } = fixedAddition(3)
  const sheet = Worksheet.generate(template.with({ rule: 'A + B' }), 1)
  assert.deepEqual(sheet.problems[0].values, { A: 1, B: 1, C: 1 })
  assert.equal(sheet.answerKey.answerAt(0), 2)
})

test('renaming a worksheet operand preserves its identity, values, and answer', () => {
  const template = new ProblemTemplate().renameOperand('operand-b', 'AB').with({ rule: 'a + AB + a' })
  const sheet = Worksheet.generate(template, 6).changeOperand(0, 'A', 11)
  const renamed = sheet.renameOperand('operand-a', ' total1 ')
  assert.equal(renamed.template.rule, 'TOTAL1 + AB + TOTAL1')
  assert.equal(renamed.template.canvasItems[0].id, 'operand-a')
  assert.equal(renamed.template.canvasItems[0].constraint.min, template.canvasItems[0].constraint.min)
  assert.equal(renamed.problems[0].layout.items[0].value, 'TOTAL1')
  assert.equal(renamed.problems[0].values.TOTAL1, 11)
  assert.equal(Object.hasOwn(renamed.problems[0].values, 'A'), false)
  assert.equal(renamed.problems[0].solve(), sheet.problems[0].solve())
  const saved = JSON.parse(JSON.stringify(renamed.toItem({ title: 'Custom IDs', kind: 'Worksheet' })))
  assert.equal(Worksheet.fromItem(saved).problems[0].values.TOTAL1, 11)
  assert.throws(() => sheet.renameOperand('operand-a', 'ab'), /already in use/)
  assert.throws(() => sheet.renameOperand('operand-a', '1 total'), /Start with a letter/)
})

test('answer calculation follows arithmetic precedence and resolves custom operand IDs', () => {
  const values = { LEFT1: 8, B: 3, C: 2 }
  assert.equal(solveExpression('left1 − B * C + 4 / C', values), 4)
  assert.equal(solveExpression('(left1 − B) * (C + 4) / C', values), 15)
  assert.equal(solveExpression('-C ^ B ^ C', values), -512)
  assert.equal(solveExpression('C ^ -B', values), 0.125)
})

test('answer keys calculate from current values and leave only unavailable answers blank', () => {
  const sheet = Worksheet.fromItem({
    design: { ...initialDesign, rule: 'A / B' },
    problems: [
      { a: 8, b: 2, answer: 999 },
      { a: 8, b: 0, answer: 999 },
      { a: 8 },
      { a: 8, b: 2, expression: 'A + (B' },
      { a: 0, b: 2 },
      { a: 8, b: null, expression: 'A + B' },
    ],
  })
  assert.deepEqual(sheet.answerKey.solutions, [4, null, null, null, 0, null])
  const fixed = sheet.changeOperand(1, 'B', '4')
  assert.deepEqual(fixed.answerKey.solutions, [4, 2, null, null, 0, null])
  const blank = fixed.changeOperand(1, 'B', '')
  assert.equal(blank.problems[1].values.B, null)
  assert.equal(blank.answerKey.answerAt(1), null)
  assert.equal(sheet.problems[1].values.B, 0)
})

test('generated problems can retain their values when the solution is unavailable', () => {
  const template = new ProblemTemplate({
    ...initialDesign,
    rule: 'A / B',
    b: { mode: 'fixed', value: 0 },
  })
  const sheet = Worksheet.generate(template, 2)
  assert.deepEqual(sheet.answerKey.solutions, [null, null])
  const repaired = sheet.changeOperand(0, 'B', 2)
  assert.deepEqual(repaired.answerKey.solutions, [sheet.problems[0].values.A / 2, null])
})

// Compare complete expressions before rounding their numeric answers for display.
test('equality compares fractions and arithmetic on both sides', () => {
  assert.equal(solveExpression('(A / B) = (C / D)', { A: 2, B: 3, C: 4, D: 6 }), true)
  assert.equal(solveExpression('0.1 + 0.2 = 0.3', {}), true)
  assert.equal(solveExpression('2 + 3 = 10 / 2 = 6 - 1', {}), true)
  assert.equal(solveExpression('1 / 3 = 0.3333', {}), false)
  assert.throws(() => solveExpression('1 =', {}))
  assert.throws(() => solveExpression('1 = 2 = 3 / 0', {}))
})

// Changing the canvas operator creates an equality whose answer survives edits and saving.
test('an equality worksheet restores a false answer and recalculates it after an edit', () => {
  const base = new ProblemTemplate()
  const design = base.withElements(base.canvasItems.map(item => item instanceof Operator
    ? item.with({ value: '=' })
    : item.withSettings({ mode: 'fixed', value: item.value === 'A' ? 2 : 3 })))
  const sheet = Worksheet.generate(design, 1)
  const record = sheet.toItem({ title: 'Check equality', kind: 'Worksheet' })
  const restored = Worksheet.fromItem(JSON.parse(JSON.stringify(record)))
  assert.equal(design.rule, 'A = B')
  assert.equal(restored.answerKey.answerAt(0), false)
  assert.equal(restored.changeOperand(0, 'B', 2).answerKey.answerAt(0), true)
})
