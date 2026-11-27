'use client';
import { useState } from 'react';
import ValidatedForm from './ValidatedForm';
import type { Row } from '@/lib/domain';

export default function AccountPasswordManager({
  accounts,
  currentId,
  busy,
  onSave,
  onOwnPassword,
}: {
  accounts: Row[];
  currentId: string;
  busy: boolean;
  onSave: (values: Row) => Promise<boolean | undefined>;
  onOwnPassword: () => void;
}) {
  const [target, setTarget] = useState<Row | null>(null);
  const [password, setPassword] = useState('');
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <h2>Account passwords</h2>
          <p>
            Only IT can change passwords. Updating a password signs that account out on every
            device.
          </p>
        </div>
      </div>
      {target && (
        <ValidatedForm
          className="form-body"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await onSave({ id: target.id, password })) {
              setPassword('');
              setTarget(null);
            }
          }}
        >
          <h3>Set password for {target.name}</h3>
          <p>{target.email}</p>
          <label>
            New password
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              maxLength={256}
            />
          </label>
          <div className="button-row">
            <button className="primary" disabled={busy}>
              Save password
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
        <table className="employee-table">
          <thead>
            <tr>
              <th>ACCOUNT</th>
              <th>LOGIN</th>
              <th>ACCESS</th>
              <th>STATUS</th>
              <th>PASSWORD</th>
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
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      if (account.id === currentId) onOwnPassword();
                      else {
                        setTarget(account);
                        setPassword('');
                      }
                    }}
                  >
                    {account.id === currentId ? 'Change my password' : 'Set password'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
