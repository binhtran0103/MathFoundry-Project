import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { ProblemInstance } from '../src/models/worksheet.js'
import { catalogDetails } from '../src/models/catalog.js'
import { openWorkspaceStore } from './database.js'

const deriveKey = promisify(scrypt)
const cookieName = 'mf_session'
const sessionSeconds = 60 * 60 * 24 * 7
const maxBodySize = 512 * 1024
const itemIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

// Represents an API error with an HTTP status.
class RequestError extends Error {
  // Stores the status and message for the error response.
  constructor(status, message, conflicts) {
    super(message)
    this.status = status
    this.conflicts = conflicts
  }
}

function overwriteIdsFrom(body) {
  const ids = body.overwriteIds ?? []
  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && itemIdPattern.test(id))) {
    throw new RequestError(400, 'Choose valid library items to overwrite.')
  }
  return ids
}

function checkNameConflict(result) {
  if (result.conflicts) {
    throw new RequestError(409, 'You already saved work with this name and type.',
      result.conflicts.map(({ id, title }) => ({ id, title })))
  }
}

// Sends a JSON response with the given HTTP status.
function send(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(data))
}

// Reads and parses a JSON request body within the size limit.
async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Send a JSON request.')
  }
  const chunks = []
  let size = 0
  // Leave the connection open long enough to return a 413 for oversized bodies.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBodySize) {
      request.resume()
      throw new RequestError(413, 'This request is too large.')
    }
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {
    // Invalid JSON is handled below.
  }
  throw new RequestError(400, 'Send a JSON object.')
}

// Hashes a session token before database storage or lookup.
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

