'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { money } from '@/lib/pricing';
import { fmtDateTime } from '@/lib/dates';
import { friendlyDuplicate } from '@/lib/customers';

type Cust = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  balance: number;
  credit_total: number;
  paid_total: number;
  last_credit: string | null;
  last_payment: string | null;
};

type LedgerRow = { kind: 'cargo' | 'abono'; ref_id: string; at: string; amount: number; description: string };

type ItemRow = {
  order_id: string;
  parent_item_id: string | null;
  id: string;
  product_name: string;
  variant_name: string | null;
  quantity: number;
  order_item_modifiers: { group_name: string | null; modifier_name: string }[];
};

const RED = '#B42318';
const GREEN = '#1E5B2A';
const DETAIL_LIMIT = 40; // se muestran los productos de las últimas 40 compras
const n = (v: unknown) => Number(v ?? 0);

const toCust = (r: any): Cust => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  address: r.address,
  notes: r.notes,
  balance: n(r.balance),
  credit_total: n(r.credit_total),
  paid_total: n(r.paid_total),
  last_credit: r.last_credit,
  last_payment: r.last_payment,
});

function Err({ msg }: { msg: string | null }) {
  if (!msg) return null;
  return (
    <p className="mt-3 text-sm" role="alert" style={{ color: RED }}>
      {msg}
    </p>
  );
}

