import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createApi } from '../server/api.js'
import { catalogDetails, copyCatalogItem, filterCatalog } from '../src/models/catalog.js'
import { saveBrowserWork } from '../src/models/library.js'
import { initialDesign, ProblemTemplate, Worksheet } from '../src/models/worksheet.js'

const credentials = { password: 'classroom-secret-123' }
const details = { title: 'Order of operations', description: 'Practice with parentheses.', category: 'Mixed operations' }

// Exercise the HTTP middleware without opening a listening socket.
function request(api, path, { method = 'GET', body, account, accountId } = {}) {
  const input = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
  Object.assign(input, {
    method, url: `/api/${path}`, socket: { remoteAddress: '127.0.0.1' },
    headers: {
      ...(body && { 'content-type': 'application/json' }),
      ...(account && { cookie: account.headers['Set-Cookie'].split(';')[0] }),
      ...((accountId || account) && { 'x-mathfoundry-account': accountId || account.data.profile.id }),
    },
  })
  return new Promise((resolve, reject) => {
    const response = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value },
      writeHead(status, headers) {
        this.status = status
        Object.assign(this.headers, headers)
      },
      end(data) { resolve({ status: this.status, headers: this.headers, data: JSON.parse(data) }) },
    }
    api.middleware(input, response, () => reject(new Error(`Missing API route for ${path}`)))
  })
}

test('publication metadata is trimmed and validated', () => {
  assert.deepEqual(catalogDetails({ ...details, title: '  Order of operations  ' }), details)
  assert.throws(() => catalogDetails({ ...details, title: ' ' }), /title/)
  assert.throws(() => catalogDetails({ ...details, description: ' '.repeat(3) }), /description/)
  assert.throws(() => catalogDetails({ ...details, category: 'Unlisted' }), /category/)
})

test('catalog search combines keywords, category, grade, and content type', () => {
  const problem = { kind: 'Problem design', ...details, tags: 'precedence', grade: 'Grade 4' }
  const worksheet = { ...problem, kind: 'Worksheet', title: 'Mixed practice' }
  const items = [problem, worksheet]
  const filters = { search: '  PRECEDENCE ', category: 'Mixed operations', grade: 'Grade 4', tab: 'Problem designs' }
  assert.deepEqual(filterCatalog(items, filters), [problem])
  assert.deepEqual(filterCatalog(items, { ...filters, tab: 'Worksheets', search: 'mixed practice' }), [worksheet])
  assert.deepEqual(filterCatalog(items, { ...filters, category: 'Addition' }), [])
})

