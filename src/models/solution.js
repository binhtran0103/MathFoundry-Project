import { Operator } from './problemElements.js'

// Stores worksheet answers in problem order.
export class AnswerKey {
  // Copies the supplied answers into the key.
  constructor(solutions = []) {
    this.solutions = [...solutions]
  }

  // Returns the answer at the specified problem index.
  answerAt(index) {
    return this.solutions[index]
  }
}

// Evaluates arithmetic expressions and builds answer keys.
export class SolutionSolver extends AnswerKey {
  // Extracts the distinct operand labels from an expression.
  static operandNames(expression) {
    return new Set(expression.toUpperCase().match(/[A-Z][A-Z0-9]*/g))
  }

  // Replaces occurrences of a complete operand label.
  static renameOperand(expression, previous, next) {
    return expression.replace(/[A-Z][A-Z0-9]*/gi, token => token.toUpperCase() === previous ? next : token)
  }

  // Parses and evaluates a solution expression using the supplied operands.
  static solve(rule, operands) {
    const expressions = SolutionSolver.#parse(rule, true)
    let result = expressions[0](operands)
    if (expressions.length > 1) {
      let left = result
      result = true
      for (const evaluate of expressions.slice(1)) {
        const right = evaluate(operands)
        const equal = Operator.execute('=', left, right)
        result = result && equal
        left = right
      }
    } else if (Number.isFinite(result) && Math.abs(result) < Number.MAX_VALUE / 10000) {
      result = Math.round(result * 10000) / 10000
    }
    if (typeof result === 'number' && !Number.isFinite(result)) {
      throw new Error('Check the solution expression and operand values.')
    }
    return result
  }

  // Parses a numeric formula once so it can be evaluated for different operand values.
  static compileOperandFormula(formula) {
    return SolutionSolver.#parse(formula, false)[0]
  }

  static #parse(rule, allowEquality) {
    if (typeof rule !== 'string') throw new Error('Complete the solution expression.')
    const normalized = rule.replace(/−/g, '-').toUpperCase()
    const tokens = normalized.match(/[A-Z][A-Z0-9]*|\d+(?:\.\d+)?|[()=+\-*/^]/g) || []
    if (tokens.join('') !== normalized.replace(/\s/g, '')) {
      throw new Error('Use operand labels, numbers, + − * / ^ and parentheses in the solution.')
    }
    if (!allowEquality && tokens.includes('=')) throw new Error('Enter only the expression to the right of the equals sign.')
    let index = 0

    // Reads a number, operand, or parenthesized expression.
    function atom() {
      const token = tokens[index++]
      let evaluate
      if (token === '(') {
        evaluate = expression()
        if (tokens[index++] !== ')') throw new Error('Check solution parentheses.')
      } else if (token && /^\d/.test(token)) {
        const value = Number(token)
        evaluate = () => value
      } else if (token && /^[A-Z]/.test(token)) {
        evaluate = operands => {
          const operand = Object.hasOwn(operands, token) ? operands[token] : undefined
          if (operand == null || String(operand).trim() === '' || !Number.isFinite(Number(operand))) {
            throw new Error(`Enter a valid value for operand ${token}.`)
          }
          return Number(operand)
        }
      } else {
        throw new Error('Complete the solution expression.')
      }
      return evaluate
    }

    function binary(operator, left, right) {
      return operands => Operator.execute(operator, left(operands), right(operands))
    }

    // Evaluates exponentiation from right to left.
    function power() {
      let value = atom()
      if (tokens[index] === '^') {
        index++
        value = binary('^', value, signedPower())
      }
      return value
    }

    // Applies signs after exponentiation and allows negative exponents.
    function signedPower() {
      const sign = tokens[index]
      let value
      if (sign === '-' || sign === '+') {
        index++
        const evaluate = signedPower()
        value = sign === '-' ? operands => -evaluate(operands) : evaluate
      } else {
        value = power()
      }
      return value
    }

    // Reads and evaluates operators of equal precedence from left to right.
    function sequence(read, operators) {
      const first = read()
      const steps = []
      while (operators.includes(tokens[index])) {
        const operator = tokens[index++]
        steps.push([operator, read()])
      }
      return steps.length ? operands => {
        let value = first(operands)
        for (const [operator, right] of steps) value = Operator.execute(operator, value, right(operands))
        return value
      } : first
    }

    function term() {
      return sequence(signedPower, ['*', '/'])
    }

    function expression() {
      return sequence(term, ['+', '-'])
    }

    const expressions = [expression()]
    while (tokens[index] === '=') {
      index++
      expressions.push(expression())
    }
    if (index !== tokens.length) throw new Error('Check the expression. Use an operator between operands.')
    return expressions
  }

  // Builds an answer key from current problem values.
  static fromProblems(problems) {
    return new SolutionSolver(problems.map(problem => problem.solveOrBlank()))
  }
}
