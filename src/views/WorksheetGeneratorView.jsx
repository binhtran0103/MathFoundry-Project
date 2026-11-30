import Icon from './components/Icon.jsx'
import { symbols, operandSettings } from '../models/worksheet.js'

// Renders the worksheet generation controls and printable preview.
export default function WorksheetGeneratorView({ controller, previewOnly = false }) {
  const { title, setTitle, count, setCount, problems, answerKey, answers, setAnswers, navigate,
    worksheetTemplate, setWorksheetPresentation, regenerateWorksheet, changeOperand,
    worksheetSources = [], sourceOptions = [], addWorksheetSource, removeWorksheetSource, changeProblemSource } = controller
  const canAssignDesigns = !previewOnly && worksheetSources.length > 1

  // Resolves a problem's display objects and canvas dimensions.
  function getWorksheetScene(problem) {
    const layout = problem.layout
    const template = worksheetSources[problem.sourceIndex]?.template ?? worksheetTemplate
    const items = Array.isArray(layout) ? layout : layout.items || template.canvasItems
    const sourceWidth = Array.isArray(layout) ? 700 : layout.canvasWidth || 700
    const sourceHeight = Array.isArray(layout) ? 420 : layout.canvasHeight || 420
    // Expand each group in canvas coordinates so preview and print share its spacing.
    const displayItems = items.flatMap(item => {
      let parts = [item]
      if (item.type === 'fraction') {
        // Each 48px operand touches one edge of the centered 4px bar.
        const offset = (48 + 4) / 2 / sourceHeight * 100
        const slot = (role, y) => ({
          ...item[role], fractionPart: true, x: item.x, y, width: 72, height: 48,
          type: item.answerPart === role ? 'answer' : 'operand',
        })
        parts = [
          slot('numerator', item.y - offset),
          { type: 'bar', id: item.id, x: item.x, y: item.y, width: 72, height: 4 },
          slot('denominator', item.y + offset),
        ]
      }
      return parts
    })
    const objects = displayItems.filter(item => item.type === 'operand' || item.type === 'operator' || item.type === 'answer' || item.type === 'bar').map(item => ({
      ...item,
      sourceWidth: ['answer','bar'].includes(item.type) ? item.width || (item.type === 'bar' ? 160 : 120) : item.type === 'operand' ? 72 : 48,
      sourceHeight: ['answer','bar'].includes(item.type) ? item.height || (item.type === 'bar' ? 4 : 56) : item.type === 'operand' ? 48 : 48,
      centerX: item.x * sourceWidth / 100,
      centerY: item.y * sourceHeight / 100,
    }))
    const { minX, maxX, minY, maxY } = objects.reduce((bounds, item) => ({
      minX: Math.min(bounds.minX, item.centerX - item.sourceWidth / 2),
      maxX: Math.max(bounds.maxX, item.centerX + item.sourceWidth / 2),
      minY: Math.min(bounds.minY, item.centerY - item.sourceHeight / 2),
      maxY: Math.max(bounds.maxY, item.centerY + item.sourceHeight / 2),
    }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity })
    const sceneWidth = Math.max(1, maxX - minX)
    const sceneHeight = Math.max(1, maxY - minY)
    return { objects, minX, minY, sceneWidth, sceneHeight }
  }

  // Renders a worksheet problem with editable operand values.
  function renderWorksheetProblem(problem, index) {
    const { objects, minX, minY, sceneWidth, sceneHeight } = worksheetScenes[index]
    const { values } = problem
    const template = worksheetSources[problem.sourceIndex]?.template ?? worksheetTemplate
    const solution = answers ? answerKey.answerAt(index) : null
    const answer = typeof solution === 'boolean' ? (solution ? 'True' : 'False') : solution
    const showFallback = answer != null && !objects.some(item => item.type === 'answer')
    return <div className={`problem ${template.style}`} key={index}><span className="problem-number">{String(index+1).padStart(2,'0')}</span>
      {canAssignDesigns && <select className="problem-design-select" aria-label={`Problem ${index + 1} design`}
        value={problem.sourceIndex} onChange={event => changeProblemSource(index, Number(event.target.value))}>
        {worksheetSources.map(({ label }, position) => <option key={position} value={position}>{label}</option>)}
      </select>}
      <div className="snapshot-viewport"><div className="problem-layout-snapshot" style={{ '--scene-ratio': `${sceneWidth} / ${sceneHeight}`, fontSize: operandFontSize }}>{objects.map(item => {
      const position = { left: `${(item.centerX - minX) / sceneWidth * 100}%`, top: `${(item.centerY - minY) / sceneHeight * 100}%`, width: `${item.sourceWidth / sceneWidth * 100}%`, height: `${item.sourceHeight / sceneHeight * 100}%`, '--token-font-size': `${18 / sceneWidth * 100}cqw` }
      const mode = item.type === 'operand' ? operandSettings(template, item.value)?.mode : undefined
      return item.type === 'operand'
        ? <div key={item.id} className={'snapshot-token snapshot-operand' + (item.fractionPart ? ' snapshot-fraction-operand' : '')} style={position}>
          <input aria-label={`Problem ${index+1} operand ${item.value}`} type="number" readOnly={previewOnly || mode === 'formula'}
            title={mode === 'formula' ? 'Calculated from a formula' : undefined}
            value={values[item.value] ?? ''} onChange={event => changeOperand(index, item.value, event.target.value)}/>
          {!previewOnly && mode === 'random' && <button title={`Reroll operand ${item.value}`} onClick={() => changeOperand(index, item.value)}><Icon name="refresh" size={11}/></button>}
        </div>
        : item.type === 'operator'
          ? <span key={item.id} className="snapshot-token snapshot-operator" style={position}><span className="snapshot-operator-glyph">{symbols[item.value] || item.value}</span></span>
          : item.type === 'answer'
            ? <div key={item.id} className={'snapshot-token snapshot-answer-space' + (item.fractionPart ? ' snapshot-fraction-answer' : '')} style={position}>{answer}</div>
            : <svg key={item.id} className="snapshot-token snapshot-bar" style={position} aria-hidden="true">
              <rect width="100%" height="100%" rx="1" fill="currentColor"/>
            </svg>
    })}</div></div>{showFallback && <div className="snapshot-answer">Answer {answer}</div>}</div>
  }

  const worksheetColumns = problems.length <= 8 ? 2 : problems.length <= 16 ? 3 : problems.length <= 24 ? 4 : 5
  const worksheetRows = Math.ceil(problems.length / worksheetColumns)
  const worksheetFontSize = Math.max(9, Math.min(19, 24 - worksheetRows * 1.25))
  const worksheetScenes = problems.map(getWorksheetScene)
  let widthFit = Infinity
  let heightFit = Infinity
  worksheetScenes.forEach(({ objects, sceneWidth, sceneHeight }, index) => {
    for (const item of objects) {
      const fractionAnswer = item.fractionPart && item.type === 'answer'
      if (item.type !== 'operand' && !fractionAnswer) continue
      const value = fractionAnswer ? answerKey?.answerAt(index) : problems[index].values[item.value]
      const length = String(value ?? '').length
      // Reserve 0.7 em per character for tabular digits, signs, and decimal points.
      const fit = Math.min(item.sourceHeight, item.sourceWidth / (0.7 * Math.max(1, length)))
      widthFit = Math.min(widthFit, fit / sceneWidth)
      heightFit = Math.min(heightFit, fit / sceneHeight)
    }
  })
  const operandFontSize = Number.isFinite(widthFit) ? `min(${widthFit * 100}cqw, ${heightFit * 100}cqh)` : undefined

  return <>
    {!previewOnly && <section className="settings-panel">
      <div className="panel-heading"><Icon name="pen"/><h2>Worksheet settings</h2></div>
      {worksheetSources.length > 0 && <fieldset className="worksheet-designs">
        <legend>Problem designs</legend>
        <ul>
          {worksheetSources.map(({ label }, index) => <li key={index}>
            <span>{label}</span>
            {canAssignDesigns && <button type="button" className="text-button" aria-label={`Remove ${label}`}
              onClick={() => removeWorksheetSource(index)}><Icon name="close" size={14}/></button>}
          </li>)}
        </ul>
        <select aria-label="Add problem design" aria-describedby="worksheet-design-help" value=""
          disabled={!sourceOptions.length || worksheetSources.length >= 30}
          onChange={event => addWorksheetSource(event.target.value)}>
          <option value="" disabled>Add a problem design</option>
          {sourceOptions.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
        </select>
        <small id="worksheet-design-help">
          {!sourceOptions.length && 'Save a problem design to My library to add it here. '}
          {canAssignDesigns && 'Choose a design in any problem slot. Adding or removing a design starts a new alternating sequence.'}
          {!canAssignDesigns && sourceOptions.length > 0 && 'Add a design to alternate problems across the worksheet.'}
        </small>
      </fieldset>}
      <label>Worksheet title<input value={title} maxLength={80} onChange={e => setTitle(e.target.value)}/></label>
      <label>
        Operand font
        <select value={worksheetTemplate.operandFont || 'mono'} onChange={event => setWorksheetPresentation({ operandFont: event.target.value })}>
          <option value="mono">Terminal Mono</option>
          <option value="courier">Courier</option>
          <option value="console">Lucida Console</option>
          <option value="serif">Book Serif</option>
          <option value="sans">Clean Sans</option>
        </select>
      </label>
      <div className="input-row">
        <label>Problems<select value={count} onChange={event => setCount(Number(event.target.value))}>{[6,8,12,16,20,24,30].map(n => <option key={n} value={n}>{n} problems</option>)}</select></label>
        <label>Grade level<select value={worksheetTemplate.grade} onChange={event => setWorksheetPresentation({ grade: event.target.value })}>{[1,2,3,4,5,6,7,8].map(n => <option key={n}>Grade {n}</option>)}</select></label>
      </div>
      <label>Keywords<input value={worksheetTemplate.tags} onChange={event => setWorksheetPresentation({ tags: event.target.value })}/></label>
      <button className="secondary full" onClick={regenerateWorksheet}><Icon name="refresh" size={17}/>Generate fresh problems</button>
      <div className="toggle-row">
        <div><strong>Answer key</strong><small>Include solutions on the sheet</small></div>
        <button role="switch" aria-checked={answers} aria-label="Show answer key" className={`toggle ${answers ? 'on' : ''}`} onClick={() => setAnswers(!answers)}><span/></button>
      </div>
      <div className="instruction"><span>✦</span><p>Click an editable number to change it. Use its refresh arrow to reroll it.</p></div>
      <button className="primary full" onClick={() => window.print()}><Icon name="print" size={17}/>Print / Save as PDF</button>
      <button className="text-button full" onClick={() => navigate('Design a Problem')}>Open problem editor <Icon name="arrow" size={16}/></button>
    </section>}
    <section className="preview-panel worksheet-stage">
      <div className="preview-toolbar"><span><i/>LIVE PREVIEW</span><span>{problems.length} problems · Letter 8.5 × 11 in</span></div><div className={`worksheet operand-font-${worksheetTemplate.operandFont || 'mono'}`} style={{'--problem-font': `${worksheetFontSize}px`, '--problem-rows': worksheetRows, '--problem-columns': worksheetColumns}}><div className="worksheet-brand">MATHFOUNDRY <span>{worksheetTemplate.grade} · PRACTICE SERIES</span></div><h2>{title || 'Untitled worksheet'}</h2><p className="worksheet-instruction">{answers ? 'Answer key • Solutions shown below' : 'Take your time. Show your thinking. You’ve got this.'}</p><div className="student-line">Name <span/> Date <span/></div><div className={`worksheet-problems ${worksheetColumns > 2 ? 'three-columns' : ''}`}>{problems.map(renderWorksheetProblem)}</div><div className="worksheet-footer"><span>Small steps. Big discoveries.</span><span>MathFoundry · 1</span></div></div>
    </section>
  </>
}
