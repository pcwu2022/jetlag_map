import 'maplibre-gl/dist/maplibre-gl.css'
import { Map as MapLibreMap, Marker, Popup } from 'maplibre-gl'
import './style.css'

interface SeasonIndexEntry {
  id: string
  number: number
  title: string
  file: string
  startTime: string
  endTime: string
  status?: string
}

interface Player {
  id: string
  name: string
  color: string
  portrait: string
  alt?: string
}

interface Place {
  id: string
  name: string
  coordinates: [number, number]
  description?: string
  source?: string
}

interface SeasonEvent {
  id: string
  time: string
  placeId: string
  players: string[]
  episode?: number
  label?: string
  source?: string
}

interface Season {
  schemaVersion: number
  id: string
  number: number
  title: string
  description?: string
  timeZone: string
  startTime: string
  endTime: string
  players: Player[]
  places: Place[]
  events: SeasonEvent[]
}

const app = document.querySelector<HTMLDivElement>('#app')!
const dataBase = import.meta.env.BASE_URL

app.innerHTML = `
  <div id="map" aria-label="Interactive season map"></div>
  <header class="season-picker panel">
    <label for="season-select">Season</label>
    <select id="season-select" aria-label="Select season"></select>
  </header>
  <aside id="player-key" class="panel" aria-label="Player key"></aside>
  <button id="fit-season" class="panel icon-button" type="button" aria-label="Fit map to season" title="Fit season">⤢</button>
  <button id="trails-toggle" class="panel icon-button" type="button" aria-label="Toggle trails" aria-pressed="false" title="Toggle trails">⌁</button>
  <section class="timeline panel" aria-label="Playback timeline">
    <div class="timeline-row">
      <button id="step-back" class="control" type="button" aria-label="Step backward">‹</button>
      <button id="play" class="control primary" type="button" aria-label="Play">▶</button>
      <button id="step-forward" class="control" type="button" aria-label="Step forward">›</button>
      <time id="current-time" aria-live="off"></time>
      <select id="speed" class="speed" aria-label="Playback speed">
        <option value="0.5">0.5×</option>
        <option value="1" selected>1×</option>
        <option value="2">2×</option>
        <option value="4">4×</option>
        <option value="8">8×</option>
      </select>
    </div>
    <input id="timeline-range" type="range" min="0" max="1000" value="0" aria-label="Season timeline" />
  </section>
  <div id="status" class="status" role="status"></div>
`

const map = new MapLibreMap({
  container: 'map',
  style: {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap contributors'
      }
    },
    layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
  },
  center: [0, 20],
  zoom: 1.5,
  attributionControl: { compact: true }
})

const seasonSelect = document.querySelector<HTMLSelectElement>('#season-select')!
const range = document.querySelector<HTMLInputElement>('#timeline-range')!
const playButton = document.querySelector<HTMLButtonElement>('#play')!
const currentTime = document.querySelector<HTMLTimeElement>('#current-time')!
const speedSelect = document.querySelector<HTMLSelectElement>('#speed')!
const playerKey = document.querySelector<HTMLDivElement>('#player-key')!
const status = document.querySelector<HTMLDivElement>('#status')!
const trailsButton = document.querySelector<HTMLButtonElement>('#trails-toggle')!

let season: Season | null = null
let selectedTime = 0
let playing = false
let speed = 1
let animationFrame = 0
let lastFrameTime = 0
let trailsEnabled = false
let seasonIndex: SeasonIndexEntry[] = []
const markers = new Map<string, Marker>()

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  }[character]!))
}

function setStatus(message: string, error = false) {
  status.textContent = message
  status.classList.toggle('visible', Boolean(message))
  status.classList.toggle('error', error)
}

function baseUrl(path: string) {
  return `${dataBase}${path.replace(/^\//, '')}`
}

