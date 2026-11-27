'use client';
import { useState } from 'react';
import ValidatedForm from './ValidatedForm';
import PasswordInput from './PasswordInput';
import type { Row } from '@/lib/domain';

export default function AccountPasswordManager({
  accounts,
  currentId,
  busy,
  onSave,
  onSaveLogin,
  onOwnPassword,
}: {
  accounts: Row[];
  currentId: string;
  busy: boolean;
  onSave: (values: Row) => Promise<boolean | undefined>;
  onSaveLogin: (values: Row) => Promise<boolean | undefined>;
  onOwnPassword: () => void;
}) {
  const [target, setTarget] = useState<Row | null>(null);
  const [password, setPassword] = useState('');
  const [loginName, setLoginName] = useState('');
  const [mode, setMode] = useState<'password' | 'login'>('password');
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <h2>Account management</h2>
          <p>
            Only IT can change login names and passwords. Updating either signs that account out on
            every device.
          </p>
        </div>
      </div>
      {target && (
        <ValidatedForm
          className="form-body"
          onSubmit={async (event) => {
            event.preventDefault();
            const saved =
              mode === 'login'
                ? await onSaveLogin({ id: target.id, login_name: loginName })
                : await onSave({ id: target.id, password });
            if (saved) {
              setPassword('');
              setTarget(null);
            }
          }}
        >
          <h3>
            {mode === 'login' ? 'Change login name for' : 'Set password for'} {target.name}
          </h3>
          <p>{target.email}</p>
          {mode === 'login' ? (
            <label>
              Login name
              <input
                name="login_name"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={loginName}
                onChange={(event) => setLoginName(event.target.value)}
                required
                maxLength={200}
              />
            </label>
          ) : (
            <label>
              New password
              <PasswordInput
                key={target.id}
                visibilityLabel="New password"
                name="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                maxLength={256}
              />
            </label>
          )}
          {mode === 'login' && (
            <p>The password stays the same. Use the new login name the next time you sign in.</p>
          )}
          <div className="button-row">
            <button className="primary" disabled={busy}>
              {mode === 'login' ? 'Save login name' : 'Save password'}
            </button>
            <button
              className="secondary"
              type="button"
              onClick={() => {
                setTarget(null);
                setPassword('');
              }}
            >
              Cancel
            </button>
          </div>
        </ValidatedForm>
      )}
      <div className="table-wrap">
        <table className="employee-table account-table">
          <thead>
            <tr>
              <th>ACCOUNT</th>
              <th>LOGIN</th>
              <th>ACCESS</th>
              <th>STATUS</th>
              <th>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id}>
                <td>{account.name}</td>
                <td>{account.email}</td>
                <td>{account.role === 'it' ? 'IT security' : account.role}</td>
                <td>{account.active ? 'Active' : 'Deactivated'}</td>
                <td>
                  <div className="button-row">
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        setTarget(account);
                        setMode('login');
                        setLoginName(account.email);
                        setPassword('');
                      }}
                    >
                      Change login name
                    </button>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        if (account.id === currentId) {
                          setTarget(null);
                          setPassword('');
                          onOwnPassword();
                        } else {
                          setMode('password');
                          setTarget(account);
                          setPassword('');
                        }
                      }}
                    >
                      {account.id === currentId ? 'Change my password' : 'Set password'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
