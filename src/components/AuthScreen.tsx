import { useState } from 'react';
import { api, type User } from '../api';
import { strings, type Lang } from '../i18n';

// Sign-in and sign-up share one small form.
export default function AuthScreen(props: { lang: Lang; onAuth: (user: User) => void }) {
  const t = strings[props.lang];
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result =
        mode === 'signup'
          ? await api.signup({ email, password, name })
          : await api.login({ email, password });
      props.onAuth(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth" dir={props.lang === 'ar' ? 'rtl' : 'ltr'}>
      <aside className="auth-brand">
        <div className="brand-mark">سند</div>
        <div className="brand-sub">SANA</div>
        <p className="brand-line">{t.tagline}</p>
      </aside>

      <main className="auth-panel">
        <form className="auth-form" onSubmit={submit}>
          <h1>{mode === 'login' ? t.login : t.signup}</h1>

          {mode === 'signup' && (
            <label>
              <span>{t.name}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </label>
          )}

          <label>
            <span>{t.email}</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </label>

          <label>
            <span>{t.password}</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>

          {error && <div className="error">{error}</div>}

          <button className="primary" type="submit" disabled={busy}>
            {mode === 'login' ? t.login : t.signup}
          </button>

          <button
            className="link"
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login');
              setError('');
            }}
          >
            {mode === 'login' ? t.needAccount : t.haveAccount}
          </button>
        </form>
      </main>
    </div>
  );
}
