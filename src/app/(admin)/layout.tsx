'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import AppNav from '@/components/AppNav';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ok, setOk] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace('/login');
      else setOk(true);
    });
  }, [router]);

  if (!ok) return <main className="p-6 text-[var(--muted)]">Cargando…</main>;
  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-3xl p-4 pb-20">{children}</main>
    </>
  );
}
