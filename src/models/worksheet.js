import { linkedOperands, drawLinked } from './operandDependencies.js'
import { Fraction } from './fraction.js'
import { Operand, OperandConstraint, Operator, StyleItem } from './problemElements.js'
import { SolutionSolver } from './solution.js'

export { symbols } from './problemElements.js'
export { AnswerKey, SolutionSolver } from './solution.js'

export const initialDesign = {
  name: 'Two-digit addition',
  operator: '+',
  style: 'horizontal',
  rule: 'A + B',
  grade: 'Grade 3',
  tags: 'addition, place value',
  a: { mode: 'random', min: 10, max: 99, multiple: 1, value: 24 },
  b: { mode: 'random', min: 10, max: 99, multiple: 1, value: 18 },
}

// Looks up an operand's generation settings in current or legacy design data.
export function operandSettings(design, name) {
  const constraint = (design.operandItems ?? design.canvasItems)?.find(item => item.type === 'operand' && item.value === name)?.constraint
  let settings = constraint
  if (!settings) {
    settings = design.operands && Object.hasOwn(design.operands, name)
      ? design.operands[name]
      : (name === 'B' && design.b) || design.a
  }
  return settings
}

// Creates the starting canvas elements for an operator.
function defaultElements(operator) {
  return [
    { id: 'operand-a', type: 'operand', value: 'A', x: 20, y: 50 },
    { id: 'operator', type: 'operator', value: operator, x: 50, y: 50 },
    { id: 'operand-b', type: 'operand', value: 'B', x: 80, y: 50 },
  ]
}

// Restores a saved canvas item as its corresponding model.
function makeElement(item, design) {
  let element
  if (item.type === 'operand') {
    element = new Operand({ ...item, constraint: item.constraint || operandSettings(design, item.value) })
  } else if (item.type === 'fraction') {
    element = new Fraction(item)
  } else if (item.type === 'operator') {
    element = new Operator(item)
  } else {
    element = new StyleItem(item)
  }
  return element
}

// Converts an operand position into an alphabetical label.
function operandLabel(position) {
  let label = ''
  while (position > 0) {
    position--
    label = String.fromCharCode(65 + position % 26) + label
    position = Math.floor(position / 26)
  }
  return label
}

// Stores the canvas layout and rules for generating problems.
export class ProblemTemplate {
  // Initializes a design and restores its canvas elements.
  constructor({ canvasItems, a, b, operands, ...design } = initialDesign) {
    const { name, operator, style, rule, grade, tags, operandFont, canvasWidth, canvasHeight, nextOperandNumber } = design
    Object.assign(this, { name, operator, style, rule, grade, tags, operandFont, canvasWidth, canvasHeight, nextOperandNumber })
    this.canvasItems = (canvasItems || defaultElements(design.operator || '+'))
      .map(item => item instanceof Operand || item instanceof Operator || item instanceof StyleItem || item instanceof Fraction
        ? item
        : makeElement(item, { a, b, operands }))
    this.expressionEdited = design.expressionEdited ?? (design.rule !== this.layoutExpression())
  }

  // Includes both labels of a fraction in operand lookups and expression validation.
  get operandItems() {
    return this.canvasItems.flatMap(item => item instanceof Fraction ? [item.numerator, item.denominator] :
      item instanceof Operand ? [item] : [])
  }

  get visibleOperands() {
    const blanks = new Set(this.canvasItems.filter(item => item instanceof Fraction && item.answerPart)
      .map(item => item[item.answerPart].id))
    return this.operandItems.filter(item => !blanks.has(item.id))
  }

  // Updates an operand in place within its parent fraction or on the canvas.
  mapOperand(id, update) {
    return this.mapOperands(operand => operand.id === id ? update(operand) : operand)
  }

  mapOperands(update) {
    return this.canvasItems.map(item => {
      let next = item
      if (item instanceof Fraction) {
        const numerator = update(item.numerator)
        const denominator = update(item.denominator)
        if (numerator !== item.numerator || denominator !== item.denominator) {
          next = item.with({ numerator, denominator })
        }
      } else if (item instanceof Operand) {
        next = update(item)
      }
      return next
    })
  }

  // Copies the template with the supplied changes.
  with(patch) {
    return new ProblemTemplate({ ...this, ...patch })
  }

  // Builds an expression from operands and operators in canvas order.
  layoutExpression(elements = this.canvasItems) {
    return elements.filter(item => item instanceof Operand || item instanceof Operator || item instanceof Fraction)
      .sort((left, right) => left.x - right.x)
      .map(item => item instanceof Fraction ? item.expression : item.value).join(' ')
  }

  // Updates canvas elements and refreshes the automatic expression.
  withElements(elements) {
    return this.with({ canvasItems: elements, rule: this.expressionEdited ? this.rule : this.layoutExpression(elements) })
  }

