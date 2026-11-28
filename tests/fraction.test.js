import assert from 'node:assert/strict'
import test from 'node:test'
import { ProblemTemplate, Worksheet } from '../src/models/worksheet.js'

// Builds a design with one grouped fraction and its automatic division expression.
function fractionDesign() {
  const empty = new ProblemTemplate().withElements([])
  return empty.appendOperand(700, 'fraction')
}

// Moving the group and renaming a child must preserve both identities through storage.
test('a fraction moves as one object and its quotient survives saving and reloading', () => {
  const design = fractionDesign()
  const [fraction] = design.canvasItems
  const moved = design.withElements([fraction.with({ x: 25, y: 75 })])
  const sheet = Worksheet.generate(moved, 1).renameOperand(fraction.numerator.id, 'TOP')
  const record = sheet.toItem({ title: 'Fraction practice', kind: 'Worksheet' })
  const loaded = Worksheet.fromItem(JSON.parse(JSON.stringify(record)))
  const [group] = loaded.template.canvasItems
  assert.equal(loaded.template.canvasItems.length, 1)
  assert.deepEqual([group.x, group.y], [25, 75])
  assert.equal(group.numerator.id, fraction.numerator.id)
  assert.equal(group.denominator.id, fraction.denominator.id)
  assert.equal(loaded.template.rule, '(TOP / B)')
  const edited = loaded.changeOperand(0, 'TOP', 3).changeOperand(0, 'B', 4)
  assert.equal(edited.answerKey.answerAt(0), 0.75)
})

// Only one pair satisfies each comparison, even though both ranges include zero.
test('fraction generation and rerolls enforce comparisons and a nonzero denominator', () => {
  const design = fractionDesign()
  const [fraction] = design.canvasItems
  const config = { min: -1, max: 1 }
  for (const [relation, denominator] of [['less', 1], ['greater', -1]]) {
    const group = fraction.with({
      numerator: fraction.numerator.withSettings({ mode: 'fixed', value: 0 }),
      denominator: fraction.denominator.withSettings(config),
      relation,
    })
    const sheet = Worksheet.generate(design.withElements([group]), 4)
    for (const problem of sheet.problems) assert.deepEqual(problem.values, { A: 0, B: denominator })
    assert.deepEqual(sheet.changeOperand(0, 'B').problems[0].values, { A: 0, B: denominator })
    assert.throws(() => sheet.changeOperand(0, 'B', 0), /No fraction/)
    assert.throws(() => sheet.changeOperand(0, 'A', denominator), /No fraction/)
    const impossible = group.with({ denominator: group.denominator.withSettings({ multiple: 2 }) })
    assert.throws(() => Worksheet.generate(design.withElements([impossible]), 1), /No fraction/)
  }
})
