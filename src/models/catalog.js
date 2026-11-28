export const categories = ['Addition', 'Subtraction', 'Multiplication', 'Division', 'Mixed operations', 'Other']

export function catalogDetails(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const description = typeof input.description === 'string' ? input.description.trim() : ''
  if (!title || title.length > 80) throw new Error('Enter a title of 1 to 80 characters.')
  if (!description || description.length > 500) throw new Error('Enter a description of 1 to 500 characters.')
  if (!categories.includes(input.category)) throw new Error('Choose a catalog category.')
  return { title, description, category: input.category }
}

export function copyCatalogItem(item) {
  const copy = structuredClone(item)
  return {
    ...copy, id: crypto.randomUUID(), creator: undefined, publishedAt: undefined,
    publicationId: undefined,
  }
}

export function filterCatalog(items, { search, category, grade, tab, sort }) {
  const keyword = search.trim().toLowerCase()
  return items.filter(item =>
    `${item.title || item.name} ${item.tags} ${item.description || ''} ${item.category || ''} ${item.grade}`.toLowerCase().includes(keyword) &&
    (!category || (item.category || 'Other') === category) &&
    (grade === 'All grades' || item.grade === grade) &&
    (tab === 'Worksheets' ? item.kind !== 'Problem design' : item.kind === 'Problem design')
  ).sort((left, right) => sort === 'name' ? left.name.localeCompare(right.name) : (right.popularity || 0) - (left.popularity || 0))
}

export const examples = [
  { id: 'addition', name: 'Two-digit addition', grade: 'Grade 3', tags: 'addition, place value', operator: '+', color: 'sage', count: 12, popularity: 284, description: 'Build confidence, one sum at a time.' },
  { id: 'multiply', name: 'Multiplication practice', grade: 'Grade 4', tags: 'multiplication, times tables', operator: '*', color: 'peach', count: 20, popularity: 231, description: 'Make times tables second nature.' },
  { id: 'subtract', name: 'Subtraction explorers', grade: 'Grade 2', tags: 'subtraction, number sense', operator: '-', color: 'lavender', count: 12, popularity: 196, description: 'A little practice. A lot of progress.' },
  { id: 'divide', name: 'Division essentials', grade: 'Grade 5', tags: 'division, fluency', operator: '/', color: 'blue', count: 16, popularity: 173, description: 'Find the patterns in every quotient.' },
  { id: 'powers', name: 'Powers of ten', grade: 'Grade 5', tags: 'powers, exponents, place value', operator: '^', color: 'peach', count: 12, popularity: 128, description: 'Small numbers with big possibilities.' },
  { id: 'mixed', name: 'Mental math warm-up', grade: 'Grade 3', tags: 'addition, mental math', operator: '+', color: 'sage', count: 8, popularity: 112, description: 'Start the lesson with a little spark.' },
]
