'use client'
// ─────────────────────────────────────────────────────────────────────────────
// /design/<token> — THE DESIGNER'S SIDE of the Nadine's design tracker
// (Eli, 2026-12-07).
//
// Public route, outside (main): no AuthGuard, no nav, no Supabase session. The
// 48-hex token in the address is the whole gate, like a registration link. It
// draws the same screen the office sees (DesignTrackerView, mode "designer")
// and does everything through /api/design, which decides what the link may do.
//
// WHY IT POLLS. The house rule is that every Supabase fetch is paired with a
// realtime subscription. This page has no Supabase client to subscribe with
// (that is the point: she can reach nothing but the route), so it asks the
// route again every 10 seconds, when the tab comes back into view, and right
// after each of her own changes. Do not "fix" this by giving the page the anon
// client: without a login RLS would return nothing, and with one she could
// read the rest of the app.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from '@/components/ui/Toaster'
import { DesignTrackerView, type TrackerActions } from '@/components/nadines/DesignTrackerView'
import type { DesignData } from '@/lib/designTracker'
import { AgreementFirstVisit, AgreementView } from '@/components/nadines/DesignAgreement'
import { sha256Hex, type AgreementState } from '@/lib/designAgreement'

const POLL_MS = 10_000

export default function DesignerPage() {
  // useParams, like /register/[token]: the installed React is 18, which has no use().
  const token = String(useParams<{ token: string }>()?.token ?? '')
  const [data, setData] = useState<DesignData | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'invalid' | 'offline' | 'not_ready' | 'agreement'>('loading')
  const [agreement, setAgreement] = useState<AgreementState | null>(null)

  const stateRef = useRef(state)
  stateRef.current = state

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/design?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      if (res.status === 404) { setState('invalid'); return }
      const body = await res.json()
      if (body.state === 'not_ready') { setState('not_ready'); return }
      if (body.state === 'agreement') { setAgreement(body.agreement as AgreementState); setState('agreement'); return }
      if (body.state !== 'ok') { setState(s => (s === 'ok' ? 'ok' : 'offline')); return }
      setData(body.data as DesignData)
      setAgreement(body.agreement as AgreementState)
      setState('ok')
    } catch {
      // Keep showing what we have; a dropped connection on site is normal.
      setState(s => (s === 'ok' ? 'ok' : 'offline'))
    }
  }, [token])

  useEffect(() => {
    document.documentElement.classList.add('c-page')
    return () => document.documentElement.classList.remove('c-page')
  }, [])

  useEffect(() => {
    load()
    // While she is reading the agreement the page does not re-fetch it: the
    // text must not change under her. (The route checks, when she agrees, that
    // what she read is still the text in force.)
    const due = () => document.visibilityState === 'visible' && stateRef.current !== 'agreement'
    const t = setInterval(() => { if (due()) load() }, POLL_MS)
    const onShow = () => { if (due()) load() }
    document.addEventListener('visibilitychange', onShow)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onShow) }
  }, [load])

  const post = async (action: string, extra: Record<string, unknown>): Promise<boolean> => {
    try {
      const res = await fetch('/api/design', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action, ...extra }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.ok) {
        toast(body.error || 'That was NOT saved. Check your connection and try again.', 'error')
        if (res.status === 409) load()
        return false
      }
      await load()
      return true
    } catch {
      toast('That was NOT saved. Check your connection and try again.', 'error')
      return false
    }
  }

  const actions: TrackerActions = {
    saveItem: (id, draft) => (id ? post('item_edit', { id, item: draft }) : post('item_add', { item: draft })),
    removeItem: item => post('item_withdraw', { id: item.id }),
    addHours: draft => post('hours_add', { entry: draft }),
    removeHours: hour => post('hours_remove', { id: hour.id }),
  }

  const shell = (inner: React.ReactNode) => (
    <div className="c-root" style={{ minHeight: '100dvh', padding: '18px 16px 40px', boxSizing: 'border-box' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <div style={{ marginBottom: 16 }}>
          <div className="c-label">Design tracker</div>
          <div className="c-arch" style={{ fontSize: 26, lineHeight: 1.15 }}>Nadine&rsquo;s</div>
        </div>
        {inner}
      </div>
    </div>
  )

  if (state === 'not_ready') return shell(<div style={{ opacity: 0.7 }}>The agreement is not ready yet. Eli is finishing the setup; this page will open when he has.</div>)
  if (state === 'agreement' && agreement?.body) return shell(
    <AgreementFirstVisit
      body={agreement.body}
      clientName={agreement.client?.legal_name || 'the client'}
      onAgree={async v => post('agree', { ...v, agree: true, body_sha256: await sha256Hex(agreement.body!) })}
    />,
  )
  if (state === 'invalid') return shell(<div style={{ opacity: 0.7 }}>This link is not active. Ask Eli for a new one.</div>)
  if (state === 'offline') return shell(<div style={{ opacity: 0.7 }}>Could not reach the tracker. Check your connection; this page will keep trying.</div>)
  if (!data) return shell(<div style={{ opacity: 0.5 }}>Loading…</div>)
  return shell(<DesignTrackerView mode="designer" data={data} actions={actions} agreement={agreement ? <AgreementView state={agreement} /> : undefined} />)
}
