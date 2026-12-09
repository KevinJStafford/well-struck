import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const fallbackPath = join(dirname(fileURLToPath(import.meta.url)), 'src/playlist.json')
const playlistId = 'PLeqLc5Lf0YFE'
const playlistBrowseId = `VL${playlistId}`
const virtualId = 'virtual:playlist'
const resolvedId = '\0virtual:playlist'

function toSeconds(label) {
  const parts = String(label || '').split(':')
  if (!parts.length || parts.some((part) => !/^\d+$/.test(part))) return 0
  return parts.reduce((total, part) => total * 60 + Number(part), 0)
}

function findLength(node) {
  let length = ''
  const walk = (value) => {
    if (!value || typeof value !== 'object' || length) return
    if (
      typeof value.text === 'string' &&
      String(value.badgeStyle || '').startsWith('THUMBNAIL')
    ) {
      length = value.text
      return
    }
    for (const child of Object.values(value)) walk(child)
  }
  walk(node)
  return length
}

function findWhen(metadata) {
  const bits = []
  const walk = (value) => {
    if (!value || typeof value !== 'object') return
    if (value.text && typeof value.text.content === 'string') bits.push(value.text.content)
    for (const child of Object.values(value)) walk(child)
  }
  walk(metadata?.lockupMetadataViewModel?.metadata)
  for (let i = bits.length - 1; i >= 0; i -= 1) {
    const bit = bits[i]
    if (bit !== 'Well Struck!' && !/view/i.test(bit)) return bit
  }
  return ''
}

function extractEpisodes(data) {
  const episodes = []
  const seen = new Set()
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (
      node.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' &&
      node.contentId &&
      node.metadata &&
      !seen.has(node.contentId)
    ) {
      seen.add(node.contentId)
      const title = node.metadata.lockupMetadataViewModel?.title?.content || 'Untitled'
      const length = findLength(node.contentImage)
      const seconds = toSeconds(length)
      episodes.push({
        id: node.contentId,
        title,
        length,
        seconds,
        when: findWhen(node.metadata),
        full: seconds >= 600,
      })
    }
    for (const child of Object.values(node)) walk(child)
  }
  walk(data)
  return episodes
}

const youtubeContext = {
  client: {
    clientName: 'WEB',
    clientVersion: '2.20261206.00.00',
    hl: 'en',
    gl: 'US',
  },
}

function findContinuation(data) {
  let token = ''
  const walk = (node) => {
    if (!node || typeof node !== 'object' || token) return
    if (typeof node.continuationCommand?.token === 'string') {
      token = node.continuationCommand.token
      return
    }
    for (const child of Object.values(node)) walk(child)
  }
  walk(data)
  return token
}

async function fetchBrowse(body) {
  const response = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: {
      'content-type': 'application/json',
      origin: 'https://www.youtube.com',
      'user-agent': 'Mozilla/5.0',
    },
    body: JSON.stringify({ context: youtubeContext, ...body }),
  })
  if (!response.ok) throw new Error(`YouTube responded ${response.status}`)
  return response.json()
}

async function loadPlaylist() {
  try {
    const first = await fetchBrowse({ browseId: playlistBrowseId })
    let episodes = extractEpisodes(first)
    let token = findContinuation(first)
    const seen = new Set(episodes.map((episode) => episode.id))

    for (let page = 0; token && page < 5; page += 1) {
      const next = await fetchBrowse({ continuation: token })
      const fresh = extractEpisodes(next).filter((episode) => !seen.has(episode.id))
      if (!fresh.length) break
      for (const episode of fresh) seen.add(episode.id)
      episodes = episodes.concat(fresh)
      token = findContinuation(next)
    }

    if (!episodes.length) throw new Error('YouTube playlist returned no videos')
    console.log(`[playlist] ${episodes.length} tapes, latest: ${episodes[0].title}`)
    return episodes
  } catch (error) {
    console.warn(`[playlist] using saved list (${error.message})`)
    return JSON.parse(readFileSync(fallbackPath, 'utf8'))
  }
}

function playlistPlugin() {
  let pending
  return {
    name: 'well-struck-playlist',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    load(id) {
      if (id !== resolvedId) return
      pending ??= loadPlaylist()
      return pending.then(
        (episodes) =>
          `export const playlistId = ${JSON.stringify(playlistId)}\nexport default ${JSON.stringify(episodes)}`
      )
    },
  }
}

export default defineConfig({
  plugins: [playlistPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
})
