import Icon from './Icon.jsx'
import { symbols } from '../../models/worksheet.js'

// Uses the saved operands and canvas order when previewing real published work.
function previewLines(item) {
  const saved = Array.isArray(item.layout) ? item.layout : item.layout?.items || item.design?.canvasItems
  const problems = item.kind === 'Problem design' ? [] : item.problems?.slice(0, 6)
  return saved ? (problems?.length ? problems : [null]).map(problem => {
    const layout = Array.isArray(problem?.layout) ? problem.layout : problem?.layout?.items || saved
    const values = problem?.values || (problem && { A: problem.a, B: problem.b })
    const operand = part => values?.[part.value] ?? part.value
    return [...layout].sort((left, right) => left.x - right.x).flatMap(element => {
      let token = []
      if (element.type === 'operand') token = [operand(element)]
      if (element.type === 'fraction') {
        const numerator = element.answerPart === 'numerator' ? '□' : operand(element.numerator)
        const denominator = element.answerPart === 'denominator' ? '□' : operand(element.denominator)
        token = [`${numerator}/${denominator}`]
      }
      if (element.type === 'operator') token = [symbols[element.value] || element.value]
      return token
    }).join(' ')
  }) : Array.from({ length: 6 }, (_, index) => item.operator === '^'
    ? <>10<sup>{index % 3 + 1}</sup></> : `${12 + index * 3} ${symbols[item.operator] || item.operator} ${item.operator === '/' ? 3 : 4 + index}`)
}

function MiniSheet({ item }) {
  return <div className={`mini-sheet ${item.color}`}>
    <div className="mini-paper"><div className="mini-title">{item.name}</div><div className="mini-line"/>
      <div className="mini-problems">{previewLines(item).map((line, index) => <span key={index}>{line}
        {item.operator !== '=' && !(typeof line === 'string' && line.includes(' = ')) && ' = '} <i/>
      </span>)}</div>
    </div>
    <span className="sheet-badge">{item.kind === 'Problem design' ? 'Problem design' : `${item.count} problems`}</span>
  </div>
}

export default function Cards({ items, library = false, onOpen, onRemove, onCatalogAction, onPublish, publishedIds, publishDisabled }) {
  return <div className="card-grid">{items.map(item => <article className="template-card" key={item.id}>
    <button className="card-preview" onClick={() => onOpen(item)} aria-label={`${onCatalogAction ? 'Preview' : 'Open'} ${item.name}`}><MiniSheet item={item}/></button>
    <div className="card-body">
      <div className="card-meta"><span>{item.grade}</span><span>{library ? item.kind : <><Icon name="star" size={13}/> {item.popularity}</>}</span></div>
      <button className="title-button" onClick={() => onOpen(item)}>{item.name}</button>
      <p>{item.description || item.tags}</p>
      {onCatalogAction ? <>
        <div className="catalog-attribution">{item.category || 'Other'} · {item.creator ? `By ${item.creator}` : item.browserArchive ? 'Browser archive' : 'MathFoundry sample'}
          {item.publishedAt && <> · <time dateTime={item.publishedAt}>{new Date(item.publishedAt).toLocaleDateString()}</time></>}
        </div>
        <div className="catalog-actions">
          <button className="text-button" onClick={() => onCatalogAction(item, 'copy')}>Copy and Edit</button>
          <button className="text-button" onClick={() => onCatalogAction(item, 'generate')}>{item.kind === 'Problem design' ? 'Use Problem' : 'Generate Worksheet'}</button>
          {item.kind !== 'Problem design' && <button className="text-button" onClick={() => onCatalogAction(item, 'print')}>Print</button>}
        </div>
      </> : <div className="card-footer"><span>{item.tags.split(',')[0]}</span><button className="text-button" onClick={() => onOpen(item)}>{library && item.kind === 'Problem design' ? 'Edit' : 'Use template'} <Icon name="arrow" size={16}/></button>
        {onPublish && (publishedIds.has(item.id) ? <span>Published</span> :
          <button className="text-button" disabled={publishDisabled} onClick={() => onPublish(item)} aria-label={`Publish ${item.name} to catalog`}>Publish</button>)}
        {library && <button className="delete" onClick={() => onRemove(item.id)} aria-label={`Delete ${item.name}`}>×</button>}
      </div>}
    </div>
  </article>)}</div>
}
