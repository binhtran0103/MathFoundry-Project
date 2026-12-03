import Icon from './components/Icon.jsx'
import Cards from './components/Cards.jsx'
import { categories } from '../models/catalog.js'

export default function CatalogView({ controller }) {
  const { search, setSearch, grade, setGrade, category, setCategory, sort, setSort, tab, setTab,
    catalog, catalogLoading, catalogError, refreshCatalog, previewCatalogItem, openCatalogItem, busy } = controller

  return <>
    <div className="page-heading"><div><h1>Explore the catalog</h1><p>Browse problems and worksheets shared by teachers.</p></div></div>
    <div className="catalog-controls">
      <div className="search-box"><Icon name="search"/><input placeholder="Search by title or keyword" aria-label="Search catalog" value={search} onChange={event => setSearch(event.target.value)}/></div>
      <select aria-label="Filter by category" value={category} onChange={event => setCategory(event.target.value)}>
        <option value="">All categories</option>{categories.map(name => <option key={name}>{name}</option>)}
      </select>
      <select aria-label="Filter by grade" value={grade} onChange={event => setGrade(event.target.value)}>
        <option>All grades</option>{[1,2,3,4,5,6,7,8].map(n => <option key={n}>Grade {n}</option>)}
      </select>
      <select aria-label="Sort catalog" value={sort} onChange={event => setSort(event.target.value)}>
        <option value="popular">Most popular</option><option value="name">Name: A–Z</option>
      </select>
    </div>
    <div className="catalog-tabs">
      {[['Worksheets', 'Worksheet Catalog'], ['Problem designs', 'Problem Catalog']].map(([value, label]) =>
        <button key={value} className={tab === value ? 'selected' : ''} aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>)}
      <span>{catalog.length} results</span>
    </div>
    {catalogLoading && <p role="status">Loading the public catalog…</p>}
    {catalogError && <div className="error" role="alert">{catalogError} <button className="text-button" disabled={busy} onClick={refreshCatalog}>Retry</button></div>}
    {catalog.length > 0 && <Cards items={catalog} onOpen={previewCatalogItem} onCatalogAction={openCatalogItem}/>}
    {!catalogLoading && !catalogError && !catalog.length && <div className="empty-state">
      <Icon name="search" size={34}/><h2>No matches</h2><p>Try a different search or clear the filters.</p>
      <button className="secondary" onClick={() => { setSearch(''); setGrade('All grades'); setCategory('') }}>Clear filters</button>
    </div>}
  </>
}
