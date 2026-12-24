import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';

interface AuthGateProps {
  needsSetup: boolean;
  onAuthenticated: (token: string, envManaged: boolean) => void;
}

export function AuthGate({ needsSetup, onAuthenticated }: AuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (needsSetup) {
      if (password.length < 8) {
        setError('Hasło musi mieć co najmniej 8 znaków.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Hasła nie są takie same.');
        return;
      }
    } else if (!password) {
      setError('Wpisz hasło administratora.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        envPassword?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.token) {
        setError(data.error || `Nie udało się zalogować (HTTP ${resp.status}).`);
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(data.token, Boolean(data.envPassword));
    } catch {
      setError('Brak połączenia z serwerem aplikacji.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#111827] flex items-center justify-center p-5">
      <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 p-7 space-y-6">
        <div className="space-y-2">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">ipixel-depratures</h1>
          <p className="text-sm text-slate-600">
            {needsSetup
              ? 'Pierwsze uruchomienie — ustaw hasło administratora panelu (min. 8 znaków).'
              : 'Zaloguj się, aby zarządzać rozkładami i tablicami LED.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">
              {needsSetup ? 'Nowe hasło administratora' : 'Hasło administratora'}
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              autoFocus
              required
              minLength={needsSetup ? 8 : 1}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:border-amber-500 focus:outline-none"
            />
          </label>

          {needsSetup && (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">Powtórz hasło</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:border-amber-500 focus:outline-none"
              />
            </label>
          )}

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting ? 'Sprawdzam…' : needsSetup ? 'Ustaw hasło i wejdź' : 'Zaloguj się'}
          </button>
        </form>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          Publiczne tablice odjazdów (<code className="font-mono">/board</code>) działają nadal bez logowania. Dostęp mostków BLE i ESP32 zabezpiecza osobny token mostka w zakładce ESP32.
        </p>
      </div>
    </div>
  );
}