  // Validates a new operand label and updates the template expression.
  renameOperand(id, input) {
    const operand = this.operandItems.find(item => item.id === id)
    if (!operand) throw new Error('Select an operand to edit its ID.')
    const name = input.trim()
    if (!/^[A-Z][A-Z0-9]*$/i.test(name)) throw new Error('Start with a letter and use only letters and digits.')
    const next = name.toUpperCase()
    let template = this
    if (next !== operand.value) {
      if (this.operandItems.some(item => item.value === next)) {
        throw new Error('That operand ID is already in use.')
      }
      template = this.with({
        canvasItems: this.mapOperands(item => {
          let updated = item.id === id ? item.with({ value: next }) : item
          if (item.constraint.formula) {
            const formula = SolutionSolver.renameOperand(item.constraint.formula, operand.value, next)
            if (formula !== item.constraint.formula) updated = updated.withSettings({ formula })
          }
          return updated
        }),
        rule: SolutionSolver.renameOperand(this.rule, operand.value, next),
      })
    }
    return template
  }

  // Adds an operand with an unused label and expands the canvas if needed.
  appendOperand(width, type = 'operand') {
    const used = new Set(this.operandItems.map(item => item.value))
    let position = this.nextOperandNumber || 1
    function makeOperand() {
      while (used.has(operandLabel(position))) position++
      return new Operand({ id: crypto.randomUUID(), value: operandLabel(position++) })
    }
    const operand = makeOperand()
    const element = type === 'fraction'
      ? new Fraction({ id: crypto.randomUUID(), numerator: operand, denominator: makeOperand() })
      : operand
    const rightEdge = this.canvasItems.reduce((right, item) => {
      const itemWidth = item.width ?? (item instanceof Operand ? 72 : item instanceof Operator ? 48 : 108)
      return Math.max(right, item.x * width / 100 + itemWidth / 2)
    }, 0)
    const center = rightEdge + 120
    const nextWidth = Math.max(width, Math.ceil(center + (element.width ?? 72) / 2 + 16))
    const existing = nextWidth === width ? this.canvasItems :
      this.canvasItems.map(item => item.with({ x: item.x * width / nextWidth }))
    const placed = element.with({ x: center / nextWidth * 100, y: 50 })
    return this.withElements([...existing, placed]).with({
      canvasWidth: nextWidth === width ? this.canvasWidth : nextWidth,
      nextOperandNumber: position,
    })
  }

  // Returns the canvas items and dimensions used to display problems.
  layout(canvasWidth, canvasHeight) {
    return { items: this.canvasItems, canvasWidth: canvasWidth || this.canvasWidth || 700, canvasHeight: canvasHeight || this.canvasHeight || 250 }
  }

  // Validates the operands and generates the requested number of problems.
  generateInstances(count, layout = this.layout()) {
    const operands = this.operandItems
    if (operands.length < 2) throw new Error('Add at least two operands to the problem canvas.')
    const referenced = SolutionSolver.operandNames(this.rule)
    const missing = this.visibleOperands.filter(item => !referenced.has(item.value)).map(item => item.value)
    if (missing.length) throw new Error('Expression order is missing ' + missing.join(', ') + '.')
    const links = linkedOperands(this.canvasItems)
    return Array.from({ length: count }, () => this.generateInstance(this.canvasItems, layout, links))
  }

  // Draws operand values and calculates the answer for one problem.
  generateInstance(operands, layout, links = linkedOperands(operands)) {
    const values = drawLinked(links)
    const handled = new Set(links.map(node => node.fraction ?? node.operand))
    for (const item of operands) {
      if (handled.has(item)) continue
      if (item instanceof Fraction) Object.assign(values, item.generateValues())
      else if (item instanceof Operand) Object.assign(values, { [item.value]: item.regenerate() })
    }
    const problem = new ProblemInstance({ values }, this.rule, layout)
    return problem.withAnswer()
  }

  // Returns the versioned data used to save a template.
  toJSON() {
    return { ...this, version: 2 }
  }

  // Restores a stored design or builds one from older item metadata.
  static fromItem(item) {
    const template = item.design ? new ProblemTemplate(item.design) : ProblemTemplate.fromCatalog(item)
    // Older records stored the canvas dimensions in the worksheet layout.
    const layout = Array.isArray(item.layout) ? { canvasWidth: 700, canvasHeight: 420 } : item.layout
    return template.with({
      canvasWidth: layout?.canvasWidth || template.canvasWidth,
      canvasHeight: layout?.canvasHeight || template.canvasHeight || 420,
    })
  }

