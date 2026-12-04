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
test('fraction generation enforces both strict comparisons at a single legal pair', () => {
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
  }
})

test('reroll changes the denominator, skips zero, and recalculates the quotient', (t) => {
  // The middle draw would select zero if the full denominator range were used.
  t.mock.method(Math, 'random', () => 0.5)
  const design = fractionDesign()
  const [fraction] = design.canvasItems
  const group = fraction.with({
    numerator: fraction.numerator.withSettings({ mode: 'fixed', value: 2 }),
    denominator: fraction.denominator.withSettings({ min: -1, max: 1 }),
  })
  const sheet = Worksheet.generate(design.withElements([group]), 1)
  const { B: before } = sheet.problems[0].values
  assert.equal(Math.abs(before), 1)

  const rerolled = sheet.changeOperand(0, 'B')
  assert.deepEqual(rerolled.problems[0].values, { A: 2, B: -before })
  assert.equal(rerolled.answerKey.answerAt(0), -2 / before)
})

test('fraction rejects zero denominators and equality under a strict comparison', () => {
  const design = fractionDesign()
  const [fraction] = design.canvasItems
  const group = fraction.with({
    relation: 'less',
    numerator: fraction.numerator.withSettings({ mode: 'fixed', value: -1 }),
    denominator: fraction.denominator.withSettings({ mode: 'fixed', value: 1 }),
  })
  const template = design.withElements([group])
  const sheet = Worksheet.generate(template, 1)
  const noFraction = /No fraction satisfies these settings/

  assert.throws(() => sheet.changeOperand(0, 'B', 0), noFraction)
  assert.throws(() => sheet.changeOperand(0, 'A', 1), noFraction)

  const impossible = group.with({
    denominator: group.denominator.withSettings({ mode: 'fixed', value: 0 }),
  })
  assert.throws(() => Worksheet.generate(design.withElements([impossible]), 1), noFraction)
})
