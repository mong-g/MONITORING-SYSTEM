'use client';
import ValidatedForm from './ValidatedForm';
import { useState, useRef } from 'react';
import { fetchWithTimeout, readApiResponse } from '@/lib/client-api';
import { ShieldCheck, Clock3, Users, Eye } from 'lucide-react';
import Brand from './Brand';
import Watermark from './Watermark';
export default function Login() {
  const pending = useRef(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <main className="login-page">
      <section className="login-story">
        <div className="brand">
          <Brand />
        </div>
        <div>
          <div className="eyebrow">BUILT FOR AROUND-THE-CLOCK OPERATIONS</div>
          <h1>
            Connected teams. <br />
            Seamless shifts. <br />
            <em>24/7 operations.</em>
          </h1>
          <p>One place to connect schedules, attendance, and real-time employee availability.</p>
          <div className="login-benefits">
            <span>
              <Clock3 /> 24-hour shift visibility
            </span>
            <span>
              <Users /> Connected departments
            </span>
            <span>
              <ShieldCheck /> Access built around your role
            </span>
          </div>
        </div>
        <small>ONYX CASINO · STAFF OPERATIONS</small>
      </section>
      <section className="login-form-wrap">
        <ValidatedForm
          className="login-form"
          autoComplete="off"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pending.current) return;
            pending.current = true;
            setBusy(true);
            setError('');
            const data = Object.fromEntries(new FormData(e.currentTarget));
            try {
              const r = await fetchWithTimeout('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: data.login_name, password: data.password }),
              });
              const result = await readApiResponse(r);
              window.location.href = result.redirect;
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
              pending.current = false;
            }
          }}
        >
          <div className="secure-icon">
            <ShieldCheck size={26} />
          </div>
          <div className="eyebrow">WELCOME TO STAFFCONNECT</div>
          <h2>Your workday starts here.</h2>
          <p>Sign in with your authorized department account.</p>
          <label>
            Login name
            <input
              name="login_name"
              type="text"
              autoComplete="off"
              placeholder="Enter your login name"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={200}
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              required
              maxLength={256}
            />
          </label>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <button className="primary wide" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in securely'}
          </button>
          <p className="login-help">
            Need an account or a password reset? Contact your system administrator.
          </p>
          <div className="privacy">
            <Eye size={16} /> Your access is limited to your assigned role.
          </div>
          <Watermark />
        </ValidatedForm>
      </section>
    </main>
  );
}
