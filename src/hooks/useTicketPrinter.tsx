'use client';
import { useCallback, useEffect, useState } from 'react';
import Ticket from '@/components/pos/Ticket';
import TicketPreview from '@/components/pos/TicketPreview';
import type { OrderPayload } from '@/types/pos';

type Paper = '58' | '80';

/**
 * Tickets reutilizable en cualquier pantalla.
 * print(pedido) abre la vista previa del ticket (imagen para WhatsApp, guardar, copiar o imprimir).
 * Uso: const printer = useTicketPrinter();  →  printer.print(pedido)  y  {printer.ticket} en el JSX.
 */
export function useTicketPrinter() {
  const [order, setOrder] = useState<OrderPayload | null>(null);
  const [open, setOpen] = useState(false);
  const [paper, setPaperState] = useState<Paper>('80');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('ticketPaper');
      if (saved === '58' || saved === '80') setPaperState(saved);
    } catch {}
  }, []);

  const print = useCallback((o: OrderPayload) => {
    setOrder(o);
    setOpen(true);
  }, []);

  const setPaper = useCallback((p: Paper) => {
    setPaperState(p);
    try {
      localStorage.setItem('ticketPaper', p);
    } catch {}
  }, []);

  const ticket = (
    <>
      <Ticket order={order} paper={paper} />
      {open && order && (
        <TicketPreview order={order} paper={paper} onPaper={setPaper} onPrint={() => window.print()} onClose={() => setOpen(false)} />
      )}
    </>
  );

  return { print, paper, setPaper, ticket };
}
