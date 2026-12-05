import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

/**
 * End-to-End System Tests for MathFoundry
 * Covers 5 complete user scenarios (ST-01 through ST-05) running against
 * a real Vite server, React UI, REST API middleware, localStorage, and SQLite DB.
 */

async function startApp() {
  const tempDir = await mkdtemp(join(tmpdir(), 'mathfoundry-e2e-'))
  process.env.MATHFOUNDRY_DB = join(tempDir, 'test.sqlite')
  const server = await createServer({
    server: { port: 0, host: '127.0.0.1' },
    cacheDir: join(tempDir, '.vite-cache'),
    logLevel: 'silent',
  })
  await server.listen()
  const address = server.httpServer.address()
  const baseUrl = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ headless: true })
  return {
    baseUrl,
    browser,
    async cleanup() {
      await browser.close()
      await server.close()
      delete process.env.MATHFOUNDRY_DB
      await rm(tempDir, { recursive: true, force: true })
    },
  }
}

test('ST-01: Advanced Problem Design (Fraction & Formula), Worksheet Generation, Reroll/Edit & Answer Key', async () => {
  const app = await startApp()
  const context = await app.browser.newContext()
  const page = await context.newPage()
  try {
    await page.goto(app.baseUrl)

    // 1. Navigate to Problem Editor
    await page.getByRole('button', { name: 'Design a Problem' }).first().click()
    await page.getByLabel('Problem design title').fill('Fraction & Formula Practice')

    // 2. Rename Operand A -> BASE and configure random multiples of 2 in [2, 10]
    await page.getByRole('button', { name: 'Operand A', exact: true }).click()
    await page.getByLabel('Operand ID').fill('BASE')
    await page.getByRole('button', { name: 'Apply ID', exact: true }).click()
    assert.equal(await page.getByLabel('Expression Order').inputValue(), 'BASE + B')

    const numInputs = page.locator('.operand-settings input[type="number"]')
    await numInputs.nth(0).fill('2')  // Minimum
    await numInputs.nth(1).fill('10') // Maximum

    // 3. Configure Operand B as formula: BASE * 3
    await page.getByRole('button', { name: 'Operand B', exact: true }).click()
    await page.getByLabel('Operand B generation mode').selectOption('formula')
    await page.getByLabel('Operand B value formula').fill('BASE * 3')

    // 4. Add a Fraction element and configure relation = 'less' (numerator < denominator)
    await page.getByRole('button', { name: 'Add fraction', exact: true }).click()
    await page.getByLabel('Fraction constraint').selectOption('less')

    // 5. Update Expression Order and generate 16 problems
    await page.getByLabel('Expression Order').fill('(BASE + B) + (C / D)')
    await page.getByRole('button', { name: 'Generate worksheet', exact: true }).click()

    await page.getByLabel('Problems').selectOption('16')
    await page.getByRole('button', { name: 'Generate fresh problems', exact: true }).click()
    assert.equal(await page.locator('.worksheet-problems .problem').count(), 16)

    // 6. Verify formula dependency & manual edit on Problem 1
    const p1Base = page.getByLabel('Problem 1 operand BASE', { exact: true })
    const p1B = page.getByLabel('Problem 1 operand B', { exact: true })
    assert.equal(await p1B.getAttribute('readonly'), '')
    await p1Base.fill('4')
    assert.equal(await p1B.inputValue(), '12')

    // 7. Reroll Problem 2 BASE operand and toggle Answer Key
    await page.locator('.problem').nth(1).getByTitle('Reroll operand BASE').click()
    await page.getByRole('switch', { name: 'Show answer key' }).click()
    assert.match(await page.locator('.worksheet-instruction').textContent(), /Answer key/)
  } finally {
    await context.close()
    await app.cleanup()
  }
})

