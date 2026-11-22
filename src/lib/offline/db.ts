import Dexie, { type Table } from 'dexie';
import type { OrderPayload } from '@/types/pos';
import { supabase } from '@/lib/supabase/client';

export type OutboxRow = {
  id: string;
  payload: OrderPayload;
  created_at: number;
  attempts: number;
  error?: string;
};

class PosDB extends Dexie {
  outbox!: Table<OutboxRow, string>;
  kv!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    super('nouname-pos');
    this.version(1).stores({ outbox: 'id,created_at', kv: 'key' });
  }
}

export const db = new PosDB();

let flushing = false;

/** Envía los pedidos pendientes en orden. fn_create_order es idempotente. */
export async function flushOutbox() {
  if (flushing) return;
  flushing = true;
  try {
    const rows = await db.outbox.orderBy('created_at').toArray();
    for (const row of rows) {
      const { error } = await supabase.rpc('fn_create_order', { p: row.payload });
      if (error) {
        await db.outbox.update(row.id, { attempts: row.attempts + 1, error: error.message });
        break; // conserva el orden y no insiste si falla la red
      }
      await db.outbox.delete(row.id);
    }
  } finally {
    flushing = false;
  }
}

/** Guarda siempre en local primero; luego intenta subir. */
export async function submitOrder(payload: OrderPayload) {
  await db.outbox.put({ id: payload.id, payload, created_at: Date.now(), attempts: 0 });
  if (typeof navigator !== 'undefined' && navigator.onLine) void flushOutbox();
}
