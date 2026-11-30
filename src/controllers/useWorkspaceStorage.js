// Manages the workspace snapshot, guest browser storage, and signed-in library access.
// Prevents overlapping storage actions and handles account sessions, saves, overwrite prompts, removals, and imports.

import { useEffect, useRef, useState } from 'react'
import { User } from '../models/user.js'
import { libraryNameMatches, saveBrowserWork } from '../models/library.js'
import { read, write } from '../models/storage.js'
import { workspaceRequest } from '../models/workspaceApi.js'

// Asks whether to replace the conflicting saved items.
function confirmOverwrite(item, matches) {
  const kind = item.kind.toLowerCase()
  const existing = matches.length === 1 ? `the saved ${kind}` : `all ${matches.length} saved ${kind}s`
  return window.confirm(`Overwrite ${existing} named “${matches[0].title || matches[0].name}” with this version?`)
}

// Exposes the active account, library, published items, and shared storage actions.
export default function useWorkspaceStorage({ setError, setModal, toast }) {
  const [guestItems, setGuestItems] = useState(() => read('mf-saved', []))
  const [workspace, setWorkspace] = useState({ profile: null, saved: [], published: [] })
  const [catalogError, setCatalogError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const { published } = workspace
  const profile = workspace.profile ? new User(workspace.profile, workspace.saved) : null
  const saved = profile?.library ?? guestItems
  const importable = profile?.browserWorkToImport(guestItems) ?? []

  // Loads the workspace on mount and aborts the request when the effect is cleaned up.
  useEffect(() => {
    const request = new AbortController()
    workspaceRequest('workspace', { signal: request.signal })
      .then(setWorkspace)
      .catch(() => {
        if (!request.signal.aborted) {
          setCatalogError('The public catalog is unavailable.')
          toast('Account storage is unavailable. Reload to reconnect.')
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false)
      })
    return () => request.abort()
  }, [toast])

  // Skips actions during initial loading or another action and reports failures through the supplied handler.
  async function runStorageAction(action, reportError = setError) {
    if (loading || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      reportError(error.message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  // Sends a workspace request for the current account.
  function accountRequest(path, options) {
    return workspaceRequest(path, { ...options, accountId: profile.id })
  }

  // Writes account work and retries with confirmed overwrite IDs when the server reports conflicts.
  // Returns the updated workspace on success or no result if the user cancels.
  async function writeAccountWork(item, path, method, body) {
    let result
    let overwriteIds = []
    let cancelled = false
    while (!result && !cancelled) {
      try {
        result = await accountRequest(path, { method, body: { ...body, overwriteIds } })
        setWorkspace(result)
      } catch (error) {
        if (!error.conflicts?.length) throw error
        cancelled = !confirmOverwrite(item, error.conflicts)
        overwriteIds = error.conflicts.map(match => match.id)
      }
    }
    return result
  }

  // Replaces the guest library in browser storage and updates the displayed items.
  function updateGuestLibrary(items) {
    write('mf-saved', items)
    setGuestItems(items)
  }

  // Saves an item to the active library and optionally publishes it for a signed-in user.
  async function saveLibraryWork(item, publish) {
    let savedItem
    if (profile) {
      const nextWorkspace = await writeAccountWork(item, 'library', 'POST', { item, publish })
      if (nextWorkspace) {
        savedItem = libraryNameMatches(nextWorkspace.saved, item)[0]
        setCatalogError('')
      }
    } else {
      if (publish) throw new Error('Sign in to publish to the catalog.')
      const result = saveBrowserWork(item, confirmOverwrite)
      if (result) {
        savedItem = result.savedItem
        setGuestItems(result.items)
      }
    }
    return savedItem
  }

  // Removes an item from the current library.
  function remove(id) {
    return runStorageAction(async () => {
      if (profile) {
        setWorkspace(await accountRequest(`library/${id}`, { method: 'DELETE' }))
      } else {
        updateGuestLibrary(read('mf-saved', []).filter(item => item.id !== id))
      }
      toast('Removed from your library.')
    }, toast)
  }

  // Signs in or registers an account and loads its workspace.
  function authenticate(form, register) {
    const body = Object.fromEntries(new FormData(form))
    return runStorageAction(async () => {
      setWorkspace(await workspaceRequest(register ? 'register' : 'login', { method: 'POST', body }))
      setModal(null)
      toast(register ? 'Your account is ready.' : 'Signed in.')
    })
  }

  // Ends the account session, loads the guest workspace, and resets the drafts through the caller.
  function signOut(resetDrafts) {
    return runStorageAction(async () => {
      setWorkspace(await accountRequest('logout', { method: 'POST' }))
      resetDrafts()
      setModal(null)
      toast('Signed out.')
    })
  }

  // Copies eligible browser-saved items into the signed-in library.
  function importBrowserWork() {
    return runStorageAction(async () => {
      let imported = false
      for (const item of importable) {
        const result = await writeAccountWork(item, 'library', 'POST', {
          item: { ...item, importedBrowserItemId: item.id }, publish: false,
        })
        if (result) imported = true
      }
      if (imported) toast('Browser work copied to your private library.')
    }, toast)
  }

  return {
    profile, saved, published, setWorkspace, catalogError, setCatalogError, loading, busy: busy || loading,
    runStorageAction, accountRequest, writeAccountWork, saveLibraryWork,
    remove, authenticate, signOut, importBrowserWork, importableCount: importable.length,
  }
}
