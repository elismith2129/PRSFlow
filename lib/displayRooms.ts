// Room slugs for the wall-display calendars (/display/[room]).
//
// Derived from STUDIO_LOCATIONS rather than hand-listed so a room added to the
// app cannot silently fail to have a display URL. The slug is what gets typed
// into a Sharp PN-B401 with a remote control, so it is short and lowercase:
//   Encore  · Studio B -> ers-b
//   Track   · North    -> trk-north
//   Paramount · Nadine's -> prs-nadines   (2026-12-16; the apostrophe is dropped)
import { STUDIO_LOCATIONS } from './studios'

// Matches LOCATION_CODES in the calendar page. 'trs' is accepted as an alias
// for Track because that grid uses TRS while the rest of the shop says TRK —
// a wall display should not care which one someone remembered.
const VENUE_CODES: Record<string, string> = {
  Paramount: 'prs',
  Ameraycan: 'ars',
  Encore: 'ers',
  Track: 'trk',
}
const VENUE_ALIASES: Record<string, string> = { trs: 'trk' }

export type DisplayRoom = {
  slug: string
  location: string
  studio: string
  /** Short header label, e.g. "ERS · Studio B" */
  label: string
  /** The big name at the top of the wall, e.g. "Paramount Studio B". */
  title: string
}

// Rooms that go by their own name on the wall. "PARAMOUNT NADINE'S" reads
// wrong — Nadine's is its own place — so its wall says NADINE'S. (Claude's
// call, 2026-12-16; delete the entry to get the venue name back.)
const OWN_NAME_ROOMS = ["Nadine's"]

function roomCode(room: string): string {
  const m = room.match(/^Studio\s+(\w)$/i)
  if (m) return m[1].toLowerCase()
  // Letters, digits and hyphens only: the slug is typed with a TV remote, and
  // the WordPress plugin refuses anything else (/^[a-z0-9-]{1,40}$/) — an
  // apostrophe would make a URL that can never load.
  return room.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

export const DISPLAY_ROOMS: DisplayRoom[] = STUDIO_LOCATIONS.flatMap(loc => {
  const code = VENUE_CODES[loc.name]
  if (!code) return []
  return loc.rooms.map(room => ({
    slug: `${code}-${roomCode(room)}`,
    location: loc.name,
    studio: room,
    label: `${code.toUpperCase()} · ${room}`,
    title: OWN_NAME_ROOMS.includes(room) ? room : `${loc.name} ${room}`,
  }))
})

export function findDisplayRoom(slug: string): DisplayRoom | null {
  const s = (slug || '').trim().toLowerCase()
  if (!s) return null
  const direct = DISPLAY_ROOMS.find(r => r.slug === s)
  if (direct) return direct
  const dash = s.indexOf('-')
  if (dash > 0) {
    const alias = VENUE_ALIASES[s.slice(0, dash)]
    if (alias) return DISPLAY_ROOMS.find(r => r.slug === alias + s.slice(dash)) ?? null
  }
  return null
}
