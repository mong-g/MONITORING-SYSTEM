'use client';

import Link from 'next/link';
import Brand from '@/components/Brand';

export default function WorkspaceError({ retry }: { retry: () => void }) {
  return (
    <main className="recovery-page">
      <section className="panel recovery-card" role="alert">
        <div className="brand">
          <Brand />
        </div>
        <h1>We couldn’t load StaffConnect.</h1>
        <p>The connection may be temporarily unavailable. Try again to reload this page.</p>
        <div className="button-row">
          <button className="primary" onClick={() => retry()}>
            Try again
          </button>
          <Link className="secondary" href="/login">
            Return to sign in
          </Link>
        </div>
      </section>
    </main>
  );
}