function formatTime(ms: number) {
  if (!season) return ''
  return new Intl.DateTimeFormat(undefined, {
    timeZone: season.timeZone,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(new Date(ms))
}

function updateUrl() {
  if (!season) return
  const url = new URL(window.location.href)
  url.searchParams.set('season', season.id)
  url.searchParams.set('t', new Date(selectedTime).toISOString())
  window.history.replaceState({}, '', url)
}

function setSelectedTime(ms: number) {
  if (!season) return
  const start = Date.parse(season.startTime)
  const end = Date.parse(season.endTime)
  selectedTime = Math.max(start, Math.min(end, ms))
  range.value = String(end === start ? 0 : ((selectedTime - start) / (end - start)) * 1000)
  range.setAttribute('aria-valuetext', formatTime(selectedTime))
  currentTime.textContent = formatTime(selectedTime)
  currentTime.dateTime = new Date(selectedTime).toISOString()
  renderPositions()
  updateUrl()
}

function getPositions(): Array<{ place: Place; players: Player[] }> {
  if (!season) return []
  const latest = new Map<string, SeasonEvent>()
  for (const event of [...season.events].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
    if (Date.parse(event.time) > selectedTime) break
    for (const playerId of event.players) latest.set(playerId, event)
  }
  const groups = new Map<string, Player[]>()
  for (const [playerId, event] of latest) {
    const player = season.players.find((item) => item.id === playerId)
    if (!player) continue
    const group = groups.get(event.placeId) ?? []
    group.push(player)
    groups.set(event.placeId, group)
  }
  return [...groups.entries()].map(([placeId, players]) => ({
    place: season!.places.find((item) => item.id === placeId)!,
    players
  })).filter((item) => item.place)
}

function portraitMarkup(player: Player) {
  const src = baseUrl(player.portrait)
  const alt = player.alt || `Portrait of ${player.name}`
  return `<span class="portrait"><img src="${src}" alt="${escapeHtml(alt)}" /><span class="portrait-fallback">${escapeHtml(player.name.slice(0, 2).toUpperCase())}</span></span>`
}

function markerElement(place: Place, players: Player[]) {
  const element = document.createElement('div')
  element.className = 'portrait-marker'
  element.tabIndex = 0
  element.setAttribute('role', 'button')
  element.setAttribute('aria-label', `${players.map((p) => p.name).join(', ')} at ${place.name}`)
  if (players.length === 1) {
    element.innerHTML = `<span class="marker-ring" style="--ring:${players[0].color}">${portraitMarkup(players[0])}</span>`
  } else {
    const visible = players.slice(0, 3)
    element.innerHTML = `<span class="marker-ring composite">${visible.map(portraitMarkup).join('')}${players.length > 3 ? `<span class="overflow">+${players.length - 3}</span>` : ''}</span>`
  }
  element.querySelectorAll('img').forEach((image) => {
    image.addEventListener('error', () => image.classList.add('missing'))
  })
  return element
}

function renderPositions() {
  if (!map.loaded() || !season) return
  const positions = getPositions()
  const activeIds = new Set(positions.map((item) => item.place.id))
  for (const [placeId, marker] of markers) {
    if (!activeIds.has(placeId)) {
      marker.remove()
      markers.delete(placeId)
    }
  }
  for (const item of positions) {
    let marker = markers.get(item.place.id)
    if (!marker) {
      const element = markerElement(item.place, item.players)
      const popup = new Popup({ closeButton: true, closeOnClick: true, offset: 18, className: 'player-popup' })
        .setHTML(`<strong>${escapeHtml(item.place.name)}</strong><div>${item.players.map((player) => `<span style="color:${player.color}">●</span> ${escapeHtml(player.name)}`).join('<br>')}</div>${item.place.description ? `<p>${escapeHtml(item.place.description)}</p>` : ''}`)
      marker = new Marker({ element, anchor: 'bottom' }).setLngLat(item.place.coordinates).setPopup(popup).addTo(map)
      element.addEventListener('click', () => marker?.togglePopup())
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          marker?.togglePopup()
        }
      })
      markers.set(item.place.id, marker)
    } else {
      const replacement = markerElement(item.place, item.players)
      const element = marker.getElement()
      element.innerHTML = replacement.innerHTML
      element.className = replacement.className
      element.setAttribute('aria-label', replacement.getAttribute('aria-label') || '')
    }
  }
  renderTrails()
}

function renderTrails() {
  if (map.getLayer('trail-lines')) map.removeLayer('trail-lines')
  if (map.getSource('trails')) map.removeSource('trails')
  if (!season || !trailsEnabled) return
  const features = season.players.map((player) => {
    const coordinates = season!.events
      .filter((event) => Date.parse(event.time) <= selectedTime && event.players.includes(player.id))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
      .map((event) => season!.places.find((place) => place.id === event.placeId)?.coordinates)
      .filter((coordinate): coordinate is [number, number] => Boolean(coordinate))
    return {
      type: 'Feature',
      properties: { color: player.color },
      geometry: { type: 'LineString', coordinates }
    }
  }).filter((feature) => feature.geometry.coordinates.length > 1)
  if (!features.length) return
  map.addSource('trails', { type: 'geojson', data: { type: 'FeatureCollection', features } })
  map.addLayer({
    id: 'trail-lines',
    type: 'line',
    source: 'trails',
    paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-opacity': 0.55, 'line-dasharray': [2, 2] }
  })
}

function fitSeason() {
  if (!season) return
  if (season.places.length === 1) {
    map.flyTo({ center: season.places[0].coordinates, zoom: 8 })
  } else {
    const lngs = season.places.map((place) => place.coordinates[0])
    const lats = season.places.map((place) => place.coordinates[1])
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 80, maxZoom: 10 })
  }
}

