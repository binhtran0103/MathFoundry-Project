// Composes the editor, generator, catalog, and storage controllers for the workspace views.
// Coordinates navigation, shared dialogs and feedback, draft handoffs, saving, and sign-out.

import { useCallback, useState } from 'react'
import { ProblemTemplate, Worksheet } from '../models/worksheet.js'
import useCatalogController from './useCatalogController.js'
import useProblemEditorController from './useProblemEditorController.js'
import useWorksheetGeneratorController, { defaultWorksheet } from './useWorksheetGeneratorController.js'
import useWorkspaceStorage from './useWorkspaceStorage.js'

// Exposes shared workspace state and the feature actions used by the views.
export default function useWorksheetController() {
  const [page, setPage] = useState('Overview')
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [help, setHelp] = useState(false)
  const inEditor = page === 'Design a Problem'

  // Shows a notice and schedules its dismissal after 4.5 seconds.
  const toast = useCallback(message => {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 4500)
  }, [])

  const storage = useWorkspaceStorage({ setError, setModal, toast })
  const { profile, saved, busy,
    runStorageAction, saveLibraryWork, remove, authenticate, importBrowserWork, importableCount } = storage
  const savedDesigns = saved.filter(item => item.kind === 'Problem design')
  const { loadWorksheet, replaceWithGeneratedWorksheet, createWorksheetItem, markWorksheetSaved, ...generator } =
    useWorksheetGeneratorController(savedDesigns, { setError, toast })
  const { loadDesign, generateEditorWorksheet, createDesignItem, markDesignSaved, ...editor } =
    useProblemEditorController(generator.worksheetTemplate, setError)

  // Switches pages and clears the shared error.
  function changePage(next) {
    setPage(next)
    setError('')
  }

  // Loads the worksheet into the generator and its primary template into the editor.
  function loadWorksheetDraft(next, title, options = {}) {
    loadWorksheet(next, title, options)
    loadDesign(next.template, title, { savedDesign: options.savedDesign })
  }

  // Requires a title and serializes the active draft with any publication details.
  function buildDraftItem(kind, details) {
    const title = details?.title || (inEditor ? editor.designTitle : generator.title).trim()
    if (!title) throw new Error('Enter a title before saving.')
    const item = inEditor
      ? createDesignItem(generator.count, title, kind, Boolean(details))
      : createWorksheetItem(title, kind, Boolean(details))
    if (details) Object.assign(item, details)
    return item
  }

  const { clearEditingPublication, ...catalog } = useCatalogController(storage, {
    draftKind: inEditor ? 'Problem design' : 'Worksheet',
    buildDraftItem, loadDesign, loadWorksheetDraft, changePage, setError, setModal, toast,
  })

  // Clears catalog search on navigation and refreshes the catalog when entering it.
  function navigate(next) {
    changePage(next)
    catalog.setSearch('')
    if (next === 'Explore catalog') catalog.refreshCatalog()
  }

  // Clears the previous error and opens the account dialog.
  function openAccount() {
    setError('')
    setModal('profile')
  }

  // Opens an item as a worksheet draft and restores its saved answer visibility.
  function openInWorksheetGenerator(item) {
    try {
      const next = profile?.openSavedWork(item.id) || Worksheet.fromItem(item)
      clearEditingPublication()
      loadWorksheetDraft(next, item.title || item.name, {
        savedDesign: savedDesigns.find(entry => entry.id === item.id),
        showAnswers: item.showAnswers === true,
      })
      navigate('Create worksheet')
    } catch (error) {
      setError(error.message)
      toast(error.message)
    }
  }

  // Opens a saved problem design in the editor or a saved worksheet in the generator.
  function openSavedWork(item) {
    if (item.kind !== 'Problem design') {
      openInWorksheetGenerator(item)
    } else {
      try {
        const template = ProblemTemplate.fromItem(item)
        clearEditingPublication()
        loadDesign(template, item.title || item.name, { savedDesign: item })
        navigate('Design a Problem')
      } catch (error) {
        setError(error.message)
        toast(error.message)
      }
    }
  }

  // Generates a worksheet from the editor draft and opens it in the generator.
  function generateFromCanvas() {
    try {
      const next = generateEditorWorksheet(generator.count, savedDesigns)
      replaceWithGeneratedWorksheet(next, editor.designTitle)
      clearEditingPublication('Worksheet')
      navigate('Create worksheet')
      toast('Worksheet created from your problem layout.')
    } catch (error) {
      setError(error.message)
    }
  }

  // Saves the active draft to the private library in the requested format.
  function save(kind) {
    let request
    try {
      const item = buildDraftItem(kind)
      request = runStorageAction(async () => {
        const savedItem = await saveLibraryWork(item, false)
        if (!savedItem) return
        if (inEditor && kind === 'Problem design') markDesignSaved(savedItem)
        if (!inEditor && kind === 'Worksheet') markWorksheetSaved()
        setModal(null)
        toast(`${kind} saved to your library.`)
      })
    } catch (error) {
      setError(error.message)
    }
    return request
  }

  // Signs out and resets both drafts before returning to the overview.
  function signOut() {
    return storage.signOut(() => {
      const initial = defaultWorksheet()
      clearEditingPublication()
      loadWorksheetDraft(initial, initial.template.name)
      navigate('Overview')
    })
  }

  return {
    ...editor, ...generator, ...catalog,
    page, modal, setModal, notice, error, setError, help, setHelp, toast, navigate,
    profile, saved, busy,
    openAccount, authenticate, signOut, importBrowserWork, importableCount,
    openSavedWork, useTemplate: openInWorksheetGenerator, generateFromCanvas, save, remove,
  }
}
