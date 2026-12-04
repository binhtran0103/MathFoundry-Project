import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogDetails, filterCatalog } from '../src/models/catalog.js'
import { saveBrowserWork } from '../src/models/library.js'

const details = { title: 'Order of operations', description: 'Practice with parentheses.', category: 'Mixed operations' }

test('publication metadata is trimmed and validated', () => {
  assert.deepEqual(catalogDetails({ ...details, title: '  Order of operations  ' }), details)
  assert.throws(() => catalogDetails({ ...details, title: ' ' }), /title/)
  assert.throws(() => catalogDetails({ ...details, description: ' '.repeat(3) }), /description/)
  assert.throws(() => catalogDetails({ ...details, category: 'Unlisted' }), /category/)
})

test('catalog search combines keywords, category, grade, and content type', () => {
  const problem = { kind: 'Problem design', ...details, tags: 'precedence', grade: 'Grade 4' }
  const worksheet = { ...problem, kind: 'Worksheet', title: 'Mixed practice' }
  const otherGrade = { ...problem, title: 'Grade 5 practice', grade: 'Grade 5' }
  const items = [problem, worksheet, otherGrade]
  const filters = { search: '  PRECEDENCE ', category: 'Mixed operations', grade: 'Grade 4', tab: 'Problem designs' }
  assert.deepEqual(filterCatalog(items, filters), [problem])
  assert.deepEqual(filterCatalog(items, { ...filters, tab: 'Worksheets', search: 'mixed practice' }), [worksheet])
  assert.deepEqual(filterCatalog(items, { ...filters, category: 'Addition' }), [])
  assert.deepEqual(filterCatalog(items, { ...filters, search: 'unmatched' }), [])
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