  // Creates a template with operand settings suited to the catalog item.
  static fromCatalog(item) {
    const { operator, name, grade, tags } = item
    const a = { ...initialDesign.a }
    const b = { ...initialDesign.b }
    const ranges = {
      '*': [{ min: 2, max: 12 }, { min: 2, max: 12 }],
      '-': [{ min: 50, max: 99 }, { min: 1, max: 49 }],
      '/': [{ min: 12, max: 120, multiple: 12 }, { mode: 'fixed', value: 12 }],
      '^': [{ mode: 'fixed', value: 10 }, { min: 1, max: 4 }],
    }
    const [left, right] = Object.hasOwn(ranges, operator) ? ranges[operator] : []
    Object.assign(a, left)
    Object.assign(b, right)
    return new ProblemTemplate({ ...initialDesign, name, grade, tags, operator, rule: ['A', operator, 'B'].join(' '), a, b })
  }
}

// Represents one problem with its values, expression, answer, and layout.
export class ProblemInstance {
  // Initializes a problem using saved values and any default layout or rule.
  constructor({ values, a, b, answer, expression, layout, sourceIndex = 0 }, rule, defaultLayout) {
    this.values = values || { A: a, B: b }
    this.expression = expression ?? rule
    this.answer = answer
    this.layout = layout || defaultLayout
    this.sourceIndex = sourceIndex
  }

  // Evaluates the problem's expression with its current operand values.
  solve() {
    return SolutionSolver.solve(this.expression, this.values)
  }

  // Leaves an unavailable answer blank without affecting other problems.
  solveOrBlank() {
    let answer
    try {
      answer = this.solve()
    } catch {
      answer = null
    }
    return answer
  }

  // Copies the problem and calculates its answer.
  withAnswer(values = this.values) {
    const instance = new ProblemInstance({ ...this, values })
    instance.answer = instance.solveOrBlank()
    return instance
  }

  // Formats the problem for storage and omits shared defaults.
  toRecord(defaultLayout, defaultRule) {
    const { values, layout, expression, sourceIndex } = this
    return {
      values, answer: this.solve(),
      ...(sourceIndex !== 0 && { sourceIndex }),
      ...(layout !== defaultLayout && { layout }),
      ...(expression !== defaultRule && { expression }),
    }
  }
}

// Groups problem designs, their layouts, and the worksheet's generated problems.
export class Worksheet {
  constructor(sources, problems) {
    this.sources = sources
    this.problems = problems
  }

  get template() {
    return this.sources[0].template
  }

  get layout() {
    return this.sources[0].layout
  }

  // Creates a worksheet with the requested number of problems.
  static generate(template, count, layout = template.layout()) {
    return Worksheet.generateFromSources([{ template, layout, label: template.name || 'Problem design' }], count)
  }

  static generateFromSources(sources, count) {
    return new Worksheet(sources, []).regenerate(count)
  }

  // Retains existing slot assignments and cycles through the designs for new slots.
  regenerate(count) {
    const assignments = Array.from({ length: count }, (_, index) =>
      this.problems[index]?.sourceIndex ?? index % this.sources.length)
    const totals = Array(this.sources.length).fill(0)
    for (const index of assignments) totals[index]++
    const batches = this.sources.map(({ template, layout }, index) =>
      totals[index] ? template.generateInstances(totals[index], layout).values() : null)
    const problems = assignments.map(index => {
      const problem = batches[index].next().value
      problem.sourceIndex = index
      return problem
    })
    return new Worksheet(this.sources, problems)
  }

  changeProblemSource(index, sourceIndex) {
    const current = this.problems[index]
    let worksheet = this
    if (current.sourceIndex !== sourceIndex) {
      const { template, layout } = this.sources[sourceIndex]
      const [problem] = template.generateInstances(1, layout)
      problem.sourceIndex = sourceIndex
      const problems = [...this.problems]
      problems[index] = problem
      worksheet = new Worksheet(this.sources, problems)
    }
    return worksheet
  }

  // Restores a saved worksheet or generates one from a catalog item.
  static fromItem(item) {
    const sources = [item, ...(item.additionalSources ?? [])].map(source => {
      const template = ProblemTemplate.fromItem(source)
      const layout = Array.isArray(source.layout) ? source.layout : { ...template.layout(), ...source.layout }
      return { template, layout, label: source.sourceLabel || template.name || 'Problem design' }
    })
    let worksheet
    if (item.problems) {
      const problems = item.problems.map(problem => {
        const { template, layout } = sources[problem.sourceIndex ?? 0]
        return new ProblemInstance(problem, template.rule, layout)
      })
      worksheet = new Worksheet(sources, problems)
    } else {
      worksheet = Worksheet.generateFromSources(sources, item.count)
    }
    return worksheet
  }

  // Builds the answer key from the worksheet's problems.
  get answerKey() {
    return SolutionSolver.fromProblems(this.problems)
  }

