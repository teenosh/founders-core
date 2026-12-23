'use client';

import { FormEvent, useState } from 'react';

export function LoginScreen({ onAuthenticated }: { onAuthenticated: () => Promise<void> }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ login, password }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Не удалось войти');
      await onAuthenticated();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось войти');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="auth-brand"><span className="brand-mark">F</span><strong>Founders Core</strong></div>
        <div className="auth-copy"><h1>Вход в рабочее пространство</h1><p>Используйте логин и пароль, которые выдал владелец.</p></div>
        <form onSubmit={submit} className="auth-form">
          <label><span>Логин</span><input autoComplete="username" value={login} onChange={(event) => setLogin(event.target.value)} required autoFocus /></label>
          <label><span>Пароль</span><input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="primary-button auth-submit" disabled={submitting}>{submitting ? 'Проверяем…' : 'Войти'}</button>
        </form>
        <p className="auth-footnote">Доступ только для сотрудников</p>
      </section>
    </main>
  );
}
