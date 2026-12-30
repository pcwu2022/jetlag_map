import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const indexPath = path.join(root, 'public', 'data', 'seasons', 'index.json')
const errors = []
const fail = (message) => errors.push(message)
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

if (!fs.existsSync(indexPath)) fail('Index: missing public/data/seasons/index.json')
else {
  let index
  try { index = readJson(indexPath) } catch (error) { fail(`Index: invalid JSON: ${error.message}`) }
  if (index) {
    if (index.schemaVersion !== 1) fail(`Index: schemaVersion must be 1, found ${index.schemaVersion}`)
    if (!Array.isArray(index.seasons)) fail('Index: seasons must be an array')
    const ids = new Set()
    for (const entry of index.seasons ?? []) {
      if (ids.has(entry.id)) fail(`Index: duplicate season id "${entry.id}"`)
      ids.add(entry.id)
      const seasonPath = path.join(root, 'public', 'data', 'seasons', entry.file)
      if (!fs.existsSync(seasonPath)) { fail(`Season ${entry.id}: missing file ${entry.file}`); continue }
      let season
      try { season = readJson(seasonPath) } catch (error) { fail(`Season ${entry.id}: invalid JSON: ${error.message}`); continue }
      if (season.id !== entry.id) fail(`Season ${entry.id}: id "${season.id}" does not match index`)
      if (season.number !== entry.number) fail(`Season ${entry.id}: number does not match index`)
      if (season.title !== entry.title) fail(`Season ${entry.id}: title does not match index`)
      if (season.schemaVersion !== 1) fail(`Season ${entry.id}: schemaVersion must be 1`)

      for (const [field, value] of [['startTime', season.startTime], ['endTime', season.endTime]]) {
        if (typeof value !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(value) || Number.isNaN(Date.parse(value))) {
          fail(`Season ${entry.id}: ${field} must be an ISO timestamp with timezone`)
        }
      }
      if (typeof season.startTime === 'string' && typeof season.endTime === 'string' && Date.parse(season.startTime) > Date.parse(season.endTime)) {
        fail(`Season ${entry.id}: startTime is after endTime`)
      }

      const playerIds = new Set()
      for (const player of season.players ?? []) {
        if (playerIds.has(player.id)) fail(`Season ${entry.id}: duplicate player id "${player.id}"`)
        playerIds.add(player.id)
        if (!/^#[0-9a-f]{6}$/i.test(player.color ?? '')) fail(`Season ${entry.id}: player ${player.id}: invalid hex color`)
        if (!player.portrait) fail(`Season ${entry.id}: player ${player.id}: portrait is empty`)
      }

      const placeIds = new Set()
      for (const place of season.places ?? []) {
        if (placeIds.has(place.id)) fail(`Season ${entry.id}: duplicate place id "${place.id}"`)
        placeIds.add(place.id)
        if (!Array.isArray(place.coordinates) || place.coordinates.length !== 2 ||
            place.coordinates.some((value) => typeof value !== 'number') ||
            place.coordinates[0] < -180 || place.coordinates[0] > 180 ||
            place.coordinates[1] < -90 || place.coordinates[1] > 90) {
          fail(`Season ${entry.id}: place ${place.id}: invalid [longitude, latitude] coordinates`)
        }
      }

      const eventIds = new Set()
      const sameTimeAssignments = new Map()
      const orderedEvents = [...(season.events ?? [])].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
      const sourceTimes = (season.events ?? []).map((event) => Date.parse(event.time))
      if (sourceTimes.some((value, index) => index > 0 && value < sourceTimes[index - 1])) {
        fail(`Season ${entry.id}: events are not in chronological order`)
      }
      for (const event of season.events ?? []) {
        if (eventIds.has(event.id)) fail(`Season ${entry.id}: duplicate event id "${event.id}"`)
        eventIds.add(event.id)
        if (!/(Z|[+-]\d\d:\d\d)$/.test(event.time ?? '') || Number.isNaN(Date.parse(event.time))) {
          fail(`Season ${entry.id}: event ${event.id}: time must include timezone`)
        }
        if (Date.parse(event.time) < Date.parse(season.startTime) || Date.parse(event.time) > Date.parse(season.endTime)) {
          fail(`Season ${entry.id}: event ${event.id}: time is outside season bounds`)
        }
        if (!placeIds.has(event.placeId)) fail(`Season ${entry.id}: event ${event.id}: unknown placeId "${event.placeId}"`)
        if (!Array.isArray(event.players) || event.players.length === 0) fail(`Season ${entry.id}: event ${event.id}: players must be non-empty`)
        if (new Set(event.players).size !== event.players.length) fail(`Season ${entry.id}: event ${event.id}: duplicate player ids`)
        for (const playerId of event.players ?? []) {
          if (!playerIds.has(playerId)) fail(`Season ${entry.id}: event ${event.id}: unknown playerId "${playerId}"`)
          const key = `${event.time}|${playerId}`
          const previousPlace = sameTimeAssignments.get(key)
          if (previousPlace && previousPlace !== event.placeId) {
            fail(`Season ${entry.id}: event ${event.id}: player ${playerId} is assigned to conflicting places at the same timestamp`)
          }
          sameTimeAssignments.set(key, event.placeId)
        }
      }
      void orderedEvents
    }
  }
}

if (errors.length) {
  console.error(`Data validation failed with ${errors.length} error(s):`)
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}
console.log('Data validation passed.')
