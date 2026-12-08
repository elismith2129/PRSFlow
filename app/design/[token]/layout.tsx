import type { Metadata } from 'next'

// SERVER-COMPONENT PASSTHROUGH, like app/register/layout.tsx: it only carries
// metadata for /design/*. The link is sent to an outside design consultant, so
// the preview should name the venue, not the internal product, and the page
// must never be indexed (the link is the only gate).
export const metadata: Metadata = {
  title: "Nadine's · Design tracker",
  description: "Design tracker for Nadine's.",
  robots: { index: false, follow: false },
  openGraph: { title: "Nadine's · Design tracker", description: "Design tracker for Nadine's.", siteName: "Nadine's" },
}

export default function DesignLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
