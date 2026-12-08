'use client'
// ─────────────────────────────────────────────────────────────────────────────
// Nadine's → Design — THE OFFICE SIDE of the design tracker (Eli, 2026-12-07).
//
// Loads the five design_* tables straight from Supabase (owners and managers,
// by RLS; migration 20261207120000), keeps them live on one realtime channel,
// and hands the shared screen (DesignTrackerView) the actions the office is
// allowed: approve / decline, move an item along, enter what was paid, approve
// a block of hours, and Setup (her name, the deal's numbers, her link).
//
// The designer never comes through here. Her side is app/design/[token] and
// /api/design. See the header of the migration for why she has a link and not
// a login.
//
// Every write is checked with dbResult and leaves a line in design_log, so
// "who approved that, and when" always has an answer.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { supabase } from '@/lib/supabase'
import { dbResult } from '@/lib/db'
import { useUserProfile } from '@/hooks/useUserProfile'
import { toast } from '@/components/ui/Toaster'
import { formatCurrency } from '@/lib/format'
import { DesignTrackerView, type TrackerActions } from '@/components/nadines/DesignTrackerView'
import { AgreementView, AgreementText } from '@/components/nadines/DesignAgreement'
import {
  AGREEMENT_VERSION, agreementBody, checkParty, clientSignatureBlock, signedStamp, sha256Hex,
  type AgreementRow, type AgreementState, type Party,
} from '@/lib/designAgreement'
import {
  STATUS_LABEL, normTerms, normItem, normHour, normBlock, newShareToken, num,
  type DesignData, type DesignLogLine, type DesignTerms,
} from '@/lib/designTracker'

const lbl: CSSProperties = { fontSize: 9.5, fontWeight: 800, letterSpacing: '.11em', textTransform: 'uppercase', opacity: 0.45 }

