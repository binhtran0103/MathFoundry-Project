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
  assert.equal(rerolled.B, values.B)
  assert.equal(rerolled.D, values.D)
  assert.equal(rerolled.C % rerolled.D, 0)
  assert.ok(rerolled.C > rerolled.D)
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

test('formulas follow multiple references, update after edits, and survive renaming and storage', () => {
  const base = new ProblemTemplate().appendOperand(700)
  const settings = {
    A: { mode: 'formula', formula: 'b' },
    B: { min: 3, max: 4 },
    C: { mode: 'formula', formula: '2*A + B / 2' },
  }
  const design = base.with({
    rule: 'A + B + C',
    canvasItems: base.mapOperands(item => item.withSettings(settings[item.value])),
  })
  const sheet = Worksheet.generate(design, 1).renameOperand(base.operandItems[1].id, 'RATE')
  const saved = JSON.parse(JSON.stringify(sheet.toItem({ title: 'Formulas', kind: 'Problem design' })))
  const restored = Worksheet.fromItem(saved)
  assert.equal(restored.template.operandItems[0].constraint.formula, 'RATE')
  assert.equal(restored.template.operandItems[2].constraint.formula, '2*A + RATE / 2')
  const initial = restored.problems[0].values.RATE
  const rerolled = restored.changeOperand(0, 'RATE')
  const next = 7 - initial
  assert.deepEqual(rerolled.problems[0].values, { RATE: next, A: next, C: 2.5 * next })
  const edited = rerolled.changeOperand(0, 'RATE', 2.5)
  assert.deepEqual(edited.problems[0].values, { RATE: 2.5, A: 2.5, C: 6.25 })
  assert.equal(edited.answerKey.answerAt(0), 11.25)
  assert.throws(() => edited.changeOperand(0, 'C', 10), /calculated from its formula/)
})

test('a fraction formula backtracks when it would produce a zero denominator or violate the comparison', (t) => {
  // Start at A = 4, which produces a zero denominator and forces backtracking.
  t.mock.method(Math, 'random', () => 0.99)
  const base = new ProblemTemplate().withElements([]).appendOperand(700, 'fraction')
  const [fraction] = base.canvasItems
  const template = base.withElements([fraction.with({
    relation: 'greater',
    numerator: fraction.numerator.withSettings({ min: 1, max: 4 }),
    denominator: fraction.denominator.withSettings({ mode: 'formula', formula: '4 - A' }),
  })])
  const sheet = Worksheet.generate(template, 6)
  for (const problem of sheet.problems) assert.deepEqual(problem.values, { A: 3, B: 1 })
  assert.throws(() => sheet.changeOperand(0, 'A', 4), /No values/)
})

test('invalid formulas report malformed expressions, unavailable operands, and cycles', () => {
  const base = new ProblemTemplate()
  const [a, b] = base.operandItems
  const withFormula = formula => base.with({
    canvasItems: base.mapOperand(a.id, item => item.withSettings({ mode: 'formula', formula })),
  })
  assert.throws(() => Worksheet.generate(withFormula('2*'), 1), /formula for operand A/)
  assert.throws(() => Worksheet.generate(withFormula('A = B'), 1), /right of the equals sign/)
  assert.throws(() => Worksheet.generate(withFormula('MISSING'), 1), /unavailable operand MISSING/)
  assert.throws(() => Worksheet.generate(withFormula('A'), 1), /cycle/)
  const indirect = withFormula('B')
  assert.throws(() => Worksheet.generate(indirect.with({
    canvasItems: indirect.mapOperand(b.id, item => item.withSettings({ multipleOf: a.id })),
  }), 1), /cycle/)
})
