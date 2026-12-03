import { categories } from '../../models/catalog.js'

export default function PublicationForm({ publication, title, error, busy, onSubmit }) {
  const item = publication?.item
  const editingListing = item && !publication.replace && !publication.fromLibrary
  const label = publication?.replace ? 'Update catalog publication' : editingListing ? 'Edit catalog listing' : 'Publish to Catalog'
  return <>
    <h2 id="modal-title">{label}</h2>
    <form key={item?.id || 'new-publication'} onSubmit={event => { event.preventDefault(); onSubmit(event.currentTarget) }}>
      <label>Title<input name="title" required maxLength={80} defaultValue={item?.title || title}/></label>
      <label>Description<textarea name="description" required maxLength={500} rows={4} defaultValue={item?.description}/></label>
      <label>Category<select name="category" required defaultValue={item?.category || ''}>
        <option value="" disabled>Choose a category</option>
        {categories.map(category => <option key={category}>{category}</option>)}
      </select></label>
      {error && <div className="error" role="alert">{error}</div>}
      <button className="primary full" disabled={busy}>{editingListing ? 'Save listing' : label}</button>
    </form>
  </>
}
