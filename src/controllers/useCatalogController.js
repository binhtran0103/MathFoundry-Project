// Manages catalog browsing, including filters, refresh, and read-only previews.
// Opens catalog items for copying, generating, printing, and editing publications.
// Handles publishing drafts and library items, updating listings, and unpublishing.

import { useRef, useState } from 'react'
import { catalogDetails, copyCatalogItem, examples, filterCatalog } from '../models/catalog.js'
import { read } from '../models/storage.js'
import { Worksheet } from '../models/worksheet.js'
import { workspaceRequest } from '../models/workspaceApi.js'

// Exposes catalog results, preview and publication state, and the actions that update them.
export default function useCatalogController(storage, {
  draftKind, buildDraftItem, loadDesign, loadWorksheetDraft, changePage, setError, setModal, toast,
}) {
  const { profile, published, setWorkspace, catalogError, setCatalogError, loading, runStorageAction,
    accountRequest, writeAccountWork, saveLibraryWork } = storage
  const [legacyPublicItems] = useState(() => read('mf-public', []).map(item => ({ ...item, browserArchive: true })))
  const [search, setSearch] = useState('')
  const [grade, setGrade] = useState('All grades')
  const [sort, setSort] = useState('popular')
  const [category, setCategory] = useState('')
  const [tab, setTab] = useState('Worksheets')
  const [catalogRefreshing, setCatalogRefreshing] = useState(false)
  const [catalogPreview, setCatalogPreview] = useState(null)
  const [publication, setPublication] = useState(null)
  const [editingPublication, setEditingPublication] = useState(null)
  const activePublication = editingPublication?.kind === draftKind ? editingPublication : null
  const printRequest = useRef(null)

  // Clears the publication linked to a draft if its kind matches or no kind is specified.
  function clearEditingPublication(kind) {
    if (!kind || editingPublication?.kind === kind) setEditingPublication(null)
  }

  // Reloads the workspace snapshot and reports availability through the catalog status.
  function refreshCatalog() {
    return runStorageAction(async () => {
      setCatalogRefreshing(true)
      try {
        setWorkspace(await workspaceRequest('workspace'))
        setCatalogError('')
      } finally {
        setCatalogRefreshing(false)
      }
    }, () => setCatalogError('The public catalog is unavailable.'))
  }

  // Builds a read-only worksheet preview from the catalog item and opens its dialog.
  function previewCatalogItem(item) {
    try {
      setCatalogPreview({ item, worksheet: Worksheet.fromItem(item) })
      setModal('catalog-preview')
      setError('')
    } catch (error) {
      toast(error.message)
    }
  }

  // Opens a catalog item in the editor or generator for the requested action.
  // Links the draft to its publication only when editing published work.
  function openCatalogItem(item, action) {
    try {
      const copy = copyCatalogItem(item)
      const source = Worksheet.fromItem(copy)
      const isDesign = copy.kind === 'Problem design'
      const next = action === 'generate' && copy.problems
        ? source.regenerate(copy.count)
        : source
      const nextTitle = copy.title || copy.name
      if (isDesign && (action === 'copy' || action === 'edit-publication')) {
        loadDesign(source.template, nextTitle, { copiedId: copy.id })
        changePage('Design a Problem')
      } else {
        const draft = isDesign ? new Worksheet([{
          ...next.sources[0], label: nextTitle,
        }], next.problems) : next
        loadWorksheetDraft(draft, nextTitle, { copiedId: copy.id, showAnswers: copy.showAnswers === true })
        changePage('Create worksheet')
      }
      setEditingPublication(action === 'edit-publication' ? item : null)
      setSearch('')
      setModal(null)
      // Schedules printing after the worksheet view updates, replacing any queued print request.
      if (action === 'print') {
        window.cancelAnimationFrame(printRequest.current)
        printRequest.current = window.requestAnimationFrame(() => window.print())
      }
    } catch (error) {
      setError(error.message)
      toast(error.message)
    }
  }

  // Prepares the dialog for editing a listing, replacing published work, or publishing a new draft.
  function openPublication(item = null) {
    setPublication(item ? { item } : activePublication ? { item: activePublication, replace: true } : null)
    setError('')
    setModal(profile ? 'publish' : 'profile')
  }

  // Selects a private library item for publishing, opening the account dialog for guests.
  function publishFromLibrary(item) {
    setPublication({ item, fromLibrary: true })
    setError('')
    setModal(profile ? 'publish' : 'profile')
  }

  // Validates form details and routes the submission to a library publish, listing edit, or draft publish.
  function submitPublication(form) {
    try {
      const details = catalogDetails(Object.fromEntries(new FormData(form)))
      if (publication?.fromLibrary) {
        const { item } = publication
        return runStorageAction(async () => {
          setWorkspace(await accountRequest(`library/${item.id}/publish`, { method: 'POST', body: details }))
          setCatalogError('')
          setModal(null)
          toast(`${item.kind} published to the catalog.`)
        })
      } else if (publication && !publication.replace) {
        runStorageAction(async () => {
          const nextWorkspace = await writeAccountWork({ ...details, kind: publication.item.kind },
            `catalog/${publication.item.publicationId}`, 'PATCH', details)
          if (!nextWorkspace) return
          if (editingPublication?.id === publication.item.id) {
            setEditingPublication(nextWorkspace.published.find(item => item.id === publication.item.id))
          }
          setModal(null)
          toast('Catalog listing updated.')
        })
      } else {
        publishDraft(details, publication?.item)
      }
    } catch (error) {
      setError(error.message)
    }
  }

  // Removes the public listing and clears its link to the active draft if present.
  function unpublish(item) {
    return runStorageAction(async () => {
      setWorkspace(await accountRequest(`catalog/${item.publicationId}`, { method: 'DELETE' }))
      if (editingPublication?.id === item.id) setEditingPublication(null)
      toast('Removed from the public catalog.')
    }, toast)
  }

  // Serializes the active draft and publishes it or replaces the specified publication.
  function publishDraft(details, replacement) {
    const item = buildDraftItem(draftKind, details)
    return runStorageAction(async () => {
      if (profile && replacement) {
        item.id = replacement.publicationId
        const nextWorkspace = await writeAccountWork(item, `catalog/${item.id}`, 'PATCH', { ...details, item })
        if (nextWorkspace) {
          setEditingPublication(nextWorkspace.published.find(entry => entry.publicationId === item.id))
          setCatalogError('')
          finishPublishing('Catalog publication updated.')
        }
      } else if (await saveLibraryWork(item, true)) {
        finishPublishing(`${draftKind} published to the catalog.`)
      }
    })
  }

  // Closes the publication dialog and shows the success notice.
  function finishPublishing(message) {
    setModal(null)
    toast(message)
  }

  const ownPublications = published.filter(item => item.publicationId)
  const catalog = filterCatalog([...published, ...legacyPublicItems, ...examples], { search, category, grade, tab, sort })

  return {
    search, setSearch, grade, setGrade, sort, setSort, category, setCategory, tab, setTab,
    catalog, catalogError, catalogLoading: loading || catalogRefreshing, refreshCatalog,
    ownPublications, catalogPreview, previewCatalogItem, openCatalogItem,
    publication, activePublication, openPublication, publishFromLibrary, submitPublication, unpublish,
    clearEditingPublication,
  }
}