// ======================= Formulario de cliente (nuevo / editar) =======================
function CustomerForm({
  initial,
  onSaved,
  onClose,
}: {
  initial: Cust | null;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    name: initial?.name ?? '',
    phone: initial?.phone ?? '',
    address: initial?.address ?? '',
    notes: initial?.notes ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const row = {
      name: f.name.trim(),
      phone: f.phone.trim() || null,
      address: f.address.trim() || null,
      notes: f.notes.trim() || null,
    };
    const res = initial
      ? await supabase.from('customers').update(row).eq('id', initial.id).select('id').single()
      : await supabase.from('customers').insert(row).select('id').single();
    setBusy(false);
    if (res.error) return setError(friendlyDuplicate(res.error.message));
    onSaved((res.data as { id: string }).id);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Cliente">
      <div className="w-full rounded-t-2xl bg-[var(--paper)] p-5 desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">{initial ? 'Editar cliente' : 'Nuevo cliente'}</h2>
        <input className="field mt-4" placeholder="Nombre *" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className="field mt-2" inputMode="tel" placeholder="Teléfono" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <input className="field mt-2" placeholder="Dirección" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        <input className="field mt-2" placeholder="Notas" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        <Err msg={error} />
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={busy || !f.name.trim()} onClick={save}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

// ======================= Registrar abono =======================
function AbonoModal({ cust, onSaved, onClose }: { cust: Cust; onSaved: () => void; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'efectivo' | 'transferencia'>('efectivo');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amt = parseFloat(amount);
  const valid = amt > 0 && amt <= cust.balance + 0.005;

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.from('customer_payments').insert({
      customer_id: cust.id,
      amount: amt,
      method,
      notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Registrar abono">
      <div className="w-full rounded-t-2xl bg-[var(--paper)] p-5 desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">Registrar abono</h2>
        <p className="text-sm text-[var(--muted)]">
          {cust.name} debe {money(cust.balance)}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          {(['efectivo', 'transferencia'] as const).map((m) => (
            <button key={m} className={`btn ${method === m ? 'btn-primary' : ''}`} aria-pressed={method === m} onClick={() => setMethod(m)}>
              {m === 'efectivo' ? 'Efectivo' : 'Transferencia'}
            </button>
          ))}
        </div>
        {method === 'efectivo' && (
          <p className="mt-1 text-xs text-[var(--muted)]">Entra a la caja del día. Necesitas la caja abierta.</p>
        )}

        <input
          className="field mt-3 text-xl"
          inputMode="decimal"
          autoFocus
          placeholder="Monto del abono"
          aria-label="Monto del abono"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <button className="mt-2 text-sm underline" onClick={() => setAmount(String(cust.balance))}>
          Liquidar todo ({money(cust.balance)})
        </button>
        {amt > cust.balance + 0.005 && (
          <p className="mt-1 text-sm" style={{ color: RED }}>
            El abono no puede ser mayor que la deuda.
          </p>
        )}

        <input className="field mt-3" placeholder="Nota (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <Err msg={error} />
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={busy || !valid} onClick={save}>
            Registrar abono
          </button>
        </div>
      </div>
    </div>
  );
}

// ======================= Estado de cuenta =======================
function Statement({ cust, onBack, onChanged }: { cust: Cust; onBack: () => void; onChanged: () => Promise<void> }) {
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [items, setItems] = useState<Record<string, ItemRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abono, setAbono] = useState(false);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('v_customer_ledger')
      .select('kind,ref_id,at,amount,description')
      .eq('customer_id', cust.id)
      .order('at', { ascending: true });
    if (error) {
      setError('No se pudo cargar el estado de cuenta. Revisa tu conexión a internet.');
      setLoading(false);
      return;
    }
    const rows: LedgerRow[] = (data ?? []).map((r: any) => ({ ...r, amount: n(r.amount) }));
    setLedger(rows);
    setError(null);

    const recent = rows.filter((r) => r.kind === 'cargo').slice(-DETAIL_LIMIT).map((r) => r.ref_id);
    if (recent.length > 0) {
      const it = await supabase
        .from('order_items')
        .select('id,order_id,parent_item_id,product_name,variant_name,quantity,order_item_modifiers(group_name,modifier_name)')
        .in('order_id', recent);
      const grouped: Record<string, ItemRow[]> = {};
      for (const r of (it.data ?? []) as ItemRow[]) (grouped[r.order_id] ??= []).push(r);
      setItems(grouped);
    }
    setLoading(false);
  }, [cust.id]);

  useEffect(() => {
    load();
  }, [load]);

  // Saldo corriente después de cada movimiento; se muestra del más reciente al más antiguo
  const rows = useMemo(() => {
    let bal = 0;
    return ledger
      .map((r) => {
        bal += r.kind === 'cargo' ? r.amount : -r.amount;
        return { ...r, after: bal };
      })
      .reverse();
  }, [ledger]);

  async function undoAbono(id: string) {
    if (!window.confirm('¿Deshacer este abono? La deuda del cliente sube y, si fue en efectivo, se quita de la caja.')) return;
    const { error } = await supabase.from('customer_payments').delete().eq('id', id);
    if (error) return setError(error.message);
    await Promise.all([load(), onChanged()]);
  }

  async function archive() {
    if (!window.confirm(`¿Archivar a ${cust.name}? Dejará de aparecer en la lista.`)) return;
    const { error } = await supabase.from('customers').update({ is_active: false }).eq('id', cust.id);
    if (error) return setError(error.message);
    await onChanged();
    onBack();
  }

  const mods = (it: ItemRow, g: string) => it.order_item_modifiers.filter((m) => m.group_name === g).map((m) => m.modifier_name);

  return (
    <div className="grid gap-4">
      <button className="btn w-fit" onClick={onBack}>
        ← Clientes
      </button>

      <section className="card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">{cust.name}</h1>
            {cust.phone && (
              <a className="text-sm underline" href={`tel:${cust.phone}`}>
                {cust.phone}
              </a>
            )}
            {cust.address && <p className="text-sm text-[var(--muted)]">{cust.address}</p>}
            {cust.notes && <p className="text-sm italic text-[var(--muted)]">{cust.notes}</p>}
          </div>
          <button className="btn min-h-[40px] shrink-0 px-3 text-sm" onClick={() => setEditing(true)}>
            Editar
          </button>
        </div>

        <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
          <p className="text-sm text-[var(--muted)]">Saldo actual</p>
          <p className="text-4xl font-bold" style={{ color: cust.balance > 0 ? RED : GREEN }}>
            {cust.balance > 0 ? money(cust.balance) : 'Sin adeudo'}
          </p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Ha comprado a crédito {money(cust.credit_total)} · ha abonado {money(cust.paid_total)}
          </p>
          <button className="btn btn-primary mt-3 w-full" disabled={cust.balance <= 0} onClick={() => setAbono(true)}>
            Registrar abono / pagar
          </button>
        </div>
      </section>

      <Err msg={error} />

      <section className="card">
        <h2 className="text-lg font-bold">Bitácora de la cuenta</h2>
        {loading && <p className="mt-2 text-sm text-[var(--muted)]">Cargando…</p>}
        {!loading && rows.length === 0 && (
          <p className="mt-2 text-sm text-[var(--muted)]">Este cliente todavía no tiene compras a crédito ni abonos.</p>
        )}
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
          {rows.map((r) => {
            const its = items[r.ref_id] ?? [];
            const top = its.filter((i) => !i.parent_item_id);
            return (
              <li key={`${r.kind}-${r.ref_id}`} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      <span className="badge mr-2" style={r.kind === 'abono' ? { color: GREEN, borderColor: GREEN } : undefined}>
                        {r.kind === 'cargo' ? 'Compra' : 'Abono'}
                      </span>
                      {r.description}
                    </p>
                    <p className="text-xs text-[var(--muted)]">{fmtDateTime(r.at)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold" style={{ color: r.kind === 'cargo' ? RED : GREEN }}>
                      {r.kind === 'cargo' ? '+' : '−'}
                      {money(r.amount)}
                    </p>
                    <p className="text-xs text-[var(--muted)]">Saldo {money(r.after)}</p>
                  </div>
                </div>

                {r.kind === 'cargo' && top.length > 0 && (
                  <ul className="mt-2 grid gap-1 text-sm text-[var(--muted)]">
                    {top.map((it) => (
                      <li key={it.id}>
                        {it.quantity} × {it.product_name} {it.variant_name ?? ''}
                        {mods(it, 'Salsa').length > 0 && ` · Salsas: ${mods(it, 'Salsa').join(', ')}`}
                        {mods(it, 'Dip').length > 0 && ` · Dips: ${mods(it, 'Dip').join(', ')}`}
                        {its
                          .filter((c) => c.parent_item_id === it.id)
                          .map((c) => (
                            <span key={c.id} className="block pl-3">
                              • {c.product_name} {c.variant_name}
                              {mods(c, 'Salsa').length > 0 && ` · Salsas: ${mods(c, 'Salsa').join(', ')}`}
                            </span>
                          ))}
                      </li>
                    ))}
                  </ul>
                )}

                {r.kind === 'abono' && (
                  <button className="mt-1 text-xs underline" onClick={() => undoAbono(r.ref_id)}>
                    Deshacer abono
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {ledger.filter((r) => r.kind === 'cargo').length > DETAIL_LIMIT && (
          <p className="mt-2 text-xs text-[var(--muted)]">Se muestran los productos de las últimas {DETAIL_LIMIT} compras; el saldo incluye todas.</p>
        )}
      </section>

      {cust.balance <= 0 && (
        <button className="text-sm underline" onClick={archive}>
          Archivar cliente
        </button>
      )}

      {abono && (
        <AbonoModal
          cust={cust}
          onClose={() => setAbono(false)}
          onSaved={async () => {
            setAbono(false);
            await Promise.all([load(), onChanged()]);
          }}
        />
      )}
      {editing && (
        <CustomerForm
          initial={cust}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false);
            await onChanged();
          }}
        />
      )}
    </div>
  );
}

// ======================= Página =======================
export default function ClientesPage() {
  const [list, setList] = useState<Cust[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('v_customer_balances').select('*').eq('is_active', true).order('name');
    if (error) {
      setError('No se pudieron cargar los clientes. Revisa tu conexión a internet.');
      setLoading(false);
      return;
    }
    setError(null);
    setList((data ?? []).map(toCust));
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const owing = useMemo(() => list.filter((c) => c.balance > 0), [list]);
  const totalOwed = owing.reduce((s, c) => s + c.balance, 0);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return list
      .filter((c) => (!onlyDebt || c.balance > 0) && (!t || c.name.toLowerCase().includes(t) || (c.phone ?? '').includes(t)))
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'es'));
  }, [list, q, onlyDebt]);

  const selected = list.find((c) => c.id === selectedId) ?? null;
  if (selected) return <Statement cust={selected} onBack={() => setSelectedId(null)} onChanged={load} />;

  if (loading) return <p className="text-[var(--muted)]">Cargando clientes…</p>;

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Clientes</h1>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          + Nuevo cliente
        </button>
      </div>

      {error && (
        <p className="card" role="alert" style={{ color: RED, borderColor: RED }}>
          {error}
        </p>
      )}

      <button className="card text-left" onClick={() => setOnlyDebt(!onlyDebt)} aria-pressed={onlyDebt}>
        <p className="text-sm text-[var(--muted)]">Total por cobrar</p>
        <p className="text-3xl font-bold" style={{ color: totalOwed > 0 ? RED : GREEN }}>
          {money(totalOwed)}
        </p>
        <p className="text-sm text-[var(--muted)]">
          {owing.length} {owing.length === 1 ? 'cliente debe' : 'clientes deben'} · {onlyDebt ? 'Toca para ver a todos' : 'Toca para ver solo los que deben'}
        </p>
      </button>

      <input className="field" type="search" placeholder="Buscar por nombre o teléfono…" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} />

      {shown.length === 0 && (
        <p className="card text-[var(--muted)]">
          {list.length === 0 ? 'Todavía no hay clientes. Crea el primero con “Nuevo cliente”.' : 'No hay clientes que coincidan.'}
        </p>
      )}

      {shown.length > 0 && (
        <ul className="card divide-y p-0" style={{ borderColor: 'var(--line)' }}>
          {shown.map((c) => (
            <li key={c.id} style={{ borderColor: 'var(--line)' }}>
              <button className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-left" onClick={() => setSelectedId(c.id)}>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="block text-sm text-[var(--muted)]">{c.phone ?? 'Sin teléfono'}</span>
                </span>
                <span className="shrink-0 font-semibold" style={{ color: c.balance > 0 ? RED : 'var(--muted)' }}>
                  {c.balance > 0 ? money(c.balance) : 'Al corriente'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <CustomerForm
          initial={null}
          onClose={() => setCreating(false)}
          onSaved={async (id) => {
            setCreating(false);
            await load();
            setSelectedId(id);
          }}
        />
      )}
    </div>
  );
}
