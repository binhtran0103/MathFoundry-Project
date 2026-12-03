import { SolutionSolver } from './solution.js'

// Resolves operand dependencies, including visible fraction parts.
export function linkedOperands(items) {
  const nodes = new Map()
  for (const item of items) {
    if (item.type === 'operand') nodes.set(item.id, { operand: item })
    if (item.type === 'fraction') {
      for (const role of ['numerator', 'denominator']) {
        if (role !== item.answerPart) nodes.set(item[role].id, { operand: item[role], fraction: item, role })
      }
    }
  }
  const byName = new Map([...nodes.values()].map(node => [node.operand.value, node]))
  const linked = new Set()
  // Include the other half of a fraction so its existing comparison is enforced.
  function include(node) {
    linked.add(node)
    if (node.fraction && !node.fraction.answerPart) {
      const other = node.role === 'numerator' ? 'denominator' : 'numerator'
      linked.add(nodes.get(node.fraction[other].id))
    }
  }
  for (const node of nodes.values()) {
    const { multipleOf, mode, formula } = node.operand.constraint
    node.dependencies = []
    if (mode === 'random' && multipleOf) {
      node.source = nodes.get(multipleOf)
      if (!node.source) throw new Error('Choose an available operand for the multiple constraint on ' + node.operand.value + '.')
      node.dependencies.push(node.source)
      include(node)
      include(node.source)
    } else if (mode === 'formula') {
      const name = node.operand.value
      try {
        node.evaluate = SolutionSolver.compileOperandFormula(formula)
      } catch (error) {
        throw new Error(`Check the formula for operand ${name}. ${error.message}`, { cause: error })
      }
      for (const label of SolutionSolver.operandNames(formula)) {
        const dependency = byName.get(label)
        if (!dependency) throw new Error(`The formula for operand ${name} references unavailable operand ${label}.`)
        node.dependencies.push(dependency)
        include(dependency)
      }
      include(node)
    }
  }
  const ordered = []
  const visited = new Set()
  const visiting = new Set()
  function visit(node) {
    if (visiting.has(node)) throw new Error('Operand constraints form a cycle. Choose a different reference operand.')
    if (!visited.has(node)) {
      visiting.add(node)
      for (const dependency of node.dependencies) visit(dependency)
      visiting.delete(node)
      visited.add(node)
      ordered.push(node)
    }
  }
  for (const node of linked) visit(node)
  return ordered
}

// Enumerates allowed values from a random starting point so a failed choice can be revisited.
function* candidates(node, values, previous, edit, affected) {
  const { operand, fraction, role, source, evaluate } = node
  const config = operand.constraint
  const name = operand.value
  const editing = edit?.name === name
  const keep = edit && !affected.has(name)
  const input = editing && edit.input !== undefined
  const fixed = keep || input || config.mode === 'fixed'
  let min = Number(config.min)
  let max = Number(config.max)
  let step = source ? Math.abs(values[source.operand.value]) : Number(config.multiple)
  if (evaluate) {
    try {
      min = max = evaluate(values)
    } catch {
      min = max = NaN
    }
    step = 1
  } else if (fixed) {
    const raw = keep ? previous[name] : input ? edit.input : config.value
    min = max = raw === '' || raw == null ? NaN : Number(raw)
    if (!source) step = 1
  }
  if (!fraction && !source && (evaluate || fixed)) {
    if (Number.isFinite(min)) yield min
    return
  }
  if (fraction && !fraction.answerPart) {
    const other = role === 'numerator' ? 'denominator' : 'numerator'
    const sibling = values[fraction[other].value]
    if (sibling !== undefined && fraction.relation !== 'any') {
      const smaller = (role === 'numerator') === (fraction.relation === 'less')
      if (smaller) max = Math.min(max, sibling - 1)
      else min = Math.max(min, sibling + 1)
    }
  }
  if (step === 0 && source) {
    min = Math.max(min, 0)
    max = Math.min(max, 0)
    step = 1
  }
  const first = Math.ceil(min / step)
  const count = Math.floor(max / step) - first + 1
  if ([min, max, step, count].every(Number.isSafeInteger) && step >= 1 && count >= 1) {
    const old = previous?.[name]
    const oldAllowed = Number.isSafeInteger(old) && old >= min && old <= max && old % step === 0 &&
      (role !== 'denominator' || old !== 0)
    if (oldAllowed && !editing) yield old
    const start = Math.floor(Math.random() * count)
    for (let i = 0; i < count; i++) {
      const value = (first + (start + i) % count) * step
      if (value !== old && (role !== 'denominator' || value !== 0)) yield value
    }
    if (oldAllowed && editing) yield old
  }
}

// Draw sources before dependents, backtracking when a constraint rules out a value.
export function drawLinked(nodes, previous, edit) {
  const values = {}
  const affected = new Set([edit?.name])
  for (const node of nodes) {
    if (node.dependencies.some(dependency => affected.has(dependency.operand.value))) affected.add(node.operand.value)
  }
  let attempts = 0
  function draw(index) {
    let solved = index === nodes.length
    if (!solved) {
      const node = nodes[index]
      for (const value of candidates(node, values, previous, edit, affected)) {
        if (++attempts > 100000) throw new Error('Could not find compatible operand values. Narrow the ranges or adjust the operand constraints.')
        values[node.operand.value] = value
        solved = draw(index + 1)
        if (solved) break
        delete values[node.operand.value]
      }
    }
    return solved
  }
  if (!draw(0)) throw new Error('No values satisfy the operand ranges and constraints.')
  return values
}
