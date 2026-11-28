import WorksheetGeneratorView from '../WorksheetGeneratorView.jsx'

export default function CatalogPreview({ controller }) {
  const { catalogPreview, openCatalogItem } = controller
  const { item, worksheet } = catalogPreview
  const isProblem = item.kind === 'Problem design'
  const showAnswers = !isProblem && item.showAnswers === true
  const preview = {
    title: item.title || item.name,
    worksheetTemplate: worksheet.template,
    worksheetSources: worksheet.sources,
    problems: isProblem ? worksheet.problems.slice(0, 1) : worksheet.problems,
    answers: showAnswers,
    answerKey: showAnswers ? worksheet.answerKey : null,
  }

  return <>
    <h2 id="modal-title">{preview.title}</h2>
    <p className="modal-intro">{item.description || item.tags}</p>
    {isProblem && <p className="catalog-attribution">Solution expression <code>{worksheet.template.rule}</code></p>}
    <div className="catalog-actions">
      <button className="primary" onClick={() => openCatalogItem(item, 'copy')}>Copy and Edit</button>
      <button className="secondary" onClick={() => openCatalogItem(item, 'generate')}>{isProblem ? 'Use Problem' : 'Generate Worksheet'}</button>
      {!isProblem && <button className="secondary" onClick={() => openCatalogItem(item, 'print')}>Print</button>}
    </div>
    <WorksheetGeneratorView controller={preview} previewOnly/>
  </>
}
