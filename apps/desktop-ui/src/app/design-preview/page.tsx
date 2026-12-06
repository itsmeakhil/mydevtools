import { notFound } from 'next/navigation'

export default async function DesignPreviewPage() {
  if (process.env.NODE_ENV === 'development') {
    const { FoundationShowcase } = await import('./showcase')
    return <FoundationShowcase />
  }

  notFound()
}
