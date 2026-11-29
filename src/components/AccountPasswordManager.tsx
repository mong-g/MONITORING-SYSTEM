'use client';
import { useState } from 'react';
import ValidatedForm from './ValidatedForm';
import PasswordInput from './PasswordInput';
import Modal from './Modal';
import type { Row } from '@/lib/domain';

export default function AccountPasswordManager({
  accounts,
  currentId,
  busy,
  error,
  onClearError,
  onSave,
  onSaveLogin,
  onOwnPassword,
}: {
  accounts: Row[];
  currentId: string;
  busy: boolean;
  error: string;
  onClearError: () => void;
  onSave: (values: Row) => Promise<boolean | undefined>;
  onSaveLogin: (values: Row) => Promise<boolean | undefined>;
  onOwnPassword: () => void;
}) {
  const [target, setTarget] = useState<Row | null>(null);
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [loginName, setLoginName] = useState('');
  const [mode, setMode] = useState<'password' | 'login'>('password');
  function closeForm() {
    setTarget(null);
    setPassword('');
    setCurrentPassword('');
    setLoginName('');
    onClearError();
  }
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
        <Modal
          busy={busy}
          title={
            mode === 'login' ? `Change ${target.name} login name` : `Change ${target.name} password`
          }
          onClose={closeForm}
        >
          {error && (
            <div className="error modal-error" role="alert">
              {error}
            </div>
          )}
          <ValidatedForm
            className="form-body"
            onSubmit={async (event) => {
              event.preventDefault();
              const saved =
                mode === 'login'
                  ? await onSaveLogin({ id: target.id, login_name: loginName })
                  : await onSave({ id: target.id, current_password: currentPassword, password });
              if (saved) {
                closeForm();
              }
            }}
          >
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
              <>
                <label>
                  Current or temporary password
                  <PasswordInput
                    key={target.id}
                    visibilityLabel="Current or temporary password"
                    name="current_password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    maxLength={256}
                  />
                </label>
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
              </>
            )}
            {mode === 'login' && (
              <p>The password stays the same. Use the new login name the next time you sign in.</p>
            )}
            {mode === 'password' && (
              <p>
                Existing sessions on other devices will be revoked. IT can leave the current
                password blank when resetting a forgotten password.
              </p>
            )}
            <div className="form-actions">
              <button className="secondary" type="button" disabled={busy} onClick={closeForm}>
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {mode === 'login' ? 'Update login name' : 'Update password'}
              </button>
            </div>
          </ValidatedForm>
        </Modal>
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
                        onClearError();
                        setTarget(account);
                        setMode('login');
                        setLoginName(account.email);
                        setPassword('');
                        setCurrentPassword('');
                      }}
                    >
                      Change login name
                    </button>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        onClearError();
                        if (account.id === currentId) {
                          setTarget(null);
                          setPassword('');
                          setCurrentPassword('');
                          onOwnPassword();
                        } else {
                          setMode('password');
                          setTarget(account);
                          setPassword('');
                          setCurrentPassword('');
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
