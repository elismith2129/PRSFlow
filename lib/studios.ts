// Nadine's (Eli, 2026-12-16: "need it on the cal (we have it on the dashboard)")
// is the venue next door, carried as Paramount's sixth room — the same place the
// dashboard has had it since the §14 ruling. Being in this list is what makes it
// a calendar row, a room in every picker, and a wall display (prs-nadines).
export const STUDIO_LOCATIONS = [
  { name: 'Paramount', rooms: ['Studio A', 'Studio B', 'Studio C', 'Studio E', 'Studio X', "Nadine's"] },
  { name: 'Ameraycan', rooms: ['Studio A', 'Studio B'] },
  { name: 'Encore', rooms: ['Studio A', 'Studio B'] },
  { name: 'Track', rooms: ['North', 'South'] },
]

/**
 * Venue short codes. THE single source — WorkOrderPopup kept a private copy and
 * lib/woPdf needed the same map (2026-08-13), which is two copies too many for
 * something that prints on client paperwork.
 */
export const STUDIO_SHORT: Record<string, string> = {
  // Track is TRS, not TRK (Eli, 2026-08-13). Older code used TRK in three
  // separate private copies of this map; they now all import this one.
  Paramount: 'PRS', Ameraycan: 'ARS', Encore: 'ERS', Track: 'TRS',
}

/**
 * "A" + "Paramount" → "PRS A" (RULING 2026-08-13). A bare room letter is
 * ambiguous on paper — every venue has a Studio A — so the printed work order
 * always names the venue with it. Track's rooms are North/South, not letters,
 * so this yields "TRS North".
 *
 * Falls back to the bare room when the venue is unknown, never to a wrong code.
 */
export function roomCode(room: string | null | undefined, venue: string | null | undefined): string {
  const r = String(room ?? '').trim()
  if (!r) return ''
  const short = STUDIO_SHORT[String(venue ?? '').trim()]
  return short ? `${short} ${r}` : r
}

export function parseLocation(combined: string): { venue: string; studio: string } {
  const idx = combined.indexOf(' · ')
  if (idx === -1) return { venue: combined, studio: '' }
  return { venue: combined.slice(0, idx), studio: combined.slice(idx + 3) }
}

export function combineLocation(venue: string, studio: string): string {
  if (!venue) return ''
  if (!studio) return venue
  return `${venue} · ${studio}`
}

/**
 * Does this (venue, room) pair land in a calendar column? The grid matches
 * `bookings.location === venue && bookings.studio === room` EXACTLY (CLAUDE.md
 * → "Studio names: ONE vocabulary"). A booking that fails this test saves fine,
 * gets a work order, and renders NOWHERE — four Concord sessions sat like that
 * until a billing query tripped over them (2026-09-10). The roomless alarm in
 * lib/myday.ts keys on this predicate (scripts/diagnose-wo.mjs, plain Node,
 * carries its own copy of the room list — keep them in step).
 */
export function isCalendarRoom(venue: string | null | undefined, room: string | null | undefined): boolean {
  const v = String(venue ?? '').trim()
  const r = String(room ?? '').trim()
  if (!v || !r) return false
  const loc = STUDIO_LOCATIONS.find(l => l.name === v)
  return !!loc && loc.rooms.includes(r)
}
