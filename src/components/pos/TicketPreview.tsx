'use client';
import { useEffect, useState } from 'react';
import type { OrderPayload } from '@/types/pos';
import { canvasToBlob, renderTicketCanvas } from '@/lib/ticketImage';
import { TICKET_MESSAGE } from '@/lib/ticketMessage';

/** Vista previa del ticket como imagen: compartir por WhatsApp, guardar, copiar o imprimir. */
export default function TicketPreview({
  order,
  paper,
  onPaper,
  onPrint,
  onClose,
}: {
  order: OrderPayload;
  paper: '58' | '80';
  onPaper: (p: '58' | '80') => void;
  onPrint: () => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const fileName = `ticket-${order.folio_local}.png`;

  useEffect(() => {
    let alive = true;
    let objUrl: string | null = null;
    setUrl(null);
    (async () => {
      try {
        const b = await canvasToBlob(renderTicketCanvas(order, paper));
        if (!alive) return;
        objUrl = URL.createObjectURL(b);
        setBlob(b);
        setUrl(objUrl);
      } catch {
        if (alive) setMsg('No se pudo generar la imagen del ticket.');
      }
    })();
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [order, paper]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function download() {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Envío gratis (sin API de pago): en el celular abre el menú de compartir con la imagen y el mensaje;
  // en la computadora copia la imagen y abre el chat con el mensaje listo para pegarla.
  async function share() {
    if (!blob) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: TICKET_MESSAGE, title: `Ticket #${order.folio_local}` });
        setMsg(null);
      } catch (e: any) {
        if (e?.name !== 'AbortError') setMsg('No se pudo compartir. Usa "Guardar imagen".');
      }
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setMsg('Imagen copiada. En el chat que se abre, pégala con Ctrl+V y envía.');
    } catch {
      download();
      setMsg('Se guardó la imagen. Adjúntala en el chat de WhatsApp.');
    }
    openChat();
  }

  async function copy() {
    if (!blob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setMsg('Imagen copiada. Pégala en el chat de WhatsApp (Ctrl+V).');
    } catch {
      setMsg('No se pudo copiar. Usa "Guardar imagen".');
    }
  }

  function openChat() {
    let n = (order.customer_phone ?? '').replace(/\D/g, '');
    if (n.length === 10) n = '52' + n; // México
    window.open(n ? `https://wa.me/${n}?text=${encodeURIComponent(TICKET_MESSAGE)}` : `https://wa.me/?text=${encodeURIComponent(TICKET_MESSAGE)}`, '_blank', 'noopener');
  }

  const canChat = (order.customer_phone ?? '').replace(/\D/g, '').length >= 10;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 desk:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Vista previa del ticket">
      <div className="flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-[var(--paper)] desk:max-w-md desk:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 px-4 pt-3">
          <h2 className="text-lg font-bold">Ticket #{order.folio_local}</h2>
          <div className="flex items-center gap-1" role="group" aria-label="Ancho del ticket">
            {(['58', '80'] as const).map((p) => (
              <button key={p} aria-pressed={paper === p} className="btn btn-pay min-h-[36px] px-2 text-xs" onClick={() => onPaper(p)}>
                {p} mm
              </button>
            ))}
          </div>
        </div>

        <div className="mx-4 mt-3 min-h-[160px] flex-1 overflow-y-auto rounded-[10px] bg-neutral-300 p-3">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={`Ticket del pedido ${order.folio_local}`} className="mx-auto h-auto max-w-full bg-white shadow" />
          ) : (
            <p className="py-10 text-center text-sm text-[var(--muted)]">{msg ?? 'Generando ticket…'}</p>
          )}
        </div>

        {msg && url && (
          <p role="status" className="mx-4 mt-2 text-sm text-[var(--muted)]">
            {msg}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 p-4">
          <button className="btn btn-cta col-span-2" disabled={!blob} onClick={share}>
            Enviar por WhatsApp
          </button>
          <button className="btn" disabled={!blob} onClick={download}>
            Guardar imagen
          </button>
          <button className="btn" disabled={!blob} onClick={copy}>
            Copiar imagen
          </button>
          <button className="btn" onClick={onPrint}>
            Imprimir
          </button>
          {canChat ? (
            <button className="btn" onClick={openChat}>
              Abrir chat con el mensaje
            </button>
          ) : (
            <span />
          )}
          <button className="btn col-span-2" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
