import Link from 'next/link'
import { SOURCE_URL } from '@/components/footer'

const linkClass = 'text-primary underline-offset-4 hover:underline'

export default function HelpPage() {
  return (
    <div className="container mx-auto max-w-3xl space-y-10 px-4 py-20 md:px-6 md:py-28">
      <div className="space-y-3">
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Help</h1>
        <p className="text-muted-foreground md:text-lg">
          What MyDevTools is, how to get it running, and where to go with questions.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">What is MyDevTools?</h2>
        <p className="text-muted-foreground">
          A local-first developer workstation: an API client, database clients for SQL, MongoDB
          and Redis, an S3 drive, an encrypted vault and everyday dev tools in one desktop app.
          Everything runs on your device — no account, no sign-in, no server.{' '}
          <Link href="/tools" className={linkClass}>
            See every tool
          </Link>
          .
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Getting started</h2>
        <p className="text-muted-foreground">
          <Link href="/download" className={linkClass}>
            Download the app
          </Link>{' '}
          for macOS or Linux, install it and open it — it goes straight to the dashboard. There is
          no Windows build for now.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Your data</h2>
        <p className="text-muted-foreground">
          App data is stored in an encrypted local database on your machine. Passwords, environment
          variables and saved connection strings are additionally encrypted with your master
          password. If you forget the master password, that data cannot be recovered — store it
          safely.{' '}
          <Link href="/security" className={linkClass}>
            Read more about security
          </Link>
          .
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Questions and bugs</h2>
        <p className="text-muted-foreground">
          Ask in{' '}
          <Link href={`${SOURCE_URL}/discussions`} className={linkClass} target="_blank" rel="noreferrer">
            GitHub Discussions
          </Link>{' '}
          or open an{' '}
          <Link href={`${SOURCE_URL}/issues`} className={linkClass} target="_blank" rel="noreferrer">
            issue
          </Link>
          .
        </p>
      </section>
    </div>
  )
}
