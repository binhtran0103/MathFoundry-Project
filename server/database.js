import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { confirmsOverwrite, libraryNameMatches } from '../src/models/library.js'

// Opens the SQLite database and initializes its schema.
function openDatabase(path) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.exec('BEGIN IMMEDIATE')
  try {
    const { user_version: version } = db.prepare('PRAGMA user_version').get()
    if (version > 2) throw new Error('This MathFoundry database requires a newer app version.')
    if (version === 0) db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        salt TEXT NOT NULL,
        password_hash TEXT NOT NULL
      ) STRICT;
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX sessions_expiration ON sessions(expires_at);
      CREATE TABLE library_items (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL,
        payload TEXT NOT NULL CHECK (json_valid(payload)),
        in_library INTEGER NOT NULL DEFAULT 1 CHECK (in_library IN (0, 1)),
        published INTEGER NOT NULL CHECK (published IN (0, 1)),
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, item_id)
      ) STRICT;
      CREATE INDEX catalog_items ON library_items(created_at DESC) WHERE published = 1;
    `)
    if (version < 2) db.exec(`
      ALTER TABLE library_items ADD COLUMN library_payload TEXT CHECK (json_valid(library_payload) OR library_payload IS NULL);
      PRAGMA user_version = 2;
    `)
    db.exec('COMMIT')
    return db
  } catch (error) {
    db.exec('ROLLBACK')
    db.close()
    throw error
  }
}

const libraryLimits = {
  'Problem design': 100,
  Worksheet: 50,
}

// Opens the database and prepares operations for accounts, sessions, and saved work.
export function openWorkspaceStore(path) {
  const db = openDatabase(path)
  const getUser = db.prepare(`
    SELECT users.id, users.name, users.email FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE token_hash = ? AND expires_at > ?
  `)
  const getCredentials = db.prepare('SELECT * FROM users WHERE email = ?')
  const insertUser = db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING')
  const insertSession = db.prepare('INSERT INTO sessions VALUES (?, ?, ?)')
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?')
  const deleteExpired = db.prepare('DELETE FROM sessions WHERE expires_at <= ?')
  const listItems = db.prepare(`
    SELECT COALESCE(library_payload, payload) AS payload FROM library_items
    WHERE user_id = ? AND in_library = 1 ORDER BY created_at DESC, rowid DESC
  `)
  const listPublic = db.prepare(`
    SELECT user_id, item_id, payload, created_at, users.name AS creator
    FROM library_items JOIN users ON users.id = library_items.user_id
    WHERE published = 1 ORDER BY created_at DESC, library_items.rowid DESC
  `)
  const insertItem = db.prepare(`
    INSERT INTO library_items (user_id, item_id, payload, published, created_at)
    SELECT :userId, :itemId, :payload, :published, :createdAt
    WHERE (SELECT COUNT(*) FROM library_items
           WHERE user_id = :userId AND json_extract(payload, '$.kind') = :kind) < :limit
  `)
  const getItem = db.prepare(`
    SELECT in_library, json_extract(payload, '$.kind') AS kind FROM library_items WHERE user_id = ? AND item_id = ?
  `)
  const replaceItem = db.prepare(`
    UPDATE library_items
    SET library_payload = CASE WHEN published = 1 AND :published = 0 THEN :payload END,
        payload = CASE WHEN published = 1 AND :published = 0 THEN payload ELSE :payload END,
        published = MAX(published, :published),
        in_library = 1
    WHERE user_id = :userId AND item_id = :itemId
  `)
  const removeItem = db.prepare('DELETE FROM library_items WHERE user_id = ? AND item_id = ? AND published = 0')
  const hideItem = db.prepare('UPDATE library_items SET in_library = 0 WHERE user_id = ? AND item_id = ? AND published = 1')
  const getSavedItem = db.prepare(`
    SELECT payload, published FROM library_items WHERE user_id = ? AND item_id = ? AND in_library = 1
  `)
  const publishItem = db.prepare(`
    UPDATE library_items SET library_payload = payload, payload = ?, published = 1, created_at = ?
    WHERE user_id = ? AND item_id = ?
  `)
  const getPublication = db.prepare(`
    SELECT payload, library_payload, in_library FROM library_items
    WHERE user_id = ? AND item_id = ? AND published = 1
  `)
  const updatePublication = db.prepare('UPDATE library_items SET payload = ? WHERE user_id = ? AND item_id = ? AND published = 1')
  const removeHiddenPublication = db.prepare('DELETE FROM library_items WHERE user_id = ? AND item_id = ? AND published = 1 AND in_library = 0')
  const unpublishItem = db.prepare(`
    UPDATE library_items SET published = 0, payload = COALESCE(library_payload, payload), library_payload = NULL
    WHERE user_id = ? AND item_id = ? AND published = 1
  `)

  const listSaved = userId => listItems.all(userId).map(row => JSON.parse(row.payload))
  const removeSaved = (userId, itemId) => {
    if (!removeItem.run(userId, itemId).changes) hideItem.run(userId, itemId)
  }
  const writeTransaction = action => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return {
    // Finds the profile for a current session.
    getUser: (tokenHash, now) => getUser.get(tokenHash, now),
    // Looks up the stored credentials for an email address.
    getCredentials: email => getCredentials.get(email),
    // Creates a session and, for registration, inserts the account in the same transaction.
    startSession(profile, credentials, tokenHash, previousTokenHash, now, expiresAt) {
      db.exec('BEGIN IMMEDIATE')
      let started
      try {
        started = !credentials || Boolean(insertUser.run(
          profile.id, profile.name, profile.email, credentials.salt, credentials.passwordHash,
        ).changes)
        if (started) {
          deleteExpired.run(now)
          if (previousTokenHash) deleteSession.run(previousTokenHash)
          insertSession.run(tokenHash, profile.id, expiresAt)
          db.exec('COMMIT')
        } else {
          db.exec('ROLLBACK')
        }
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return started
    },
    // Ends the session for the supplied token hash.
    deleteSession: tokenHash => deleteSession.run(tokenHash),
    // Loads the user's visible library items.
    listSaved,
    // Loads public catalog items with IDs scoped to their owners.
    listPublished: viewerId => listPublic.all().map(row => ({
      ...JSON.parse(row.payload),
      id: `${row.user_id}/${row.item_id}`,
      creator: row.creator,
      publishedAt: new Date(row.created_at).toISOString(),
      publicationId: viewerId === row.user_id ? row.item_id : undefined,
    })),
    publishSavedItem(userId, itemId, getDetails, now) {
      return writeTransaction(() => {
        const row = getSavedItem.get(userId, itemId)
        let result = 'missing'
        if (row?.published) {
          result = 'published'
        } else if (row) {
          const item = JSON.parse(row.payload)
          const details = getDetails(item)
          const payload = { ...item, ...details, name: details.title }
          publishItem.run(JSON.stringify(payload), now, userId, itemId)
          result = 'created'
        }
        return result
      })
    },
    editPublication(userId, itemId, details, replacement, overwriteIds) {
      return writeTransaction(() => {
        const row = getPublication.get(userId, itemId)
        let result = {}
        if (row) {
          const original = JSON.parse(row.payload)
          if (!replacement || replacement.kind === original.kind) {
            const payload = { ...(replacement || original), ...details, name: details.title }
            const matches = row.in_library && !row.library_payload
              ? libraryNameMatches(listSaved(userId), payload).filter(item => item.id !== itemId)
              : []
            if (matches.length && !confirmsOverwrite(matches, overwriteIds)) {
              result = { conflicts: matches }
            } else {
              const changed = Boolean(updatePublication.run(JSON.stringify(payload), userId, itemId).changes)
              if (changed) for (const match of matches) removeSaved(userId, match.id)
              result = { changed }
            }
          }
        }
        return result
      })
    },
    unpublish(userId, itemId) {
      return Boolean(removeHiddenPublication.run(userId, itemId).changes || unpublishItem.run(userId, itemId).changes)
    },
    // Saves or restores an item, counting new items against the limit for their kind.
    saveItem(userId, item, publish, now, overwriteIds) {
      return writeTransaction(() => {
        const matches = libraryNameMatches(listSaved(userId), item)
        let result
        if (matches.length && !confirmsOverwrite(matches, overwriteIds)) {
          result = { conflicts: matches }
        } else {
          const itemId = matches[0]?.id ?? item.id
          const existing = getItem.get(userId, itemId)
          const payload = JSON.stringify({ ...item, id: itemId, name: item.title, popularity: 0 })
          const params = { userId, itemId, payload, published: Number(publish) }
          if (existing && (existing.kind !== item.kind || (existing.in_library && !matches.length))) {
            result = { idConflict: true }
          } else {
            const changed = Boolean((existing ? replaceItem.run(params)
              : insertItem.run({ ...params, createdAt: now, kind: item.kind, limit: libraryLimits[item.kind] })).changes)
            if (changed) for (const duplicate of matches.slice(1)) removeSaved(userId, duplicate.id)
            result = { changed }
          }
        }
        return result
      })
    },
    // Removes private work or hides a published item from the user's library.
    removeItem: removeSaved,
    // Closes the workspace database.
    close: () => db.close(),
  }
}
