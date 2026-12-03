import { Operand, ProblemElement } from './problemElements.js'

// Resolves a fraction operand's allowed integer values to a range of multiples.
function domain(settings) {
  const fixed = settings.mode === 'fixed'
  const min = Number(fixed ? settings.value : settings.min)
  const max = Number(fixed ? settings.value : settings.max)
  const step = fixed ? 1 : Number(settings.multiple)
  if (![min, max, step].every(Number.isSafeInteger) || step < 1 || min > max) {
    throw new Error('Choose valid integer settings for both fraction operands.')
  }
  return { min: Math.ceil(min / step) * step, max: Math.floor(max / step) * step, step }
}

// Draws from a bounded range, skipping zero for denominators.
function draw(range, nonzero, previous) {
  const first = Math.ceil(range.min / range.step)
  const last = Math.floor(range.max / range.step)
  const skipZero = nonzero && first <= 0 && last >= 0
  const count = last - first + 1 - Number(skipZero)
  if (count < 1) throw new Error('No fraction satisfies these settings. Check both ranges, their relationship, and the nonzero denominator.')
  let index = Math.floor(Math.random() * count)
  const at = offset => (first + offset + Number(skipZero && first + offset >= 0)) * range.step
  if (count > 1 && at(index) === previous) index = (index + 1) % count
  return at(index)
}

// Stacks two operand models around a horizontal fraction bar.
export class Fraction extends ProblemElement {
  type = 'fraction'

  constructor({ numerator, denominator, relation = 'any', answerPart = null, ...element }) {
    super({ ...element, width: 72, height: 100 })
    this.numerator = new Operand(numerator)
    this.denominator = new Operand(denominator)
    this.relation = relation
    this.answerPart = answerPart
  }

  get label() {
    return `Fraction ${this.answerPart === 'numerator' ? 'blank' : this.numerator.value} over ${this.answerPart === 'denominator' ? 'blank' : this.denominator.value}`
  }

  get expression() {
    return `(${this.numerator.value} / ${this.denominator.value})`
  }

  // Draws only the visible part when the other slot holds the worksheet answer.
  generateValues(options = {}) {
    let values
    if (this.answerPart) {
      const role = this.answerPart === 'numerator' ? 'denominator' : 'numerator'
      const operand = this[role]
      const range = domain(options[role] ?? operand.constraint)
      values = { [operand.value]: draw(range, role === 'denominator', options.previous?.[operand.value]) }
    } else {
      values = this.generatePair(options)
    }
    return values
  }

  // Restricts the denominator first so every draw has an eligible numerator.
  generatePair({ numerator, denominator, previous } = {}) {
    const top = domain(numerator ?? this.numerator.constraint)
    const bottom = domain(denominator ?? this.denominator.constraint)
    if (this.relation === 'less') bottom.min = Math.max(bottom.min, top.min + 1)
    if (this.relation === 'greater') bottom.max = Math.min(bottom.max, top.max - 1)
    const d = draw(bottom, true, previous?.[this.denominator.value])
    if (this.relation === 'less') top.max = Math.min(top.max, d - 1)
    if (this.relation === 'greater') top.min = Math.max(top.min, d + 1)
    const n = draw(top, false, previous?.[this.numerator.value])
    return { [this.numerator.value]: n, [this.denominator.value]: d }
  }

  // Changes one value while preserving the sibling and checking their relationship.
  changeValue(values, name, input) {
    const options = { previous: values }
    for (const role of ['numerator', 'denominator']) {
      if (role === this.answerPart) continue
      const label = this[role].value
      if (label !== name || input !== undefined) {
        const value = label === name ? input : values[label]
        if (value === '' || value == null) throw new Error('Enter an integer for each fraction operand.')
        options[role] = { mode: 'fixed', value }
      }
    }
    return this.generateValues(options)
  }
}
