'use client';
import { useEffect, useMemo, useState } from 'react';
import { createCustomer, loadCustomers, type CustomerRow } from '@/lib/customers';
import { money } from '@/lib/pricing';

export default function CustomerPicker({
  onPick,
  onClose,
}: {
  onPick: (c: CustomerRow) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', address: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadCustomers().then((rows) => {
      setList(rows);
      setLoading(false);
    });
  }, []);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? list.filter((c) => c.name.toLowerCase().includes(t) || (c.phone ?? '').includes(t)) : list;
  }, [list, q]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      onPick(await createCustomer(form));
    } catch (e) {
      setError(
        !navigator.onLine
          ? 'Sin internet: para crear un cliente nuevo necesitas conexión. Elige uno de la lista.'
          : e instanceof Error
            ? e.message
            : 'No se pudo crear el cliente.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end justify-center bg-black/40 desk:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Elegir cliente"
    >
      <div
        className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-md desk:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b p-4" style={{ borderColor: 'var(--line)' }}>
          <h2 className="text-lg font-bold">{creating ? 'Nuevo cliente' : 'Elegir cliente'}</h2>
          <button className="btn" onClick={onClose}>
            Cerrar
          </button>
        </div>

        {creating ? (
          <div className="overflow-y-auto p-4">
            <input className="field" placeholder="Nombre *" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="field mt-2" inputMode="tel" placeholder="Teléfono" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <input className="field mt-2" placeholder="Dirección" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            <input className="field mt-2" placeholder="Notas" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            {error && (
              <p className="mt-3 text-sm" role="alert" style={{ color: '#B42318' }}>
                {error}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button className="btn" onClick={() => setCreating(false)}>
                Volver
              </button>
              <button className="btn btn-primary" disabled={busy || !form.name.trim()} onClick={create}>
                Crear y elegir
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="p-4 pb-2">
              <input
                className="field"
                type="search"
                placeholder="Buscar por nombre o teléfono…"
                aria-label="Buscar cliente"
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <button
                className="btn mt-2 w-full"
                onClick={() => {
                  setForm({ name: q.trim() && !/^\d+$/.test(q.trim()) ? q.trim() : '', phone: /^\d+$/.test(q.trim()) ? q.trim() : '', address: '', notes: '' });
                  setError(null);
                  setCreating(true);
                }}
              >
                + Nuevo cliente
              </button>
            </div>
            <div className="overflow-y-auto px-4 pb-4">
              {loading && <p className="py-4 text-sm text-[var(--muted)]">Cargando clientes…</p>}
              {!loading && filtered.length === 0 && (
                <p className="py-4 text-sm text-[var(--muted)]">
                  {list.length === 0 ? 'Todavía no hay clientes. Crea el primero.' : 'No hay coincidencias.'}
                </p>
              )}
              <ul className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {filtered.map((c) => (
                  <li key={c.id}>
                    <button className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left" onClick={() => onPick(c)}>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{c.name}</span>
                        {c.phone && <span className="block text-sm text-[var(--muted)]">{c.phone}</span>}
                      </span>
                      {c.balance > 0 && (
                        <span className="shrink-0 text-sm font-semibold" style={{ color: '#B42318' }}>
                          Debe {money(c.balance)}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
