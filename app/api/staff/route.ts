// POST /api/staff — the Staff tab's one door (v1.68.0, 2026-12-30). Owner only.
//
// Body: { action, ... }
//   list                         → { people }
//   add      name, email, role, initials?   → { pin, name }
//   new_pin  id                  → { pin, name }
//   freeze   id · unfreeze id
//   remove   id · restore id     → restore also returns { pin, name }
//   set_role id, role
//
// Every act is checked here, not only in the page: you cannot remove, freeze
// or change the role of yourself, and the last owner cannot be removed,
// frozen or made something else, so the app can never be left with nobody
// who can open this page.
//
// A PIN leaves the server exactly once, in the answer to the act that made
// it. It is not stored readable anywhere.
import { NextRequest, NextResponse } from 'next/server'
import { adminClient, requireOwner } from '@/lib/server/campaigns'
import {
  PROFILE_COLS, STAFF_ROLES, dealPin, getProfile, initialsOf, loadStaff, setBan,
  type StaffProfileRow, type StaffRole,
} from '@/lib/server/staffAccess'

export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(req: NextRequest) {
  const db = adminClient()
  const gate = await requireOwner(req, db)
  if ('res' in gate) return gate.res
  const myEmail = gate.owner.email.trim().toLowerCase()

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return bad('Could not read the request.') }
  const action = String(body.action ?? '')

  try {
    if (action === 'list') {
      return NextResponse.json({ people: await loadStaff(db, myEmail) })
    }

    if (action === 'add') {
      const name = String(body.name ?? '').trim().replace(/\s+/g, ' ')
      const email = String(body.email ?? '').trim().toLowerCase()
      const role = String(body.role ?? '') as StaffRole
      const initials = (String(body.initials ?? '').trim() || initialsOf(name)).toUpperCase().slice(0, 3)
      if (name.length < 2) return bad('Type the person\'s name.')
      if (!EMAIL_RE.test(email)) return bad('Type a real email address. It is only the key for the login; runners are never emailed.')
      if (!STAFF_ROLES.includes(role)) return bad('Pick a role.')

      const { data: dupe, error: dupeErr } = await db.from('user_profiles').select('id, display_name, deleted_at').eq('email', email).limit(1)
      if (dupeErr) return bad(`Checking the email: ${dupeErr.message}`, 500)
      if (dupe?.[0]) {
        return bad(dupe[0].deleted_at
          ? `${dupe[0].display_name || email} is in Former staff with that email. Open them there and press Restore access.`
          : `${dupe[0].display_name || email} already has a login with that email.`, 409)
      }

      const { data: made, error: mkErr } = await db.from('user_profiles')
        .insert({ email, display_name: name, initials, role })
        .select(PROFILE_COLS).limit(1)
      if (mkErr || !made?.[0]) return bad(`Adding the person: ${mkErr?.message ?? 'nothing came back'}`, 500)
      const p = made[0] as StaffProfileRow
      try {
        const pin = await dealPin(db, p)
        return NextResponse.json({ pin, name })
      } catch (e) {
        // The person exists but has no PIN. Say so; never leave it silent.
        return bad(`${name} was added, but the PIN was not set (${(e as Error).message}). Open them and press New PIN.`, 500)
      }
    }

    // Everything below acts on one person.
    const id = String(body.id ?? '')
    if (!id) return bad('No person was picked.')
    const p = await getProfile(db, id)
    if (!p) return bad('That person was not found.', 404)
    const name = (p.display_name ?? '').trim() || p.email || 'This person'
    const isMe = (p.email ?? '').trim().toLowerCase() === myEmail

    /** True when this person is the only owner who can still sign in. */
    async function isLastOwner(): Promise<boolean> {
      if (p!.role !== 'owner') return false
      const { data, error } = await db.from('user_profiles').select('id').eq('role', 'owner').is('deleted_at', null).is('frozen_at', null)
      if (error) throw new Error(`Counting the owners: ${error.message}`)
      return (data ?? []).filter(o => o.id !== p!.id).length === 0
    }

    if (action === 'new_pin') {
      if (p.deleted_at) return bad(`${name} has been removed. Restore access first.`)
      if (p.frozen_at) return bad(`${name} is frozen. Unfreeze first.`)
      const pin = await dealPin(db, p)
      return NextResponse.json({ pin, name })
    }

    if (action === 'freeze') {
      if (isMe) return bad('You cannot freeze yourself.')
      if (p.deleted_at) return bad(`${name} has already been removed.`)
      if (await isLastOwner()) return bad('This is the only owner login. It cannot be frozen.')
      const { error } = await db.from('user_profiles').update({ frozen_at: new Date().toISOString() }).eq('id', p.id)
      if (error) return bad(`Freezing: ${error.message}`, 500)
      await setBan(db, p.auth_user_id, true)
      return NextResponse.json({ ok: true })
    }

    if (action === 'unfreeze') {
      if (p.deleted_at) return bad(`${name} has been removed. Restore access instead.`)
      await setBan(db, p.auth_user_id, false)
      const { error } = await db.from('user_profiles').update({ frozen_at: null }).eq('id', p.id)
      if (error) return bad(`Unfreezing: ${error.message}`, 500)
      return NextResponse.json({ ok: true })
    }

    if (action === 'remove') {
      if (isMe) return bad('You cannot remove yourself.')
      if (await isLastOwner()) return bad('This is the only owner login. It cannot be removed.')
      // PIN first: the moment this row is gone the PIN pad says no.
      const { error: pinErr } = await db.from('staff_pins').delete().eq('user_profile_id', p.id)
      if (pinErr) return bad(`Deleting the PIN: ${pinErr.message}`, 500)
      const { error } = await db.from('user_profiles')
        .update({ deleted_at: p.deleted_at ?? new Date().toISOString(), frozen_at: null }).eq('id', p.id)
      if (error) return bad(`The PIN is deleted, but marking ${name} removed failed: ${error.message}. Press Remove again.`, 500)
      await setBan(db, p.auth_user_id, true, true)
      return NextResponse.json({ ok: true })
    }

    if (action === 'restore') {
      if (!p.deleted_at) return bad(`${name} is not removed.`)
      const { data: back, error } = await db.from('user_profiles')
        .update({ deleted_at: null, frozen_at: null }).eq('id', p.id).select(PROFILE_COLS).limit(1)
      if (error || !back?.[0]) return bad(`Restoring: ${error?.message ?? 'nothing came back'}`, 500)
      try {
        const pin = await dealPin(db, back[0] as StaffProfileRow)
        return NextResponse.json({ pin, name })
      } catch (e) {
        return bad(`${name} is restored, but the PIN was not set (${(e as Error).message}). Open them and press New PIN.`, 500)
      }
    }

    if (action === 'set_role') {
      const role = String(body.role ?? '') as StaffRole
      if (!STAFF_ROLES.includes(role)) return bad('Pick a role.')
      if (isMe) return bad('You cannot change your own role.')
      if (p.deleted_at) return bad(`${name} has been removed.`)
      if (role !== 'owner' && await isLastOwner()) return bad('This is the only owner login. Its role cannot change.')
      const { error } = await db.from('user_profiles').update({ role }).eq('id', p.id)
      if (error) return bad(`Changing the role: ${error.message}`, 500)
      return NextResponse.json({ ok: true })
    }

    return bad('Unknown action.')
  } catch (e) {
    console.error('[staff]', action, (e as Error).message)
    return bad((e as Error).message || 'Something went wrong.', 500)
  }
}
