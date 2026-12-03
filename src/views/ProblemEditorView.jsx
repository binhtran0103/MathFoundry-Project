import OperandIdForm from './components/OperandIdForm.jsx'
import Icon from './components/Icon.jsx'
import { symbols } from '../models/worksheet.js'

function CanvasObjectContents({ item }) {
  let contents
  if (item.type === 'fraction') {
    const { numerator, denominator, answerPart } = item
    contents = <>
      <span title={numerator.value}>{answerPart === 'numerator' ? '□' : numerator.value}</span>
      <i aria-hidden="true"/>
      <span title={denominator.value}>{answerPart === 'denominator' ? '□' : denominator.value}</span>
    </>
  } else if (item.type === 'operand') {
    contents = <>
      <span className="canvas-operand-id" title={item.value}>{item.value}</span>
      <small>Operand</small>
    </>
  } else {
    contents = item.type === 'bar' ? null : item.label
  }
  return contents
}

// Renders the problem canvas, palette, and selected object settings.
export default function ProblemEditorView({ controller }) {
  const { design, designTitle, setDesignTitle, selectedObject, dragPreview, canvasRef, canvasGridSize, canvasLayout, canvasItems, setExpression,
    addOperand, addOperator, updateFractionSettings, selectCanvasItem, renameOperand, updateOperandSettings, beginCanvasDrag,
    beginPaletteDrag, updateSelectedObject, resizeAnswerObject, removeCanvasItem, error } = controller
  const previewItem = dragPreview?.item

  // Renders the problem canvas and its object palette.
  function renderProblemEditor() {
    return <div className="problem-builder">
      <div className="expression-card">
        <div><strong>Expression Order</strong><small>Include the operand labels needed to calculate the answer.</small></div>
        <input aria-label="Expression Order" value={design.rule} onChange={event => setExpression(event.target.value)} placeholder="A + B + C"/>
      </div>
      <div className="builder-section-label">PROBLEM CANVAS</div>
      <p className="canvas-help">Drag an Operator onto the canvas or click it to fill the next gap. Then choose the operation under Selected Object.</p>
      <div className="canvas-scroll" role="region" aria-label="Problem canvas" tabIndex={0}>
        <div ref={canvasRef} className="problem-canvas freeform-canvas" style={{
          width: canvasLayout.canvasWidth, height: canvasLayout.canvasHeight, '--canvas-grid-size': canvasGridSize + 'px',
        }}>
          {canvasItems.map(item => <button
            key={item.id}
            className={'canvas-object ' + item.type + '-object' + (selectedObject === item.id ? ' selected' : '')}
            style={{ left: item.x + '%', top: item.y + '%', width: item.width, height: item.height }}
            aria-label={item.type === 'operand' ? 'Operand ' + item.value : item.type === 'operator' ? 'Operator ' + item.label : item.label}
            aria-pressed={selectedObject === item.id}
            data-canvas-id={item.id}
            onPointerDown={event => beginCanvasDrag(event, item)}
            onClick={event => { if (event.detail === 0) selectCanvasItem(item.id) }}
            onContextMenu={event => { event.preventDefault(); removeCanvasItem(item.id) }}
          >
            <CanvasObjectContents item={item}/>
          </button>)}
        </div>
      </div>
      <div className="builder-palette">
        <button className="add-operand" onClick={() => addOperand()}><Icon name="plus" size={16}/>Add operand</button>
        <button onClick={() => addOperand('fraction')}>Add fraction</button>
        <button onClick={addOperator} onPointerDown={event => {
          const button = event.currentTarget
          if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId)
          beginPaletteDrag(event, 'operator')
        }}>
          Operator
        </button>
        <button onPointerDown={event => beginPaletteDrag(event, 'answer:Answer')}>Answer<small>Blank space</small></button>
        <button onPointerDown={event => beginPaletteDrag(event, 'bar:—')}>Horizontal bar<small>Divider</small></button>
        <button onPointerDown={event => beginPaletteDrag(event, 'bar:|')}>Vertical bar<small>Divider</small></button>
      </div>
      {dragPreview && (['fraction', 'operand'].includes(previewItem?.type) ?
        <div className={'canvas-object canvas-object-drag-preview ' + previewItem.type + '-object'} aria-hidden="true" style={{
          left: dragPreview.x, top: dragPreview.y, width: previewItem.width, height: previewItem.height,
        }}>
          <CanvasObjectContents item={previewItem}/>
        </div> :
        <div className="canvas-drag-ghost" style={{ left: dragPreview.x, top: dragPreview.y }}>{dragPreview.label}</div>)}
    </div>
  }

  // Renders controls for an operand's label and generation settings.
  function renderOperandSettings(operand) {
    const { id, value: name, constraint: config } = operand
    const sources = design.visibleOperands.filter(item => item.id !== id)
    function changeMultiple(event) {
      const option = event.target.value
      const patch = option.startsWith('operand:')
        ? { multipleOf: option.slice(8), multiple: 1 }
        : { multipleOf: null, multiple: Number(option) }
      updateOperandSettings(id, patch)
    }
    return <div className="operand-settings active-operand">
      <OperandIdForm key={id + ':' + name} operand={operand} renameOperand={renameOperand}/>
      <div className="operand-header">
        <strong><span>{name}</span> Operand {name}</strong>
        <select aria-label={`Operand ${name} generation mode`} value={config.mode}
          onChange={event => updateOperandSettings(id, { mode: event.target.value })}>
          <option value="random">Random</option>
          <option value="fixed">Manual</option>
          <option value="formula">Formula</option>
        </select>
      </div>
      {config.mode === 'fixed' && <label>Value
        <input type="number" value={config.value} onChange={event => updateOperandSettings(id, { value: event.target.value })}/>
      </label>}
      {config.mode === 'formula' && <label>Value formula
        <input aria-label={`Operand ${name} value formula`} value={config.formula} spellCheck={false}
          placeholder={sources.length ? `2 * ${sources[0].value}` : '2 * 3'}
          onChange={event => updateOperandSettings(id, { formula: event.target.value })}/>
        <small>Use operand labels and the same operators as Expression Order.</small>
      </label>}
      {config.mode === 'random' && <>
        <div className="input-row">
          <label>Minimum<input type="number" value={config.min} onChange={event => updateOperandSettings(id, { min: event.target.value })}/></label>
          <label>Maximum<input type="number" value={config.max} onChange={event => updateOperandSettings(id, { max: event.target.value })}/></label>
        </div>
        <label>Number constraint
          <select value={config.multipleOf ? 'operand:' + config.multipleOf : config.multiple} onChange={changeMultiple}>
            <option value={1}>Any integer</option>
            <option value={10}>Multiples of 10</option>
            <option value={100}>Multiples of 100</option>
            <option value={5}>Multiples of 5</option>
            <option value={12}>Multiples of 12</option>
            {config.multipleOf && !sources.some(item => item.id === config.multipleOf) &&
              <option disabled value={'operand:' + config.multipleOf}>Referenced operand unavailable</option>}
            <optgroup label="Multiple of another operand">{sources.map(item =>
              <option key={item.id} value={'operand:' + item.id}>Multiple of {item.value}</option>)}</optgroup>
          </select>
        </label>
      </>}
    </div>
  }
  // Shows the settings for the selected canvas object.
  function renderSelectedObjectSettings() {
    const item = canvasItems.find(object => object.id === selectedObject)
    let settings
    if (!item) {
      settings = <p className="selection-hint">Select one canvas object to edit its settings.</p>
    } else if (item.type === 'operand') {
      settings = renderOperandSettings(item)
    } else if (item.type === 'fraction') {
      settings = <>
        <label>Answer space
          <select value={item.answerPart || ''} onChange={e => updateFractionSettings(item.id, { answerPart: e.target.value || null })}>
            <option value="">None</option>
            <option value="numerator">Numerator</option>
            <option value="denominator">Denominator</option>
          </select>
        </label>
        {item.answerPart && <p className="selection-hint">Enter the formula for the blank in Expression Order.</p>}
        {item.answerPart !== 'numerator' && <><h3>Numerator</h3>{renderOperandSettings(item.numerator)}</>}
        {item.answerPart !== 'denominator' && <><h3>Denominator</h3>{renderOperandSettings(item.denominator)}</>}
        {!item.answerPart && <label>Fraction constraint
          <select value={item.relation} onChange={e => updateFractionSettings(item.id, { relation: e.target.value })}>
            <option value="any">Any nonzero denominator</option>
            <option value="less">Numerator smaller than denominator</option>
            <option value="greater">Numerator greater than denominator</option>
          </select>
        </label>}
      </>
    } else if (item.type === 'operator') {
      settings = <label>Operator
        <select value={item.value} onChange={e => updateSelectedObject(e.target.value)}>
          {Object.entries(symbols).map(([operator, symbol]) => <option key={operator} value={operator}>{symbol}</option>)}
        </select>
      </label>
    } else if (item.type === 'answer') {
      settings = <>
        <p className="selection-hint">This box becomes blank writing space on the worksheet.</p>
        <div className="input-row">
          <label>Width<input aria-label="Answer space width" type="number" min="40" max="600" value={item.width} onChange={e => resizeAnswerObject('width', e.target.value)}/></label>
          <label>Height<input aria-label="Answer space height" type="number" min="40" max="400" value={item.height} onChange={e => resizeAnswerObject('height', e.target.value)}/></label>
        </div>
      </>
    } else if (item.type === 'bar') {
      const vertical = item.value === '|'
      const dimension = vertical ? 'height' : 'width'
      settings = <>
        <p className="selection-hint">A visual divider only; it does not affect the expression.</p>
        <label>Bar {dimension}<input aria-label={`Divider ${dimension}`} type="number" min="40" max={vertical ? 400 : 600} value={item[dimension]} onChange={e => resizeAnswerObject(dimension, e.target.value)}/></label>
      </>
    } else {
      settings = <label>Display style
        <select value={item.value} onChange={e => updateSelectedObject(e.target.value)}>
          {[
            ['horizontal', 'Horizontal'], ['vertical', 'Stacked'],
            ['division', 'Long division'], ['radical', 'Radical'],
          ].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    }
    return settings
  }

  return <>
    <section className="settings-panel">
      <div className="panel-heading"><Icon name="pen"/><h2>Problem designer</h2></div>
      <label>Problem design title<input value={designTitle} maxLength={80} onChange={e => setDesignTitle(e.target.value)}/></label>
      <div className="selected-object-card"><div className="builder-section-label">SELECTED OBJECT</div>{renderSelectedObjectSettings()}{selectedObject && <button className="text-button" onClick={() => removeCanvasItem(selectedObject)}>Remove selected object</button>}</div>
    </section>
    <section className="preview-panel editor-stage">
      <div className="preview-toolbar"><span><i/>PROBLEM EDITOR</span><span>Drag to snap · Hold Shift for free placement</span></div>
      {renderProblemEditor()}
      {error && <div className="error" role="alert">{error}</div>}
    </section>
  </>
}
