'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import BrandLogo from '@/components/BrandLogo';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function signIn() {
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return setError('Correo o contraseña incorrectos. Revisa los datos e intenta de nuevo.');
    router.replace('/terminal');
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-3 p-6">
      <h1>
        <BrandLogo className="h-24 w-auto rounded-2xl" />
      </h1>
      <p className="text-sm text-[var(--muted)]">Inicia sesión para abrir el punto de venta.</p>
      <input
        className="field"
        type="email"
        autoComplete="email"
        placeholder="Correo"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <input
        className="field"
        type="password"
        autoComplete="current-password"
        placeholder="Contraseña"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && signIn()}
      />
      {error && <p className="text-sm" style={{ color: '#B42318' }}>{error}</p>}
      <button className="btn btn-cta" disabled={loading || !email || !password} onClick={signIn}>
        {loading ? 'Entrando…' : 'Entrar'}
      </button>
    </main>
  );
}