function renderPlayerKey() {
  if (!season) return
  playerKey.innerHTML = season.players.map((player) =>
    `<div class="player"><span class="key-swatch" style="background:${player.color}"></span>${portraitMarkup(player)}<span>${escapeHtml(player.name)}</span></div>`
  ).join('')
  playerKey.querySelectorAll('img').forEach((image) => image.addEventListener('error', () => image.classList.add('missing')))
}

function stopPlayback() {
  playing = false
  cancelAnimationFrame(animationFrame)
  playButton.textContent = '▶'
  playButton.setAttribute('aria-label', 'Play')
}

function playLoop(now: number) {
  if (!playing || !season) return
  if (!lastFrameTime) lastFrameTime = now
  const elapsed = now - lastFrameTime
  lastFrameTime = now
  const end = Date.parse(season.endTime)
  setSelectedTime(selectedTime + elapsed * speed)
  if (selectedTime >= end) stopPlayback()
  else animationFrame = requestAnimationFrame(playLoop)
}

function togglePlayback() {
  if (!season) return
  if (selectedTime >= Date.parse(season.endTime)) setSelectedTime(Date.parse(season.startTime))
  if (playing) stopPlayback()
  else {
    playing = true
    lastFrameTime = 0
    playButton.textContent = 'Ⅱ'
    playButton.setAttribute('aria-label', 'Pause')
    animationFrame = requestAnimationFrame(playLoop)
  }
}

async function loadSeason(entry: SeasonIndexEntry) {
  stopPlayback()
  setStatus('Loading season…')
  try {
    const response = await fetch(baseUrl(`data/seasons/${entry.file}`))
    if (!response.ok) throw new Error(`Could not load ${entry.file}`)
    season = await response.json() as Season
    seasonSelect.value = entry.id
    document.title = `${season.title} — Jet Lag Timeline Map`
    renderPlayerKey()
    setSelectedTime(Date.parse(season.startTime))
    setStatus('')
    if (map.loaded()) fitSeason()
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'Season failed to load', true)
  }
}

async function loadIndex() {
  setStatus('Loading seasons…')
  try {
    const response = await fetch(baseUrl('data/seasons/index.json'))
    if (!response.ok) throw new Error('Could not load the season index')
    const index = await response.json() as { seasons: SeasonIndexEntry[] }
    seasonIndex = index.seasons
    seasonSelect.innerHTML = seasonIndex.map((entry) =>
      `<option value="${escapeHtml(entry.id)}">${escapeHtml(entry.title)}</option>`
    ).join('')
    const requestedId = new URL(window.location.href).searchParams.get('season')
    const entry = seasonIndex.find((item) => item.id === requestedId) ?? seasonIndex[0]
    await loadSeason(entry)
    const requestedTime = new URL(window.location.href).searchParams.get('t')
    if (requestedTime && season) {
      const ms = Date.parse(requestedTime)
      if (!Number.isNaN(ms)) setSelectedTime(ms)
    }
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'Seasons failed to load', true)
  }
}

seasonSelect.addEventListener('change', () => {
  const entry = seasonIndex.find((item) => item.id === seasonSelect.value)
  if (entry) loadSeason(entry)
})
playButton.addEventListener('click', togglePlayback)
range.addEventListener('input', () => {
  if (!season) return
  const start = Date.parse(season.startTime)
  const end = Date.parse(season.endTime)
  setSelectedTime(start + (Number(range.value) / 1000) * (end - start))
})
speedSelect.addEventListener('change', () => { speed = Number(speedSelect.value) })
document.querySelector('#fit-season')!.addEventListener('click', fitSeason)
document.querySelector('#step-back')!.addEventListener('click', () => setSelectedTime(selectedTime - 1000))
document.querySelector('#step-forward')!.addEventListener('click', () => setSelectedTime(selectedTime + 1000))
trailsButton.addEventListener('click', () => {
  trailsEnabled = !trailsEnabled
  trailsButton.setAttribute('aria-pressed', String(trailsEnabled))
  trailsButton.classList.toggle('active', trailsEnabled)
  renderTrails()
})

document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement
  if (target.matches('input, select, textarea, [contenteditable="true"]')) return
  if (event.code === 'Space') {
    event.preventDefault()
    togglePlayback()
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    setSelectedTime(selectedTime - (event.shiftKey ? 15 * 60 * 1000 : 1000))
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    setSelectedTime(selectedTime + (event.shiftKey ? 15 * 60 * 1000 : 1000))
  } else if (event.key === 'Home' && season) {
    setSelectedTime(Date.parse(season.startTime))
  } else if (event.key === 'End' && season) {
    setSelectedTime(Date.parse(season.endTime))
  }
})

document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) stopPlayback()
})

map.on('load', () => renderPositions())
loadIndex()