export function DesignSection() {
  const { profile } = useUserProfile()
  const me = profile?.display_name || profile?.email || 'Office'
  const [data, setData] = useState<DesignData | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [agreement, setAgreement] = useState<AgreementState>({ client: null, designer: null, body: null })
  const [clientParty, setClientParty] = useState<Party>({ legal_name: '', mailing_address: '', phone: '', email: '' })
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    const [st, i, h, b, l, ag] = await Promise.all([
      supabase.from('design_settings').select('*').eq('id', 1).limit(1),
      supabase.from('design_items').select('*').is('deleted_at', null).order('item_no'),
      supabase.from('design_hours').select('*').is('deleted_at', null).order('work_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('design_hour_blocks').select('*').order('approved_at'),
      supabase.from('design_log').select('*').order('created_at', { ascending: false }).limit(150),
      supabase.from('design_agreements').select('id, party, version, signed_name, legal_name, mailing_address, phone, email, body, body_sha256, signed_at')
        .eq('version', AGREEMENT_VERSION).order('signed_at', { ascending: false }),
    ])
    const ok = [
      dbResult('Loading the design setup', st.error),
      dbResult('Loading the item list', i.error),
      dbResult('Loading the hours', h.error),
      dbResult('Loading the approved blocks', b.error),
      dbResult('Loading the design log', l.error),
      dbResult('Loading the agreement', ag.error),
    ].every(Boolean)
    if (!ok) { setFailed(true); return }
    setFailed(false)
    setToken((st.data?.[0]?.share_token as string | null) ?? null)
    const rows = (ag.data ?? []) as AgreementRow[]
    const c = rows.find(r => r.party === 'client') ?? null
    const d = rows.find(r => r.party === 'designer') ?? null
    setAgreement({ client: c, designer: d, body: d?.body ?? c?.body ?? null })
    const row = st.data?.[0]
    setClientParty({
      legal_name: row?.client_legal_name ?? '', mailing_address: row?.client_address ?? '',
      phone: row?.client_phone ?? '', email: row?.client_email ?? '',
    })
    setData({
      terms: normTerms(st.data?.[0]),
      items: (i.data ?? []).map(normItem),
      hours: (h.data ?? []).map(normHour),
      blocks: (b.data ?? []).map(normBlock),
      log: (l.data ?? []) as DesignLogLine[],
    })
  }, [])

  // The tracker is carved (--c-*); the rest of /nadines is still on the old
  // tokens. Put the page on the carved ground while this tab is up so the
  // panels do not sit on a different background in light mode.
  useEffect(() => {
    document.documentElement.classList.add('c-page')
    return () => document.documentElement.classList.remove('c-page')
  }, [])

  useEffect(() => {
    load()
    const ch = supabase.channel('nadines-design')
    for (const table of ['design_settings', 'design_items', 'design_hours', 'design_hour_blocks', 'design_log', 'design_agreements']) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => { load() })
    }
    ch.subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  const log = async (action: string) => {
    const { error } = await supabase.from('design_log').insert({ action, by_name: me })
    dbResult('Writing the design log', error)
  }

  if (failed) return <div className="c-root" style={{ padding: 24, opacity: 0.6, minHeight: 0 }}>The design tracker could not load. If this is the first time, the migration may not have been run yet.</div>
  if (!data) return <div className="c-root" style={{ padding: 24, opacity: 0.5, minHeight: 0 }}>Loading…</div>

  const actions: TrackerActions = {
    saveItem: async (id, draft, office) => {
      const now = new Date().toISOString()
      if (!id) {
        const status = office?.status ?? 'approved'
        const { data: rows, error } = await supabase.from('design_items').insert({
          ...draft, ...office, status, created_by: me, updated_by: me, status_by: me, status_at: now,
        }).select('item_no').limit(1)
        if (!dbResult('Adding the item', error)) return false
        await log(`Added #${rows?.[0]?.item_no} ${draft.name} (${STATUS_LABEL[status]})`)
        load()
        return true
      }
      const was = data.items.find(x => x.id === id)
      const moved = !!office && !!was && office.status !== was.status
      const { error } = await supabase.from('design_items').update({
        ...draft, ...office, updated_by: me, updated_at: now,
        ...(moved ? { status_by: me, status_at: now } : {}),
      }).eq('id', id)
      if (!dbResult('Saving the item', error)) return false
      const paid = office && was && office.actual_total !== was.actual_total && office.actual_total !== null
        ? `, paid ${formatCurrency(String(office.actual_total))}` : ''
      await log(moved
        ? `#${was!.item_no} ${draft.name}: ${STATUS_LABEL[was!.status]} → ${STATUS_LABEL[office!.status]}${paid}`
        : `Edited #${was?.item_no ?? ''} ${draft.name}${paid}`)
      load()
      return true
    },
    quickStatus: async (item, status) => {
      const now = new Date().toISOString()
      const { error } = await supabase.from('design_items')
        .update({ status, status_by: me, status_at: now, updated_by: me, updated_at: now }).eq('id', item.id)
      if (!dbResult(`Marking #${item.item_no} ${STATUS_LABEL[status].toLowerCase()}`, error)) return false
      await log(`#${item.item_no} ${item.name}: ${STATUS_LABEL[item.status]} → ${STATUS_LABEL[status]}`)
      load()
      return true
    },
    removeItem: async item => {
      const { error } = await supabase.from('design_items')
        .update({ deleted_at: new Date().toISOString(), updated_by: me }).eq('id', item.id)
      if (!dbResult('Removing the item', error)) return false
      await log(`Removed #${item.item_no} ${item.name} from the list`)
      load()
      return true
    },
    addHours: async draft => {
      const { error } = await supabase.from('design_hours').insert({ ...draft, logged_by: me })
      if (!dbResult('Logging the hours', error)) return false
      await log(`Logged ${draft.hours} h on ${draft.work_date}: ${draft.description}`)
      load()
      return true
    },
    removeHours: async hour => {
      const { error } = await supabase.from('design_hours')
        .update({ deleted_at: new Date().toISOString() }).eq('id', hour.id)
      if (!dbResult('Removing the hours line', error)) return false
      await log(`Removed ${hour.hours} h logged for ${hour.work_date}`)
      load()
      return true
    },
    approveBlock: async (hours, note) => {
      const { error } = await supabase.from('design_hour_blocks').insert({ hours, note, approved_by: me })
      if (!dbResult('Approving the block of hours', error)) return false
      await log(`Approved ${hours} more hours${note ? `: ${note}` : ''}`)
      toast(`${hours} more hours approved`)
      load()
      return true
    },
  }

  return (
    <div className="c-root" style={{ minHeight: 0, background: 'transparent' }}>
      <DesignTrackerView
        mode="office"
        data={data}
        actions={actions}
        agreement={<AgreementView state={agreement} />}
        setup={<Setup terms={data.terms} token={token} me={me} account={profile?.email ?? null} onChanged={load} log={log} agreement={agreement} clientParty={clientParty} />}
      />
    </div>
  )
}

