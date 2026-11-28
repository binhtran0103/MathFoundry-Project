import assert from 'node:assert/strict'
import test from 'node:test'
import { ProblemTemplate, Worksheet } from '../src/models/worksheet.js'

// A has one legal value. Only one of B's random candidates divides it.
test('a later source is drawn compatibly and its stable reference survives renaming and storage', () => {
  const base = new ProblemTemplate()
  const [a, b] = base.operandItems
  const design = base.with({
    canvasItems: base.canvasItems.map(item => item === a ? a.withSettings({ multipleOf: b.id, min: 14, max: 14 }) :
      item === b ? b.withSettings({ min: 6, max: 8 }) : item),
  }).renameOperand(b.id, 'DIVISOR')
  const sheet = Worksheet.generate(design, 8)
  const record = sheet.toItem({ title: 'Multiples', kind: 'Worksheet' })
  const restored = Worksheet.fromItem(JSON.parse(JSON.stringify(record)))
  for (const problem of restored.problems) assert.deepEqual(problem.values, { DIVISOR: 7, A: 14 })
  assert.equal(restored.template.operandItems[0].constraint.multipleOf, b.id)
  assert.throws(() => restored.changeOperand(0, 'DIVISOR', 6), /No values/)
})

// Editing a source updates every affected multiple and preserves the fraction comparison.
test('fraction parts and standalone operands can form a dependency chain', () => {
  const base = new ProblemTemplate().appendOperand(700, 'fraction')
  const [a, b, n, d] = base.operandItems
  const group = base.canvasItems.at(-1)
  const design = base.with({
    rule: 'A + B + (C / D)',
    canvasItems: base.canvasItems.map(item => item === group ? group.with({
      relation: 'greater',
      numerator: n.withSettings({ multipleOf: d.id, min: 2, max: 20 }),
      denominator: d.withSettings({ multipleOf: b.id, min: 1, max: 10 }),
    }) : item === b ? b.withSettings({ mode: 'fixed', value: 3 }) : item),
  })
  const sheet = Worksheet.generate(design, 1)
  const edited = sheet.changeOperand(0, 'B', 5)
  const values = edited.problems[0].values
  assert.equal(values.D % 5, 0)
  assert.equal(values.C % values.D, 0)
  assert.ok(values.C > values.D)
  assert.equal(values[a.value], sheet.problems[0].values[a.value])
  assert.throws(() => edited.changeOperand(0, 'D', 4), /No values/)
  const rerolled = edited.changeOperand(0, 'C').problems[0].values
  assert.equal(rerolled.C % values.D, 0)
})

// Invalid reference graphs should report configuration errors before drawing values.
test('cycles and unavailable source operands have explicit errors', () => {
  const base = new ProblemTemplate()
  const [a, b] = base.operandItems
  const cyclic = base.with({ canvasItems: [a.withSettings({ multipleOf: b.id }), b.withSettings({ multipleOf: a.id })] })
  assert.throws(() => Worksheet.generate(cyclic, 1), /cycle/)
  const missing = base.with({ canvasItems: base.mapOperand(a.id, item => item.withSettings({ multipleOf: 'missing' })) })
  assert.throws(() => Worksheet.generate(missing, 1), /available operand/)
})
