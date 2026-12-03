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
    assert.equal(await cardTitleBtn.isVisible(), true)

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
    assert.equal(await page.getByText('No matches').isVisible(), true)
  } finally {
    await context.close()
    await app.cleanup()
  }
})

test('ST-04: Invalid Input, Math Errors, Cycle Detection & Security Validation (Negative E2E)', async () => {
  const app = await startApp()
  const context = await app.browser.newContext()
  const page = await context.newPage()
  try {
    await page.goto(app.baseUrl)
    await page.getByRole('button', { name: 'Design a Problem' }).first().click()
    const editorAlert = page.locator('.editor-stage').getByRole('alert')

    // Case 1: Invalid range (Minimum > Maximum -> OperandConstraint.draw throws range error)
    await page.getByRole('button', { name: 'Operand B', exact: true }).click()
    const numInputs = page.locator('.operand-settings input[type="number"]')
    await numInputs.nth(0).fill('50') // Minimum = 50
    await numInputs.nth(1).fill('10') // Maximum = 10 (< Minimum)
    await page.getByRole('button', { name: 'Generate worksheet', exact: true }).click()
    assert.match(await editorAlert.textContent(), /Choose a valid range/i)

    // Restore valid range on B
    await numInputs.nth(0).fill('10')
    await numInputs.nth(1).fill('20')

    // Case 2: Cyclic dependency (A depends on B, B depends on A)
    await page.getByRole('button', { name: 'Operand A', exact: true }).click()
    await page.getByLabel('Operand A generation mode').selectOption('formula')
    await page.getByLabel('Operand A value formula').fill('B + 1')
    await page.getByRole('button', { name: 'Operand B', exact: true }).click()
    await page.getByLabel('Operand B generation mode').selectOption('formula')
    await page.getByLabel('Operand B value formula').fill('A + 1')
    await page.getByRole('button', { name: 'Generate worksheet', exact: true }).click()
    assert.match(await editorAlert.textContent(), /cycle/i)

    // Case 3: Invalid Operand ID format (scoped to .operand-id-form alert)
    await page.getByLabel('Operand ID').fill('123INVALID')
    await page.getByRole('button', { name: 'Apply ID', exact: true }).click()
    assert.match(await page.locator('.operand-id-form').getByRole('alert').textContent(), /Start with a letter/i)

    // Case 4: Division by zero leaves answer blank on preview, and Server API rejects saving invalid math
    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    const authDialog = page.getByRole('dialog')
    await authDialog.getByRole('button', { name: 'Create an account', exact: true }).click()
    await authDialog.getByLabel('Your name').fill('Test User')
    await authDialog.getByLabel('Email').fill('neg-test@mathfoundry.edu')
    await authDialog.getByLabel('Password').fill('SecurePass1234!')
    await authDialog.getByRole('button', { name: 'Create account', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /account is ready/i }).waitFor()

    await page.getByRole('button', { name: 'Operand A', exact: true }).click()
    await page.getByLabel('Operand A generation mode').selectOption('fixed')
    await page.getByRole('button', { name: 'Operand B', exact: true }).click()
    await page.getByLabel('Operand B generation mode').selectOption('fixed')
    await page.locator('.operand-settings label').filter({ hasText: /^Value/ }).locator('input').fill('0')
    await page.getByLabel('Expression Order').fill('A / B')
    await page.getByRole('button', { name: 'Save work', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save worksheet', exact: true }).click()
    assert.match(await page.getByRole('dialog').getByRole('alert').textContent(), /Division by zero/i)
  } finally {
    await context.close()
    await app.cleanup()
  }
})

test('ST-05: Canvas Drag-and-Drop Collision Detection, Object Resize & Session Logout', async () => {
  const app = await startApp()
  const context = await app.browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  try {
    await page.goto(app.baseUrl)
    await page.getByRole('button', { name: 'Design a Problem' }).first().click()

    const answerBtn = page.getByRole('button', { name: /Answer Blank space/i })
    const operandA = page.getByRole('button', { name: 'Operand A', exact: true })
    const canvas = page.locator('.problem-canvas')
    const editorAlert = page.locator('.editor-stage').getByRole('alert')
    await canvas.scrollIntoViewIfNeeded()

    const srcBox = await answerBtn.boundingBox()
    const targetBox = await operandA.boundingBox()
    const canvasBox = await canvas.boundingBox()

    const startX = srcBox.x + srcBox.width / 2
    const startY = srcBox.y + srcBox.height / 2
    const dropX = targetBox.x + targetBox.width / 2
    const dropY = targetBox.y + targetBox.height / 2

    // 1. Drag Answer Space onto Operand A -> expect overlap rejection
    await answerBtn.dispatchEvent('pointerdown', { button: 0, pointerId: 1, clientX: startX, clientY: startY })
    await page.evaluate(({ x, y }) => {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: x, clientY: y, bubbles: true }))
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: x, clientY: y, bubbles: true }))
    }, { x: dropX, y: dropY })
    assert.match(await editorAlert.textContent(), /overlaps another object/i)

    // 2. Drop Answer Space into the clear 150px gap between Operator '+' (x=350) and Operand B (x=560)
    // At x = 448 (width 120 -> spans 388..508), it sits on the exact same row (y = height/2) without overlapping!
    const clearX = canvasBox.x + 448
    const clearY = canvasBox.y + canvasBox.height / 2

    await answerBtn.dispatchEvent('pointerdown', { button: 0, pointerId: 2, clientX: startX, clientY: startY })
    await page.evaluate(({ x, y }) => {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: x, clientY: y, bubbles: true }))
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: x, clientY: y, bubbles: true }))
    }, { x: clearX, y: clearY })

    // Expanding width from 120 to 300 spans 298..598, colliding with Operator '+' and Operand B!
    await page.getByLabel('Answer space width').fill('300')
    assert.match(await editorAlert.textContent(), /overlaps another object/i)

    // 3. Valid resize succeeds without error
    await page.getByLabel('Answer space width').fill('110')
    assert.equal(await page.getByLabel('Answer space width').inputValue(), '110')

    // 4. Register, Sign out, and verify session teardown
    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    const authDialog = page.getByRole('dialog')
    await authDialog.getByRole('button', { name: 'Create an account', exact: true }).click()
    await authDialog.getByLabel('Your name').fill('Session User')
    await authDialog.getByLabel('Email').fill('session@mathfoundry.edu')
    await authDialog.getByLabel('Password').fill('SecurePass1234!')
    await authDialog.getByRole('button', { name: 'Create account', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /account is ready/i }).waitFor()

    await page.getByRole('button', { name: 'Open account', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true }).click()
    await page.getByRole('status').filter({ hasText: /Signed out/i }).waitFor()
  } finally {
    await context.close()
    await app.cleanup()
  }
})