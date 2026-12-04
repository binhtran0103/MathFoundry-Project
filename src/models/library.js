import { read, write } from './storage.js'

const normalizedTitle = item => String(item.title || item.name || '').trim().normalize('NFC').toLowerCase()

export const savedDesignKey = id => `saved:${id}`

export function libraryNameMatches(items, item) {
  const title = normalizedTitle(item)
  return items.filter(entry => entry.kind === item.kind && normalizedTitle(entry) === title)
}

export function confirmsOverwrite(matches, overwriteIds) {
  return matches.length === overwriteIds.length && matches.every(item => overwriteIds.includes(item.id))
}

// Reads browser storage again after confirmation in case it changed in another tab.
export function saveBrowserWork(item, confirmOverwrite) {
  let current = read('mf-saved', [])
  let matches = libraryNameMatches(current, item)
  let overwriteIds = []
  let cancelled = false
  while (matches.length && !confirmsOverwrite(matches, overwriteIds) && !cancelled) {
    cancelled = !confirmOverwrite(item, matches)
    overwriteIds = matches.map(match => match.id)
    current = read('mf-saved', [])
    matches = libraryNameMatches(current, item)
  }
  let result
  if (!cancelled) {
    const id = matches[0]?.id ?? (current.some(entry => entry.id === item.id) ? crypto.randomUUID() : item.id)
    const savedItem = { ...item, id }
    const replaced = new Set(matches.map(match => match.id))
    const items = [savedItem, ...current.filter(entry => !replaced.has(entry.id))]
    write('mf-saved', items)
    result = { savedItem, items }
  }
  return result
}
