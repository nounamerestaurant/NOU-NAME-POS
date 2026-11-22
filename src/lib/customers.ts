import { supabase } from '@/lib/supabase/client';
import { db } from '@/lib/offline/db';

export type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  balance: number; // cuánto debe actualmente
};

export type CustomerInput = { name: string; phone: string; address: string; notes: string };

/** Online: trae la lista y la guarda en el dispositivo. Sin internet: usa la última copia. */
export async function loadCustomers(): Promise<CustomerRow[]> {
  try {
    const { data, error } = await supabase
      .from('v_customer_balances')
      .select('id,name,phone,address,notes,balance')
      .eq('is_active', true)
      .order('name');
    if (error) throw error;
    const rows: CustomerRow[] = (data ?? []).map((r: any) => ({ ...r, balance: Number(r.balance) }));
    await db.kv.put({ key: 'customers', value: rows });
    return rows;
  } catch {
    const cached = await db.kv.get('customers');
    return (cached?.value as CustomerRow[]) ?? [];
  }
}

export function friendlyDuplicate(message: string) {
  return /duplicate|unique/i.test(message) ? 'Ya existe un cliente con ese teléfono.' : message;
}

/** Alta rápida. Requiere internet porque el cliente debe existir en la base de datos. */
export async function createCustomer(input: CustomerInput): Promise<CustomerRow> {
  const { data, error } = await supabase
    .from('customers')
    .insert({
      name: input.name.trim(),
      phone: input.phone.trim() || null,
      address: input.address.trim() || null,
      notes: input.notes.trim() || null,
    })
    .select('id,name,phone,address,notes')
    .single();
  if (error) throw new Error(friendlyDuplicate(error.message));
  return { ...(data as Omit<CustomerRow, 'balance'>), balance: 0 };
}
