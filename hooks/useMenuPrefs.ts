'use client'
// A person's own menu: which pages they moved into the rail and which they
// moved out to More (v1.64.0, Eli 2026-12-28). One row in menu_prefs, own row
// only (RLS). It stores the CHANGES from the app's default, not a full list,
// so a page added to the default later reaches everyone.
//
// The read is quiet on failure: the rail is on every page, and a toast on
// every page load would be noise. It is not silent, though. `failed` is
// returned and the Edit menu panel says so, and the error still lands in
// Admin → Errors. A failed SAVE is loud (the normal red "NOT saved").
//
// The Rail is the only caller. If a second surface ever needs this, lift it to
// a shared module-level channel like hooks/useClientsVersion.ts instead of
// opening another channel on the table.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { dbResult } from '@/lib/db'

export type MenuPrefs = { pinned: string[]; unpinned: string[] }
const EMPTY: MenuPrefs = { pinned: [], unpinned: [] }

export function useMenuPrefs(profileId: string | null | undefined): {
  prefs: MenuPrefs
  /** False = the saved menu could not be read; the default is showing. */
  failed: boolean
  save: (next: MenuPrefs) => Promise<boolean>
} {
  const [prefs, setPrefs] = useState<MenuPrefs>(EMPTY)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    if (!profileId) return
    const { data, error } = await supabase
      .from('menu_prefs').select('pinned, unpinned').eq('profile_id', profileId).limit(1)
    if (!dbResult('Loading your menu', error, { silent: true })) { setFailed(true); return }
    setFailed(false)
    const row = (data?.[0] ?? null) as { pinned: string[] | null; unpinned: string[] | null } | null
    setPrefs(row ? { pinned: row.pinned ?? [], unpinned: row.unpinned ?? [] } : EMPTY)
  }, [profileId])

  useEffect(() => {
    if (!profileId) return
    load()
    const channel = supabase
      .channel(`menu-prefs-${profileId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_prefs', filter: `profile_id=eq.${profileId}` }, () => { load() })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [profileId, load])

  const save = useCallback(async (next: MenuPrefs) => {
    if (!profileId) return false
    const before = prefs
    setPrefs(next) // the menu moves at once; it is put back if the write fails
    const { error } = await supabase.from('menu_prefs').upsert(
      { profile_id: profileId, pinned: next.pinned, unpinned: next.unpinned, updated_at: new Date().toISOString() },
      { onConflict: 'profile_id' },
    )
    if (!dbResult('Saving your menu', error)) { setPrefs(before); return false }
    return true
  }, [profileId, prefs])

  return { prefs, failed, save }
}