test('ST-02: Guest Local Save, Duplicate Overwrite, Account Registration, Browser Import & Multi-Source Worksheet', async () => {
  const app = await startApp()
  const context = await app.browser.newContext()
  const page = await context.newPage()
  try {
    await page.goto(app.baseUrl)
    await page.getByRole('button', { name: 'Design a Problem' }).first().click()
    await page.getByLabel('Problem design title').fill('My Fraction Template')

    // 1. Save as Guest to browser localStorage
    await page.getByRole('button', { name: 'Save work', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save problem design', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /saved to your library/i }).waitFor()

    // 2. Save again with same title -> trigger and accept window.confirm overwrite dialog
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Save work', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save problem design', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /saved to your library/i }).waitFor()

    // 3. Register a new account (SQLite persistence + HttpOnly cookie)
    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Create an account', exact: true }).click()
    await dialog.getByLabel('Your name').fill('Binh Tran')
    await dialog.getByLabel('Email').fill('teacher1@mathfoundry.edu')
    await dialog.getByLabel('Password').fill('SecurePass1234!')
    await dialog.getByRole('button', { name: 'Create account', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /account is ready/i }).waitFor()

    // 4. Import browser-saved design into SQLite account library
    await page.getByRole('button', { name: /My library/ }).click()
    await page.getByRole('button', { name: /Import browser work/ }).click()
    await page.getByRole('status').filter({ hasText: /Saved to your account/i }).waitFor()

    // 5. Create a multi-source worksheet mixing default design + imported design
    await page.getByRole('button', { name: 'Create worksheet' }).first().click()
    await page.getByLabel('Add problem design').selectOption({ label: 'My Fraction Template' })
    await page.getByLabel('Problem 3 design').selectOption('1')
    await page.getByLabel('Worksheet title').fill('Grade 4 Mixed Review')
    await page.getByRole('button', { name: 'Save work', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save worksheet', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Worksheet saved/i }).waitFor()
  } finally {
    await context.close()
    await app.cleanup()
  }
})

test('ST-03: Public Catalog Publishing, Snapshot Isolation, Search/Filter, Copy & Unpublish', async () => {
  const app = await startApp()
  const context = await app.browser.newContext()
  const page = await context.newPage()
  try {
    await page.goto(app.baseUrl)

    // Register & save a worksheet first
    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    const authDialog = page.getByRole('dialog')
    await authDialog.getByRole('button', { name: 'Create an account', exact: true }).click()
    await authDialog.getByLabel('Your name').fill('Binh Tran')
    await authDialog.getByLabel('Email').fill('catalog-owner@mathfoundry.edu')
    await authDialog.getByLabel('Password').fill('SecurePass1234!')
    await authDialog.getByRole('button', { name: 'Create account', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /account is ready/i }).waitFor()

    await page.getByRole('button', { name: 'Create worksheet' }).first().click()
    await page.getByLabel('Worksheet title').fill('Snapshot Isolation Sheet')
    await page.getByRole('button', { name: 'Save work', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save worksheet', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Worksheet saved/i }).waitFor()

    // 1. Publish from My library
    await page.getByRole('button', { name: /My library/ }).click()
    await page.getByRole('button', { name: 'Publish Snapshot Isolation Sheet to catalog', exact: true }).click()
    const pubDialog = page.getByRole('dialog')
    await pubDialog.getByLabel('Description').fill('Snapshot isolation test description')
    await pubDialog.getByLabel('Category').selectOption('Addition')
    await pubDialog.getByRole('button', { name: 'Publish to Catalog', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /published to the catalog/i }).waitFor()

    // 2. Remove private copy from My library
    await page.getByRole('button', { name: 'Delete Snapshot Isolation Sheet', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Removed from your library/i }).waitFor()

   // Verify public snapshot remains in Explore catalog
    await page.getByRole('button', { name: 'Explore catalog' }).first().click()
    await page.getByLabel('Search catalog').fill('Snapshot Isolation Sheet')
    await page.getByLabel('Filter by category').selectOption('Addition')
    const cardTitleBtn = page.getByRole('button', { name: 'Snapshot Isolation Sheet', exact: true })
    await cardTitleBtn.waitFor()

    // 3. Preview & Generate independent copy from Catalog
    await cardTitleBtn.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Generate Worksheet', exact: true }).click()
    assert.equal(await page.getByLabel('Worksheet title').inputValue(), 'Snapshot Isolation Sheet')

    // 4. Unpublish from My library -> verify removed from Explore catalog
    await page.getByRole('button', { name: /My library/ }).click()
    await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Removed from the public catalog/i }).waitFor()

    await page.getByRole('button', { name: 'Explore catalog' }).first().click()
    await page.getByLabel('Search catalog').fill('Snapshot Isolation Sheet')
    await page.getByText('No matches').waitFor()
  } finally {
    await context.close()
    await app.cleanup()
  }
})

test('ST-04: A teacher corrects a division worksheet and reopens it with a working answer key', async () => {
  const app = await startApp()
  const context = await app.browser.newContext()
  const page = await context.newPage()
  try {
    await page.goto(app.baseUrl)
    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    const authDialog = page.getByRole('dialog')
    await authDialog.getByRole('button', { name: 'Create an account', exact: true }).click()
    await authDialog.getByLabel('Your name').fill('Test User')
    await authDialog.getByLabel('Email').fill('neg-test@mathfoundry.edu')
    await authDialog.getByLabel('Password').fill('SecurePass1234!')
    await authDialog.getByRole('button', { name: 'Create account', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /account is ready/i }).waitFor()

    await page.getByRole('button', { name: 'Design a Problem' }).first().click()
    const title = 'Division by a one-digit divisor'
    await page.getByLabel('Problem design title').fill(title)
    await page.locator('.problem-canvas').getByRole('button', { name: /^Operator / }).click()
    await page.locator('.selected-object-card').getByRole('combobox').selectOption('/')

    await page.getByRole('button', { name: 'Operand B', exact: true }).click()
    const operandId = page.getByLabel('Operand ID')
    const applyId = page.getByRole('button', { name: 'Apply ID', exact: true })
    await operandId.fill('1DIVISOR')
    await applyId.click()
    assert.match(await page.locator('.operand-id-form').getByRole('alert').textContent(), /Start with a letter/i)
    await operandId.fill('DIVISOR')
    await applyId.click()
    assert.equal(await page.getByLabel('Expression Order').inputValue(), 'A / DIVISOR')

    // Start with a single sample divisor before expanding to the practice range.
    const minimum = page.getByLabel('Minimum', { exact: true })
    const maximum = page.getByLabel('Maximum', { exact: true })
    const generate = page.getByRole('button', { name: 'Generate worksheet', exact: true })
    const editorAlert = page.locator('.editor-stage').getByRole('alert')
    await maximum.fill('0')
    await generate.click()
    assert.match(await editorAlert.textContent(), /Choose a valid range/i)
    await minimum.fill('0')

    // Each dividend should be triple its divisor. Referencing the dividend itself creates a cycle.
    await page.getByRole('button', { name: 'Operand A', exact: true }).click()
    await page.getByLabel('Operand A generation mode').selectOption('formula')
    const formula = page.getByLabel('Operand A value formula')
    await formula.fill('A * 3')
    await generate.click()
    assert.match(await editorAlert.textContent(), /cycle/i)
    await formula.fill('DIVISOR * 3')

    const saveWork = page.getByRole('button', { name: 'Save work', exact: true })
    const saveDialog = page.getByRole('dialog')
    const saveWorksheet = saveDialog.getByRole('button', { name: 'Save worksheet', exact: true })
    await saveWork.click()
    await saveWorksheet.click()
    assert.match(await saveDialog.getByRole('alert').textContent(), /Division by zero/i)
    await saveDialog.getByRole('button', { name: 'Close dialog' }).click()

    await page.getByRole('button', { name: 'Operand DIVISOR', exact: true }).click()
    await maximum.fill('9')
    await minimum.fill('1')
    await saveWork.click()
    await saveWorksheet.click()
    await page.getByRole('status').filter({ hasText: /Worksheet saved/i }).waitFor()
    await page.getByRole('button', { name: /My library/ }).click()
    await page.getByRole('button', { name: 'Open ' + title, exact: true }).click()
    await page.getByRole('switch', { name: 'Show answer key' }).click()
    const answers = await page.locator('.worksheet-problems .snapshot-answer').allTextContents()
    assert.ok(answers.length > 0)
    assert.ok(answers.every(answer => answer === 'Answer 3'))
  } finally {
    await context.close()
    await app.cleanup()
  }
})

test('ST-05: A teacher corrects an overlapping answer space and retrieves the saved layout after signing back in', async () => {
  const app = await startApp()
  const context = await app.browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  try {
    await page.goto(app.baseUrl)
    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    const authDialog = page.getByRole('dialog')
    await authDialog.getByRole('button', { name: 'Create an account', exact: true }).click()
    await authDialog.getByLabel('Your name').fill('Session User')
    await authDialog.getByLabel('Email').fill('session@mathfoundry.edu')
    await authDialog.getByLabel('Password').fill('SecurePass1234!')
    await authDialog.getByRole('button', { name: 'Create account', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /account is ready/i }).waitFor()

    await page.getByRole('button', { name: 'Design a Problem' }).first().click()

    const title = 'Compact answer space practice'
    await page.getByLabel('Problem design title').fill(title)
    const answerBtn = page.getByRole('button', { name: /Answer Blank space/i })
    const operandA = page.getByRole('button', { name: 'Operand A', exact: true })
    const canvas = page.locator('.problem-canvas')
    const editorAlert = page.locator('.editor-stage').getByRole('alert')
    await canvas.scrollIntoViewIfNeeded()

    const placedAnswer = canvas.getByRole('button', { name: 'Answer', exact: true })
    await answerBtn.dragTo(operandA)
    assert.match(await editorAlert.textContent(), /position overlaps another object/i)
    assert.equal(await placedAnswer.count(), 0)

    // Place the answer space in the gap between the operator and the second operand.
    const operator = await canvas.getByRole('button', { name: /^Operator / }).boundingBox()
    const operandB = await canvas.getByRole('button', { name: 'Operand B', exact: true }).boundingBox()
    const canvasBox = await canvas.boundingBox()
    await answerBtn.dragTo(canvas, { targetPosition: {
      x: (operator.x + operator.width + operandB.x) / 2 - canvasBox.x,
      y: operator.y + operator.height / 2 - canvasBox.y,
    } })
    await placedAnswer.waitFor()
    const answerPosition = () => placedAnswer.evaluate(button => [button.style.left, button.style.top])
    const position = await answerPosition()
    const width = page.getByLabel('Answer space width')
    const originalWidth = await width.inputValue()
    await width.fill('300')
    assert.match(await editorAlert.textContent(), /size overlaps another object/i)
    assert.equal(await width.inputValue(), originalWidth)
    await width.fill('110')
    assert.equal(await width.inputValue(), '110')

    await page.getByRole('button', { name: 'Save work', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save problem design', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Problem design saved/i }).waitFor()

    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Signed out/i }).waitFor()

    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    await authDialog.getByLabel('Email').fill('session@mathfoundry.edu')
    await authDialog.getByLabel('Password').fill('SecurePass1234!')
    await authDialog.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Signed in/i }).waitFor()
    await page.getByRole('button', { name: /My library/ }).click()
    await page.getByRole('button', { name: 'Open ' + title, exact: true }).click()
    await placedAnswer.click()
    assert.equal(await page.getByLabel('Answer space width').inputValue(), '110')
    assert.deepEqual(await answerPosition(), position)
  } finally {
    await context.close()
    await app.cleanup()
  }
})