// ── Setup: her name, the deal's numbers, her link ───────────────────────────
function Setup({ terms, token, me, account, onChanged, log, agreement, clientParty }: {
  terms: DesignTerms; token: string | null; me: string; account: string | null; onChanged: () => void; log: (a: string) => Promise<void>
  agreement: AgreementState; clientParty: Party
}) {
  const [cp, setCp] = useState({ ...clientParty, signed_name: '' })
  const [preview, setPreview] = useState<string | null>(null)
  const [signing, setSigning] = useState(false)
  // She has agreed: the deal is fixed. A new signature here would not change
  // what she agreed to, so the button goes away instead of pretending it would.
  const settled = !!agreement.designer

  const readAgreement = () => {
    const c = checkParty(cp)
    if (!c.ok) { toast(c.error, 'error'); return }
    setPreview(agreementBody(terms, c.value))
  }
  const sign = async () => {
    const c = checkParty(cp)
    if (!c.ok || !preview) return
    setSigning(true)
    const now = new Date()
    const body = preview + clientSignatureBlock(c.value.signed_name, signedStamp(now))
    const { legal_name, mailing_address, phone, email, signed_name } = c.value
    const saved = await supabase.from('design_settings').update({
      client_legal_name: legal_name, client_address: mailing_address, client_phone: phone, client_email: email,
      updated_by: me, updated_at: now.toISOString(),
    }).eq('id', 1)
    if (!dbResult('Saving the client details', saved.error)) { setSigning(false); return }
    const { error } = await supabase.from('design_agreements').insert({
      party: 'client', version: AGREEMENT_VERSION, signed_name, legal_name, mailing_address, phone, email,
      body, body_sha256: await sha256Hex(body), signed_account: account, signed_at: now.toISOString(),
    })
    setSigning(false)
    if (!dbResult('Signing the agreement', error)) return
    await log(`${signed_name} signed the consulting agreement for the client (version ${AGREEMENT_VERSION})`)
    toast('Signed. She will be shown this text the next time she opens her link.')
    setPreview(null)
    onChanged()
  }

  const [f, setF] = useState({
    designer_name: terms.designer_name ?? '',
    budget_low: String(terms.budget_low), budget_high: String(terms.budget_high),
    flat_fee: String(terms.flat_fee), included_hours: String(terms.included_hours),
    hourly_rate: String(terms.hourly_rate), block_hours: String(terms.block_hours),
  })
  const url = token && typeof window !== 'undefined' ? `${window.location.origin}/design/${token}` : ''

  const write = async (label: string, patch: Record<string, unknown>) => {
    const { error } = await supabase.from('design_settings')
      .update({ ...patch, updated_by: me, updated_at: new Date().toISOString() }).eq('id', 1)
    if (!dbResult(label, error)) return false
    onChanged()
    return true
  }
  const saveTerms = async () => {
    const n = {
      budget_low: num(f.budget_low), budget_high: num(f.budget_high), flat_fee: num(f.flat_fee),
      included_hours: num(f.included_hours), hourly_rate: num(f.hourly_rate), block_hours: num(f.block_hours),
    }
    if (n.budget_high < n.budget_low) { toast('The top of the budget is below the bottom.', 'error'); return }
    if (!(n.block_hours > 0)) { toast('A block must be more than zero hours.', 'error'); return }
    if (await write('Saving the setup', { designer_name: f.designer_name.trim() || null, ...n })) {
      await log('Changed the setup (name, budget or fee numbers)')
      toast('Setup saved')
    }
  }
  const setLink = async (next: string | null, what: string) => {
    if (await write(what, { share_token: next })) {
      await log(next ? (token ? 'Replaced the designer link (the old one stopped working)' : 'Turned the designer link on') : 'Turned the designer link off')
      toast(next ? 'Link ready. Copy it and send it to her.' : 'Link turned off. It no longer opens.')
    }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('Link copied') }
    catch { toast('Could not copy. Select the link and copy it by hand.', 'error') }
  }

  const numField = (label: string, k: keyof typeof f) => (
    <label style={{ minWidth: 0 }}>
      <div style={{ ...lbl, marginBottom: 4 }}>{label}</div>
      <input className="c-input c-inset2 c-mono" inputMode="decimal" value={f[k]}
        onChange={e => setF(p => ({ ...p, [k]: e.target.value.replace(/[^0-9.]/g, '') }))} />
    </label>
  )

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
      <div className="c-panel" style={{ padding: 16, height: 330, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={lbl}>The deal (the agreement is written from these)</div>
        <label>
          <div style={{ ...lbl, marginBottom: 4 }}>Designer&apos;s name</div>
          <input className="c-input c-inset2" value={f.designer_name} maxLength={80}
            onChange={e => setF(p => ({ ...p, designer_name: e.target.value }))} />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          {numField('Budget from', 'budget_low')}
          {numField('Budget to', 'budget_high')}
          {numField('Flat fee', 'flat_fee')}
          {numField('Hours in fee', 'included_hours')}
          {numField('Rate after', 'hourly_rate')}
          {numField('Block size', 'block_hours')}
        </div>
        <div style={{ flex: 1 }} />
        <button className="c-btn c-control c-raised-primary" style={{ alignSelf: 'flex-start' }} onClick={saveTerms}>Save setup</button>
      </div>
      <div className="c-panel" style={{ padding: 16, height: 330, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={lbl}>The agreement</div>
        {settled ? (
          <div style={{ fontSize: 13, lineHeight: 1.55 }}>
            Both sides have agreed. {agreement.designer!.signed_name} agreed on {new Date(agreement.designer!.signed_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.
            The text is under <b>Agreement</b>, with a download. It cannot be changed here: to change the deal now, agree the change with her in writing (an email you both answer is enough).
          </div>
        ) : (
          <>
            <div style={{ fontSize: 12.5, lineHeight: 1.45, opacity: 0.75 }}>
              {agreement.client
                ? `You signed as ${agreement.client.signed_name}. She has not agreed yet. Signing again replaces the text she will be shown.`
                : 'Save the numbers first. Then fill this in and sign; she is shown the text you signed the first time she opens her link.'}
            </div>
            <input className="c-input c-inset2" placeholder="Client legal name (the company that is hiring her)" value={cp.legal_name} maxLength={160} onChange={e => setCp(p => ({ ...p, legal_name: e.target.value }))} />
            <input className="c-input c-inset2" placeholder="Client mailing address" value={cp.mailing_address} maxLength={300} onChange={e => setCp(p => ({ ...p, mailing_address: e.target.value }))} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <input className="c-input c-inset2" placeholder="Phone" value={cp.phone} maxLength={40} onChange={e => setCp(p => ({ ...p, phone: e.target.value }))} />
              <input className="c-input c-inset2" placeholder="Email" value={cp.email} maxLength={160} onChange={e => setCp(p => ({ ...p, email: e.target.value }))} />
            </div>
            <input className="c-input c-inset2" placeholder="Type your full name to sign" value={cp.signed_name} maxLength={160} onChange={e => setCp(p => ({ ...p, signed_name: e.target.value }))} />
            <div style={{ flex: 1 }} />
            <button className="c-btn c-control c-raised-primary" style={{ alignSelf: 'flex-start' }} onClick={readAgreement}>Read and sign</button>
          </>
        )}
      </div>
      {preview && (
        <div className="c-modal-backdrop" onClick={e => { if (e.target === e.currentTarget) setPreview(null) }}>
          <div className="c-modal" style={{ maxWidth: 760, color: 'var(--c-fg)' }}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 10 }}>Read it, then sign</div>
            <AgreementText body={preview} height="min(60dvh, 560px)" />
            <div style={{ fontSize: 12.5, opacity: 0.7, margin: '10px 0' }}>
              This exact text is saved with your name and the time, and it is what she will be asked to agree to. The numbers come from The deal; if one is wrong, cancel, fix it, Save setup, and come back.
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="c-soft c-control c-raised" onClick={() => setPreview(null)}>Cancel</button>
              <button className="c-btn c-control c-raised-primary" disabled={signing} onClick={sign}>{signing ? 'Signing…' : `Sign as ${cp.signed_name.trim()}`}</button>
            </div>
          </div>
        </div>
      )}
      <div className="c-panel" style={{ padding: 16, height: 330, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={lbl}>Her link</div>
        <div style={{ fontSize: 13, lineHeight: 1.5 }}>
          She has no PRSFlo login. This link opens the design tracker and nothing else in the app.
          Anyone who has the link can open it, so send it to her directly. The first time she opens it she is
          shown the agreement and must agree before anything else opens.
        </div>
        {token ? (
          <>
            <input className="c-input c-inset2 c-mono" readOnly value={url} onFocus={e => e.currentTarget.select()} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="c-btn c-control c-raised-primary" onClick={copy}>Copy link</button>
              <button className="c-soft c-control c-raised" onClick={() => setLink(newShareToken(), 'Making a new link')}>New link</button>
              <button className="c-soft c-control c-raised" onClick={() => setLink(null, 'Turning the link off')}>Turn off</button>
            </div>
            <div style={{ fontSize: 12, opacity: 0.6 }}>New link: the old one stops working at once. Turn off: nobody can open it until you make a new one.</div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 13, opacity: 0.6 }}>The link is off.</div>
            <button className="c-btn c-control c-raised-primary" style={{ alignSelf: 'flex-start' }} onClick={() => setLink(newShareToken(), 'Turning the link on')}>Turn on her link</button>
          </>
        )}
      </div>
    </div>
  )
}

export default DesignSection