test('publishing from the library preserves the private item and its saved content', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mathfoundry-library-publish-'))
  const api = createApi(join(directory, 'catalog.sqlite'))
  try {
    const register = (name, email) => request(api, 'register', { method: 'POST', body: { ...credentials, name, email } })
    const owner = await register('Ms. Silva', 'owner@example.test')
    const viewer = await register('Mr. Lee', 'viewer@example.test')
    const sheet = Worksheet.generate(new ProblemTemplate(), 2).changeOperand(0, 'A', 17)
    for (const kind of ['Worksheet', 'Problem design']) {
      const item = sheet.toItem({ title: 'Private practice', kind })
      if (kind === 'Worksheet') item.showAnswers = true
      const stored = await request(api, 'library', { method: 'POST', account: owner, body: { item } })
      assert.equal(stored.status, 200)
      const privateItem = stored.data.saved.find(entry => entry.id === item.id)
      const path = `library/${item.id}/publish`
      const publish = (account, body = details) => request(api, path, { method: 'POST', account, body })
      assert.equal((await publish()).status, 401)
      assert.equal((await publish(viewer)).status, 404)
      assert.equal((await publish(owner, { ...details, description: '' })).status, 400)

      const published = await publish(owner, { ...details, item: { ...item, problems: [] } })
      assert.equal(published.status, 200)
      assert.deepEqual(published.data.saved.find(entry => entry.id === item.id), privateItem)
      const listing = published.data.published.find(entry => entry.publicationId === item.id)
      assert.equal(listing.title, details.title)
      assert.equal(listing.kind, kind)
      assert.equal(listing.showAnswers, item.showAnswers)
      assert.deepEqual(listing.problems, privateItem.problems)
      const publicWorkspace = await request(api, 'workspace')
      assert.ok(publicWorkspace.data.published.some(entry => entry.id === listing.id))
      assert.equal((await publish(owner)).status, 409)

      const unpublished = await request(api, `catalog/${item.id}`, { method: 'DELETE', account: owner })
      assert.equal(unpublished.status, 200)
      assert.deepEqual(unpublished.data.saved.find(entry => entry.id === item.id), privateItem)
      assert.ok(!unpublished.data.published.some(entry => entry.id === listing.id))
    }
  } finally {
    api.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('browser saves preserve the existing item when overwrite is cancelled', () => {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const previous = { id: 'original', title: 'Practice', kind: 'Problem design', version: 1 }
  const worksheet = { id: 'worksheet', title: 'Practice', kind: 'Worksheet' }
  const incoming = { ...previous, id: 'incoming', title: 'practice', version: 2 }
  let stored = JSON.stringify([previous, worksheet])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => stored, setItem: (_, value) => { stored = value } },
  })
  try {
    const cancelled = saveBrowserWork(incoming, (item, matches) => {
      assert.equal(item, incoming)
      assert.deepEqual(matches, [previous])
      return false
    })
    assert.equal(cancelled, undefined)
    assert.deepEqual(JSON.parse(stored), [previous, worksheet])
    const replaced = saveBrowserWork(incoming, () => true)
    assert.equal(replaced.savedItem.id, previous.id)
    assert.deepEqual(JSON.parse(stored), [{ ...incoming, id: previous.id }, worksheet])
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('saving a same-type library name requires confirmation and replaces the existing version', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mathfoundry-library-'))
  const api = createApi(join(directory, 'library.sqlite'))
  try {
    const owner = await request(api, 'register', {
      method: 'POST', body: { ...credentials, name: 'Ms. Silva', email: 'silva@example.test' },
    })
    const sheet = Worksheet.generate(new ProblemTemplate(), 1).changeOperand(0, 'A', 25)
    const published = { ...sheet.toItem({ title: 'Practice', kind: 'Worksheet' }),
      description: details.description, category: details.category }
    const save = (item, options) => request(api, 'library', {
      method: 'POST', account: owner, body: { item, ...options },
    })
    assert.equal((await save(published, { publish: true })).status, 200)
    const template = sheet.toItem({ title: 'Practice', kind: 'Problem design' })
    assert.equal((await save(template)).status, 200)
    const duplicate = sheet.changeOperand(0, 'A', 40).toItem({ title: '  PRACTICE  ', kind: 'Worksheet' })
    const conflict = await save(duplicate)
    assert.equal(conflict.status, 409)
    assert.deepEqual(conflict.data.conflicts, [{ id: published.id, title: published.title }])

    const unrelatedConfirmation = await save(duplicate, { overwriteIds: [template.id] })
    assert.equal(unrelatedConfirmation.status, 409)
    const before = (await request(api, 'workspace', { account: owner })).data
    assert.equal(before.saved.find(item => item.id === published.id).problems[0].values.A, 25)

    const overwritten = await save(duplicate, { overwriteIds: [published.id] })
    assert.equal(overwritten.status, 200)
    assert.deepEqual(new Set(overwritten.data.saved.map(item => item.id)), new Set([published.id, template.id]))
    assert.equal(overwritten.data.saved.find(item => item.id === published.id).problems[0].values.A, 40)
    assert.equal(overwritten.data.published.find(item => item.publicationId === published.id).problems[0].values.A, 25)

    const templateCopy = sheet.changeOperand(0, 'A', 65).toItem({ title: 'Practice', kind: 'Problem design' })
    assert.equal((await save(templateCopy)).status, 409)
    const templateUpdated = await save(templateCopy, { overwriteIds: [template.id] })
    assert.equal(templateUpdated.status, 200)
    assert.equal(templateUpdated.data.saved.find(item => item.id === template.id).problems[0].values.A, 65)

    const unpublished = await request(api, `catalog/${published.id}`, { method: 'DELETE', account: owner })
    assert.equal(unpublished.status, 200)
    assert.equal(unpublished.data.saved.find(item => item.id === published.id).problems[0].values.A, 40)
  } finally {
    api.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('account storage allows 100 problem templates and 50 worksheets', async () => {
  const api = createApi(':memory:')
  try {
    const account = await request(api, 'register', {
      method: 'POST', body: { ...credentials, name: 'Ms. Silva', email: 'silva@example.test' },
    })
    assert.equal(account.status, 201)
    const sheet = Worksheet.generate(new ProblemTemplate(), 1)
    const save = (item, options) => request(api, 'library', {
      method: 'POST', account, body: { item, ...options },
    })

    for (const [kind, limit, label] of [
      ['Problem design', 100, 'problem templates'],
      ['Worksheet', 50, 'worksheets'],
    ]) {
      const first = sheet.toItem({ kind, title: `${kind} 1` })
      assert.equal((await save(first)).status, 200)
      for (let index = 2; index <= limit; index++) {
        const saved = await save(sheet.toItem({ kind, title: `${kind} ${index}` }))
        assert.equal(saved.status, 200, `Saving ${kind} ${index}`)
      }
      const rejected = await save(sheet.toItem({ kind, title: `${kind} ${limit + 1}` }))
      assert.equal(rejected.status, 409)
      assert.ok(rejected.data.error.includes(`storage limit for ${label}`))

      const replacement = sheet.toItem({ kind, title: first.title })
      const updated = await save(replacement, { overwriteIds: [first.id] })
      assert.equal(updated.status, 200)
      assert.equal(updated.data.saved.filter(item => item.kind === kind).length, limit)
    }
  } finally {
    api.close()
  }
})

test('catalog snapshots persist, remain editable only by their owner, and support independent copies', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mathfoundry-catalog-'))
  const path = join(directory, 'catalog.sqlite')
  let api = createApi(path)
  try {
    const owner = await request(api, 'register', { method: 'POST', body: { ...credentials, name: 'Ms. Silva', email: 'silva@example.test' } })
    const viewer = await request(api, 'register', { method: 'POST', body: { ...credentials, name: 'Mr. Lee', email: 'lee@example.test' } })
    assert.equal(owner.status, 201)
    assert.equal(viewer.status, 201)

    const template = new ProblemTemplate({
      ...initialDesign, rule: '(A + B) * 2', operandFont: 'serif',
      a: { mode: 'fixed', value: 3 }, b: { mode: 'fixed', value: 5 },
    })
    const sheet = Worksheet.generate(template, 2).changeOperand(0, 'A', 10)
    const problem = { ...sheet.toItem({ ...details, kind: 'Problem design' }), ...details }
    const worksheet = { ...sheet.toItem({ ...details, kind: 'Worksheet' }), ...details, showAnswers: true }
    const publish = item => request(api, 'library', { method: 'POST', account: owner, body: { item, publish: true } })
    assert.equal((await publish({ ...problem, description: '' })).status, 400)
    assert.equal((await publish(problem)).status, 200)
    const publication = await publish(worksheet)
    assert.equal(publication.status, 200)
    assert.equal(publication.data.published.find(item => item.kind === 'Worksheet').publicationId, worksheet.id)

    api.close()
    api = createApi(path)

    const guest = await request(api, 'workspace')
    assert.equal(guest.data.profile, null)
    assert.deepEqual(new Set(guest.data.published.map(item => item.kind)), new Set(['Worksheet', 'Problem design']))
    const publicWorksheet = guest.data.published.find(item => item.kind === 'Worksheet')
    assert.equal(publicWorksheet.creator, 'Ms. Silva')
    assert.equal(publicWorksheet.category, details.category)
    assert.equal(publicWorksheet.description, details.description)
    assert.ok(Number.isFinite(Date.parse(publicWorksheet.publishedAt)))
    assert.equal(publicWorksheet.publicationId, undefined)
    assert.equal(publicWorksheet.showAnswers, true)

    const publicProblem = guest.data.published.find(item => item.kind === 'Problem design')
    const copiedProblem = Worksheet.fromItem(copyCatalogItem(publicProblem))
    const generated = Worksheet.generate(copiedProblem.template, 2, copiedProblem.layout)
    assert.deepEqual(generated.answerKey.solutions, [16, 16])
    assert.equal(copiedProblem.template.rule, '(A + B) * 2')
    assert.deepEqual(copiedProblem.template.toJSON().canvasItems, Worksheet.fromItem(problem).template.toJSON().canvasItems)

    const copy = copyCatalogItem(publicWorksheet)
    assert.notEqual(copy.id, publicWorksheet.id)
    assert.notEqual(copy.id, worksheet.id)
    assert.notEqual(copy.id, copyCatalogItem(publicWorksheet).id)
    assert.notEqual(copy.design.canvasItems, publicWorksheet.design.canvasItems)
    const draft = Worksheet.fromItem(copy)
    assert.equal(draft.template.operandFont, 'serif')
    assert.deepEqual(draft.answerKey.solutions, [30, 16])
    const edited = draft.changeOperand(0, 'A', 15)
    assert.deepEqual(edited.answerKey.solutions, [40, 16])
    const savedCopy = { ...edited.toItem({ title: 'My worksheet', kind: 'Worksheet' }), id: copy.id }
    const save = await request(api, 'library', { method: 'POST', account: viewer, body: { item: savedCopy } })
    assert.equal(save.status, 200)
    assert.equal(save.data.saved[0].id, copy.id)
    assert.equal(save.data.published.find(item => item.id === publicWorksheet.id).problems[0].values.A, 10)

    const route = `catalog/${worksheet.id}`
    const update = { ...details, title: 'Updated title' }
    assert.equal((await request(api, route, { method: 'DELETE' })).status, 401)
    assert.equal((await request(api, route, { method: 'DELETE', account: viewer })).status, 404)
    assert.equal((await request(api, route, { method: 'PATCH', account: viewer, body: update })).status, 404)
    assert.equal((await request(api, route, { method: 'PATCH', account: viewer, accountId: owner.data.profile.id, body: update })).status, 409)
    const revised = await request(api, route, { method: 'PATCH', account: owner, body: update })
    assert.equal(revised.status, 200)
    assert.equal(revised.data.published.find(item => item.publicationId === worksheet.id).title, update.title)
    const updatedItem = { ...savedCopy, id: worksheet.id }
    const replace = account => request(api, route, { method: 'PATCH', account, body: { ...update, item: updatedItem } })
    assert.equal((await replace(viewer)).status, 404)
    const replaced = await replace(owner)
    assert.equal(replaced.status, 200)
    const updatedSnapshot = replaced.data.published.find(item => item.id === publicWorksheet.id)
    assert.equal(updatedSnapshot.publishedAt, publicWorksheet.publishedAt)
    assert.equal(updatedSnapshot.problems[0].values.A, 15)
    const removed = await request(api, route, { method: 'DELETE', account: owner })
    assert.equal(removed.status, 200)
    assert.ok(removed.data.saved.some(item => item.id === worksheet.id))
    const after = await request(api, 'workspace', { account: viewer })
    assert.deepEqual(after.data.published.map(item => item.kind), ['Problem design'])
    assert.equal(after.data.saved[0].problems[0].values.A, 15)

    const fractionDesign = new ProblemTemplate().withElements([]).appendOperand(700, 'fraction')
      .with({ rule: 'A / B = 0.5', expressionEdited: true })
    const fractionSheet = Worksheet.generate(fractionDesign, 1)
      .changeOperand(0, 'B', 4).changeOperand(0, 'A', 3)
    const fractionItem = {
      ...fractionSheet.toItem({ title: 'Fraction equality', kind: 'Worksheet' }),
      description: details.description, category: details.category, showAnswers: true,
    }
    assert.equal((await publish(fractionItem)).status, 200)
    const fractionListing = (await request(api, 'workspace')).data.published.find(item => item.title === fractionItem.title)
    const fractionCopy = Worksheet.fromItem(copyCatalogItem(fractionListing))
    assert.equal(fractionCopy.template.canvasItems[0].type, 'fraction')
    assert.equal(fractionCopy.answerKey.answerAt(0), false)
    assert.equal(fractionCopy.changeOperand(0, 'A', 2).answerKey.answerAt(0), true)

    const mixed = Worksheet.generateFromSources([
      { template, layout: template.layout(), label: 'Order of operations' },
      { template: fractionDesign, layout: fractionDesign.layout(), label: 'Fraction equality' },
    ], 2).changeOperand(1, 'B', 4).changeOperand(1, 'A', 2)
    const mixedItem = {
      ...mixed.toItem({ title: 'Mixed practice', kind: 'Worksheet' }),
      description: details.description, category: details.category,
    }
    const invalid = structuredClone(mixedItem)
    invalid.problems[1].sourceIndex = 2
    assert.equal((await publish(invalid)).status, 400)
    assert.equal((await publish(mixedItem)).status, 200)
    const mixedListing = (await request(api, 'workspace')).data.published.find(item => item.title === mixedItem.title)
    const mixedCopy = Worksheet.fromItem(copyCatalogItem(mixedListing))
    assert.deepEqual(mixedCopy.answerKey.solutions, [16, true])
    assert.deepEqual(mixedCopy.problems.map(problem => problem.sourceIndex), [0, 1])

    const [numerator] = fractionDesign.operandItems
    const formulaDesign = fractionDesign.with({
      rule: 'A / B',
      canvasItems: fractionDesign.mapOperand(numerator.id, item => item.withSettings({ mode: 'formula', formula: '2*B' })),
    })
    const formulaItem = Worksheet.generate(formulaDesign, 1).toItem({ title: 'Formula fraction', kind: 'Problem design' })
    const formulaSave = await request(api, 'library', { method: 'POST', account: owner, body: { item: formulaItem } })
    assert.equal(formulaSave.status, 200)
    const formulaRecord = formulaSave.data.saved.find(item => item.id === formulaItem.id)
    const formulaCopy = Worksheet.fromItem(formulaRecord).changeOperand(0, 'B', 4)
    assert.deepEqual(formulaCopy.problems[0].values, { A: 8, B: 4 })
  } finally {
    api.close()
    await rm(directory, { recursive: true, force: true })
  }
})
