import { useState } from 'react'
import Icon from './components/Icon.jsx'
import Cards from './components/Cards.jsx'

const libraryFilters = [
  { kind: '', label: 'All' },
  { kind: 'Worksheet', label: 'Worksheets' },
  { kind: 'Problem design', label: 'Problem templates' },
]

// Renders saved work and the browser import action.
export default function UserLibraryView({ controller }) {
  const { profile, saved, navigate, importableCount, busy, importBrowserWork, openSavedWork, remove,
    ownPublications, openPublication, openCatalogItem, publishFromLibrary, unpublish } = controller
  const [filter, setFilter] = useState(libraryFilters[0])
  const matchesFilter = item => !filter.kind || (item.kind ?? 'Worksheet') === filter.kind
  const visibleSaved = saved.filter(matchesFilter)
  const visiblePublications = ownPublications.filter(matchesFilter)
  const publishedIds = new Set(ownPublications.map(item => item.publicationId))

  return <>
    <div className="page-heading"><div><div className="eyebrow">YOUR IDEAS, ALL TOGETHER</div><h1>A home for your good work<span>.</span></h1><p>Pick up where you left off. Or make something new.</p></div><button className="primary" onClick={() => navigate('Create worksheet')}><Icon name="plus" size={17}/>Create worksheet</button></div>
    <p className="library-note" role="status"><Icon name="folder" size={17}/> {profile ? 'Saved to your account' : 'Saved in this browser'} · {visibleSaved.length} {visibleSaved.length === 1 ? 'item' : 'items'}</p>
    {importableCount > 0 && <p><button className="secondary" disabled={busy} onClick={importBrowserWork}>Import browser work ({importableCount})</button></p>}
    <div className="catalog-tabs" role="group" aria-label="Filter library by type">
      {libraryFilters.map(option => <button key={option.kind} type="button" className={filter === option ? 'selected' : ''}
        aria-pressed={filter === option} onClick={() => setFilter(option)}>{option.label}</button>)}
    </div>
    {visibleSaved.length > 0 && <Cards onOpen={openSavedWork} onRemove={remove} items={visibleSaved} library
      onPublish={publishFromLibrary} publishedIds={publishedIds} publishDisabled={busy}/>}
    {saved.length > 0 && !visibleSaved.length && <div className="empty-state">
      <Icon name="folder" size={34}/><h2>No saved {filter.label.toLowerCase()}</h2>
    </div>}
    {!saved.length && <div className="empty-state"><div className="empty-icon"><Icon name="folder" size={38}/></div><h2>Your next great lesson belongs here.</h2><p>Save a worksheet or problem design from the workshop.<br/>It’ll be ready whenever inspiration strikes again.</p><button className="primary" onClick={() => navigate('Create worksheet')}>Make your first worksheet <Icon name="arrow" size={17}/></button></div>}
    {visiblePublications.length > 0 && <section className="publication-list">
      <h2>My catalog publications</h2>
      {visiblePublications.map(item => <article key={item.id}>
        <div><strong>{item.title}</strong><p>{item.kind} · {item.category || 'Other'}</p></div>
        <div className="catalog-actions">
          <button className="secondary" disabled={busy} onClick={() => openCatalogItem(item, 'edit-publication')}>Edit published work</button>
          <button className="secondary" disabled={busy} onClick={() => openPublication(item)}>Edit listing</button>
          <button className="secondary" disabled={busy} onClick={() => unpublish(item)}>Unpublish</button>
        </div>
      </article>)}
    </section>}
  </>
}