  // Edits or rerolls an operand and recalculates the affected answer.
  changeOperand(index, name, value) {
    const problem = this.problems[index]
    const { template } = this.sources[problem.sourceIndex]
    if (operandSettings(template, name)?.mode === 'formula') {
      throw new Error(`Operand ${name} is calculated from its formula.`)
    }
    const fraction = template.canvasItems.find(item => item instanceof Fraction &&
      (item.numerator.value === name || item.denominator.value === name))
    let changes
    const links = linkedOperands(template.canvasItems)
    if (links.some(node => node.operand.value === name)) {
      changes = drawLinked(links, problem.values, { name, input: value })
    } else if (fraction) {
      changes = fraction.changeValue(problem.values, name, value)
    } else {
      const operand = new Operand({ constraint: operandSettings(template, name) })
      const nextValue = value === undefined ? operand.regenerate(problem.values[name]) : value === '' ? null : Number(value)
      changes = { [name]: nextValue }
    }
    const problems = [...this.problems]
    problems[index] = problem.withAnswer({ ...problem.values, ...changes })
    return new Worksheet(this.sources, problems)
  }

  // Applies an updated template to the existing problems and layout.
  withPresentation(template) {
    const [primary, ...additional] = this.sources
    return new Worksheet([{ ...primary, template }, ...additional], this.problems)
  }

  // Updates the operand label across the template, problems, and layouts.
  renameOperand(id, input) {
    const template = this.template.renameOperand(id, input)
    let worksheet = this
    if (template !== this.template) {
      const previous = this.template.operandItems.find(item => item.id === id).value
      const next = template.operandItems.find(item => item.id === id).value
      const layouts = new Map()
      // Updates an operand label in a layout and reuses the result for shared layouts.
      const renameLayout = layout => {
        if (!layouts.has(layout)) {
          const items = Array.isArray(layout) ? layout : layout.items
          const renamed = items === this.template.canvasItems ? template.canvasItems : items?.map(item =>
            item.type === 'fraction' ? { ...item,
              numerator: item.numerator.value === previous ? { ...item.numerator, value: next } : item.numerator,
              denominator: item.denominator.value === previous ? { ...item.denominator, value: next } : item.denominator,
            } : item.type === 'operand' && item.value === previous ? { ...item, value: next } : item)
          layouts.set(layout, Array.isArray(layout) ? renamed : { ...layout, items: renamed })
        }
        return layouts.get(layout)
      }
      const problems = this.problems.map(problem => {
        let renamed = problem
        if (problem.sourceIndex === 0) {
          const values = { ...problem.values }
          if (Object.hasOwn(values, previous)) {
            values[next] = values[previous]
            delete values[previous]
          }
          renamed = new ProblemInstance({
            ...problem, values, layout: renameLayout(problem.layout),
            expression: SolutionSolver.renameOperand(problem.expression, previous, next),
          })
        }
        return renamed
      })
      const [primary, ...additional] = this.sources
      worksheet = new Worksheet([{ ...primary, template, layout: renameLayout(this.layout) }, ...additional], problems)
    }
    return worksheet
  }

  // Validates the problems and builds a record for the library.
  toItem({ title, kind }) {
    const { template, problems, sources } = this
    const { grade, tags, operator } = template
    const [primary, ...additional] = sources.map(({ template, layout, label }) => {
      const { canvasWidth, canvasHeight, items } = layout
      return {
        design: template.toJSON(),
        layout: items === template.canvasItems ? { canvasWidth, canvasHeight } : layout,
        ...(label && label !== template.name && { sourceLabel: label }),
      }
    })
    return {
      id: crypto.randomUUID(), name: title, title, kind, grade, tags, operator,
      ...primary, count: problems.length,
      ...(additional.length > 0 && { additionalSources: additional }),
      problems: problems.map(problem => {
        const { template, layout } = sources[problem.sourceIndex]
        return problem.toRecord(layout, template.rule)
      }),
      date: new Date().toLocaleDateString(), color: 'sage', popularity: 0,
    }
  }
}

// Preserve the math entry points used by existing consumers and older saved work.
export const solveExpression = SolutionSolver.solve
// Evaluates a rule with the legacy A and B inputs.
export function solve(rule, a, b) { return solveExpression(rule, { A: a, B: b }) }
// Draws a value from the supplied operand settings.
export function drawOperand(config, previous) { return new OperandConstraint(config).draw(previous) }
// Generates legacy A and B value pairs and checks their solution rule.
export function generate(design, count) {
  const left = new OperandConstraint(operandSettings(design, 'A'))
  const right = new OperandConstraint(operandSettings(design, 'B'))
  return Array.from({ length: count }, () => {
    const a = left.draw()
    const b = right.draw()
    solve(design.rule, a, b)
    return { a, b }
  })
}