// Sets or clears the browser's session cookie.
function setSessionCookie(response, token, maxAge, secure) {
  response.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`)
}

// Normalizes and validates the submitted account details.
function normalizeCredentials(body, register) {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = body.password
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError(400, 'Enter a valid email address.')
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new RequestError(400, 'Use a password of 12 to 128 characters.')
  }
  if (register && (!name || name.length > 40)) {
    throw new RequestError(400, 'Enter a name of 1 to 40 characters.')
  }
  return { name, email, password }
}

// Checks that a worksheet or design is valid before saving.
function validateItem(item) {
  const additional = item?.additionalSources ?? []
  if (typeof item?.id !== 'string' || !itemIdPattern.test(item.id) ||
      typeof item.title !== 'string' || !item.title.trim() ||
      typeof item.tags !== 'string' || typeof item.grade !== 'string' ||
      (item.description != null && typeof item.description !== 'string') ||
      (item.showAnswers != null && typeof item.showAnswers !== 'boolean') ||
      !['Worksheet', 'Problem design'].includes(item.kind) ||
      !validSource(item) ||
      !Array.isArray(additional) || additional.length > 29 ||
      (item.kind === 'Problem design' && additional.length > 0) || !additional.every(validSource) ||
      !Array.isArray(item.problems) || item.count !== item.problems.length ||
      item.count > 30 || !item.problems.every(problem => validProblem(problem, additional.length))) {
    throw new RequestError(400, 'This worksheet or problem design is invalid.')
  }
  const sources = [item, ...additional]
  try {
    for (const problem of item.problems) {
      new ProblemInstance(problem, sources[problem.sourceIndex ?? 0].design.rule).solve()
    }
  } catch {
    throw new RequestError(400, 'This worksheet contains an invalid problem.')
  }
}

// Validates a design and its default layout in a worksheet snapshot.
function validSource(source) {
  const design = source?.design
  return typeof design?.rule === 'string' &&
    ['operator', 'style', 'operandFont', 'grade', 'tags'].every(key =>
      design[key] == null || typeof design[key] === 'string') &&
    (design.canvasItems == null || validCanvas(design.canvasItems)) &&
    validDesign(design) &&
    (source.layout == null || validLayout(source.layout)) &&
    (source.sourceLabel == null || typeof source.sourceLabel === 'string')
}

// Validates publication metadata for new and existing public items.
function publicationDetails(input, tags = '') {
  let details
  try {
    details = catalogDetails(input)
  } catch (error) {
    throw new RequestError(400, error.message)
  }
  if (/\b(fuck|shit|bitch|asshole)\b/i.test(`${details.title} ${details.description} ${tags}`)) {
    throw new RequestError(400, 'Please use classroom-appropriate catalog details.')
  }
  return details
}

// Checks the settings for legacy and current problem designs.
function validDesign(design) {
  let valid = false
  if (design.version !== 2) {
    valid = validOperand(design.a) && validOperand(design.b) &&
      (design.operands == null || Object.values(design.operands).every(validOperand))
  } else if (Array.isArray(design.canvasItems) && validDimension(design.canvasWidth) &&
      validDimension(design.canvasHeight) &&
      typeof design.expressionEdited === 'boolean' &&
      (design.nextOperandNumber == null ||
        (Number.isSafeInteger(design.nextOperandNumber) && design.nextOperandNumber >= 1))) {
    const elements = design.canvasItems.flatMap(item =>
      item.type === 'fraction' ? [item, item.numerator, item.denominator] : [item])
    const operands = elements.filter(item => item.type === 'operand')
    valid = operands.length >= 2 &&
      operands.every(item => /^[A-Z][A-Z0-9]*$/.test(item.value) && validOperand(item.constraint)) &&
      new Set(operands.map(item => item.value)).size === operands.length &&
      new Set(elements.map(item => item.id)).size === elements.length
  }
  return valid
}

// Checks the shape of an operand's generation settings.
function validOperand(config) {
  return ['random', 'fixed', 'formula'].includes(config?.mode) &&
    (config.formula === undefined || typeof config.formula === 'string') &&
    (config.mode !== 'formula' || Boolean(config.formula?.trim())) &&
    (config.multipleOf == null || typeof config.multipleOf === 'string') &&
    ['min', 'max', 'multiple', 'value'].every(key =>
      config[key] == null || typeof config[key] === 'string' || Number.isFinite(config[key]))
}

// Checks the types and positions of saved canvas items.
function validCanvas(items) {
  return Array.isArray(items) && items.every(item =>
    typeof item?.id === 'string' && Number.isFinite(item.x) && Number.isFinite(item.y) &&
    (item.type === 'fraction'
      ? ['any', 'less', 'greater'].includes(item.relation) &&
        (item.answerPart == null || ['numerator', 'denominator'].includes(item.answerPart)) &&
        [item.numerator, item.denominator].every(part => part?.type === 'operand' &&
          typeof part.id === 'string' && typeof part.value === 'string' && validOperand(part.constraint))
      : ['operand', 'operator', 'style', 'answer', 'bar'].includes(item.type) && typeof item.value === 'string') &&
    (item.width == null || Number.isFinite(item.width)) && (item.height == null || Number.isFinite(item.height)))
}

// Accepts an omitted dimension or a finite positive size.
function validDimension(value) {
  return value == null || (Number.isFinite(value) && value > 0)
}

// Checks a saved layout and any canvas items it contains.
function validLayout(layout) {
  return layout && typeof layout === 'object' && (Array.isArray(layout)
    ? validCanvas(layout)
    : validDimension(layout.canvasWidth) && validDimension(layout.canvasHeight) &&
      (layout.items == null || validCanvas(layout.items)))
}

// Checks the saved fields for an individual problem.
function validProblem(problem, maxSourceIndex) {
  let valid = false
  if (problem && typeof problem === 'object') {
    const { a, b, answer, expression, layout, values, sourceIndex = 0 } = problem
    valid = Number.isInteger(sourceIndex) && sourceIndex >= 0 && sourceIndex <= maxSourceIndex &&
      (answer == null || Number.isFinite(answer) || typeof answer === 'boolean') &&
      (a == null || Number.isFinite(a)) && (b == null || Number.isFinite(b)) &&
      (expression == null || typeof expression === 'string') &&
      (layout == null || validLayout(layout)) &&
      (values == null || Object.values(values).every(value => value == null || Number.isFinite(value)))
  }
  return valid
}

// Creates the workspace API and opens its database.
export function createApi(path, { origin, secureCookies = false } = {}) {
  const store = openWorkspaceStore(path)
  const authAttempts = new Map()

  // Limits account attempts by client address.
  function checkAuthLimit(request) {
    const now = Date.now()
    for (const [address, attempt] of authAttempts) {
      if (attempt.until <= now) authAttempts.delete(address)
    }
    const address = request.socket.remoteAddress
    const attempt = authAttempts.get(address) || { count: 0, until: now + 60_000 }
    if (attempt.count >= 10 || authAttempts.size >= 10_000) {
      throw new RequestError(429, 'Too many account attempts. Try again in a minute.')
    }
    attempt.count += 1
    authAttempts.set(address, attempt)
  }

  // Collects the current profile, saved work, and public catalog.
  function workspace(user) {
    return {
      profile: user ?? null,
      saved: user ? store.listSaved(user.id) : [],
      published: store.listPublished(user?.id),
    }
  }

  // Routes API requests and sends the corresponding workspace response.
  async function handle(request, response, pathname) {
    const { method, headers } = request
    if (method !== 'GET' && (headers['sec-fetch-site'] === 'cross-site' ||
        (headers.origin && headers.origin !== (origin || `http${secureCookies ? 's' : ''}://${headers.host}`)))) {
      throw new RequestError(403, 'Open MathFoundry directly to make changes.')
    }
    const token = headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)
    const tokenHash = token ? hashToken(token) : null
    const user = store.getUser(tokenHash, Date.now())

    let status = 200
    let responseUser = user
    const register = pathname === '/api/register'
    if (method === 'POST' && (register || pathname === '/api/login')) {
      checkAuthLimit(request)
      const { name, email, password } = normalizeCredentials(await readJson(request), register)
      const existing = register ? null : store.getCredentials(email)
      const salt = existing?.salt || randomBytes(16).toString('hex')
      const hash = await deriveKey(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
      if (!register && (!existing || !timingSafeEqual(hash, Buffer.from(existing.password_hash, 'hex')))) {
        throw new RequestError(401, 'Email or password is incorrect.')
      }
      const profile = { id: existing?.id || randomUUID(), name: existing?.name || name, email }
      const newToken = randomBytes(32).toString('hex')
      const credentials = register ? { salt, passwordHash: hash.toString('hex') } : null
      const now = Date.now()
      if (!store.startSession(profile, credentials, hashToken(newToken), tokenHash, now, now + sessionSeconds * 1000)) {
        throw new RequestError(409, 'An account with this email already exists.')
      }
      setSessionCookie(response, newToken, sessionSeconds, secureCookies)
      status = register ? 201 : 200
      responseUser = profile
    } else if (method !== 'GET' || pathname !== '/api/workspace') {
      const itemId = pathname.startsWith('/api/library/') ? pathname.slice('/api/library/'.length) : ''
      const publicationId = pathname.startsWith('/api/catalog/') ? pathname.slice('/api/catalog/'.length) : ''
      const managePublication = ['PATCH', 'DELETE'].includes(method) && itemIdPattern.test(publicationId)
      const savedItemToPublish = method === 'POST' && itemId.endsWith('/publish') ? itemId.slice(0, -'/publish'.length) : ''
      const publishSavedItem = itemIdPattern.test(savedItemToPublish)
      if (!(method === 'POST' && ['/api/logout', '/api/library'].includes(pathname)) &&
          !(method === 'DELETE' && itemIdPattern.test(itemId)) && !managePublication && !publishSavedItem) {
        throw new RequestError(404, 'This endpoint does not exist.')
      }
      if (!user) throw new RequestError(401, 'Sign in to access your library.')
      if (headers['x-mathfoundry-account'] !== user.id) {
        throw new RequestError(409, 'Your account changed. Reload the page to continue.')
      }

      if (pathname === '/api/logout') {
        store.deleteSession(tokenHash)
        setSessionCookie(response, '', 0, secureCookies)
        responseUser = null
      } else if (publishSavedItem) {
        const body = await readJson(request)
        const now = Date.now()
        if (!store.getUser(tokenHash, now)) throw new RequestError(401, 'Sign in again to publish your work.')
        const result = store.publishSavedItem(user.id, savedItemToPublish, item => publicationDetails(body, item.tags), now)
        if (result === 'missing') throw new RequestError(404, 'This saved item could not be found in your library.')
        if (result === 'published') throw new RequestError(409, 'This item is already published in the catalog.')
      } else if (managePublication) {
        let details
        let replacement
        let overwriteIds
        if (method === 'PATCH') {
          const body = await readJson(request)
          overwriteIds = overwriteIdsFrom(body)
          replacement = body.item
          if (replacement != null) {
            validateItem(replacement)
            if (replacement.id !== publicationId) throw new RequestError(400, 'This update must match the publication.')
          }
          details = publicationDetails(body, replacement?.tags)
        }
        if (!store.getUser(tokenHash, Date.now())) throw new RequestError(401, 'Sign in again to manage your publication.')
        const result = method === 'PATCH'
          ? store.editPublication(user.id, publicationId, details, replacement, overwriteIds)
          : { changed: store.unpublish(user.id, publicationId) }
        checkNameConflict(result)
        if (!result.changed) throw new RequestError(404, 'This publication could not be found in your account.')
      } else if (method === 'DELETE') {
        store.removeItem(user.id, itemId)
      } else {
        const body = await readJson(request)
        const { item, publish } = body
        validateItem(item)
        if (!store.getUser(tokenHash, Date.now())) throw new RequestError(401, 'Sign in again to save your work.')
        const record = publish === true ? { ...item, ...publicationDetails(item, item.tags) } : item
        const result = store.saveItem(user.id, record, publish === true, Date.now(), overwriteIdsFrom(body))
        checkNameConflict(result)
        if (result.idConflict) throw new RequestError(409, 'This item has already been saved under a different name.')
        if (!result.changed) {
          const kind = item.kind === 'Worksheet' ? 'worksheets' : 'problem templates'
          throw new RequestError(409, `Your account has reached the storage limit for ${kind}. Delete a private item of the same type to free a slot.`)
        }
      }
    }
    return send(response, status, workspace(responseUser))
  }

  return {
    // Passes API requests to the handler and forwards other requests.
    middleware(request, response, next) {
      const pathname = request.url?.split('?')[0]
      if (!pathname?.startsWith('/api/')) return next()
      handle(request, response, pathname).catch(error => {
        if (error instanceof RequestError) {
          return send(response, error.status, { error: error.message, conflicts: error.conflicts })
        }
        console.error(error)
        send(response, 500, { error: 'MathFoundry could not complete the request.' })
      })
    },
    // Closes the workspace database.
    close: store.close,
  }
}
