import { NextResponse } from 'next/server'

// RETIRED in v1.65.0 (2026-12-28). This route mailed plain text to whatever
// recipient list the browser posted, with no unsubscribe link, no test and no
// record per person. Campaigns now go through /api/campaigns/draft, /test and
// /send, which build the list on the server and add the footer. The file is
// kept as a stub (the device shell cannot delete files without a prompt) and
// answers 410 so an old open tab gets a clear message instead of a send.
// Delete this file and components/crm/CampaignsPanel.tsx at the next cleanup.
export async function POST() {
  return NextResponse.json({ error: 'This way of sending was retired. Reload the page and use New campaign.' }, { status: 410 })
}
