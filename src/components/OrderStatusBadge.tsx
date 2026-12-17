export type OrderStatus = 'nuevo' | 'en_preparacion' | 'listo' | 'entregado' | 'cancelado';

const LABEL: Record<OrderStatus, string> = {
  nuevo: 'Nuevo',
  en_preparacion: 'En preparación',
  listo: 'Listo',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

// Colores definidos en globals.css (.status-*): amarillo = en preparación,
// negro con amarillo = listo, blanco con borde negro = entregado, rojo claro = cancelado.
export default function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`status status-${status}`}>{LABEL[status]}</span>;
}
