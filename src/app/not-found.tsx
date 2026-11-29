import Link from 'next/link';
import Brand from '@/components/Brand';

export default function NotFound() {
  return (
    <main className="recovery-page">
      <section className="panel recovery-card">
        <div className="brand">
          <Brand />
        </div>
        <h1>Page not found.</h1>
        <p>Use your workspace navigation to find the page you need.</p>
        <Link className="primary" href="/">
          Open my workspace
        </Link>
      </section>
    </main>
  );
}
