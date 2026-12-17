# Nou Name POS · Documentación técnica

Punto de venta para una dark kitchen de alitas y boneless (servicio en mostrador y para llevar).
Un solo usuario con acceso total. Instalable como app en celular (PWA).

> **Estado:** el código fue escrito y revisado de forma estática (imports resueltos, estructura
> coherente), pero **nunca se ha compilado ni ejecutado** (`npm run build` pendiente) y no tiene
> pruebas automáticas. Ver la sección 11 antes de confiar en él.

---

## 1. Stack

| Capa | Tecnología |
|---|---|
| Frontend | Next.js (App Router) + React 19 + TypeScript estricto + Tailwind CSS v4 |
| Estado | Zustand (carrito) |
| Offline | Dexie (IndexedDB): cola de pedidos (`outbox`) y caché (`kv`) |
| Backend / BD | Supabase (PostgreSQL, Auth, RLS). Lógica crítica en funciones SQL |
| Hosting recomendado | Netlify (el plan gratuito de Vercel no permite uso comercial) |
| Impresión | `window.print()` con CSS para tickets de 58 u 80 mm |

No hay servidor propio: el navegador habla directo con Supabase (clave anon + sesión del usuario).

## 2. Mapa de rutas

| Ruta | Archivo | Función |
|---|---|---|
| `/` | `app/page.tsx` | Redirige a `/terminal` |
| `/login` | `app/login/page.tsx` | Correo y contraseña (Supabase Auth) |
| `/terminal` | `app/terminal/page.tsx` | Venta: productos, combos, producto libre, carrito, cobro, ticket |
| `/pedidos` | `app/(admin)/pedidos/page.tsx` | Pedidos en curso: listo / entregado / cancelar |
| `/ventas` | `app/(admin)/ventas/page.tsx` | Historial por día y cancelación auditable |
| `/clientes` | `app/(admin)/clientes/page.tsx` | Directorio, saldo, bitácora, abonos |
| `/caja` | `app/(admin)/caja/page.tsx` | Apertura, entradas/salidas, arqueo y cierre |
| `/inventario` | `app/(admin)/inventario/page.tsx` | Stock, alertas, merma, ajustes, conteo físico |
| `/compras-gastos` | `app/(admin)/compras-gastos/page.tsx` | Gastos, compras de insumos, otros ingresos |
| `/reportes` | `app/(admin)/reportes/page.tsx` | Resultado semanal y mensual |

`(admin)/layout.tsx` valida la sesión y pinta `AppNav`. `/terminal` valida la sesión por su cuenta.

## 3. Estructura de carpetas

```
nou-name-pos/
├── public/            logo.png, icons/ (192, 512, maskable)
├── supabase/
│   ├── migrations/    001 … 006
│   └── seed.sql       menú, salsas, bebidas, combo, insumos, recetas
├── src/
│   ├── app/           rutas, layout, manifest.ts, globals.css, apple-icon.png
│   ├── components/    AppNav, BrandLogo, OrderStatusBadge, CancelOrderModal, pos/*
│   ├── hooks/         useOutbox.ts
│   ├── lib/           pricing, order, catalog, customers, dates, offline/db, supabase/client
│   ├── stores/        cart.ts
│   └── types/         pos.ts
└── docs/              este documento
```

## 4. Base de datos

### Orden de ejecución
`001 → 002 → 003 → 004 → 005 → 006 → seed.sql`

### Tablas (por área)
- **Catálogo:** `categories`, `products`, `product_variants` (precio + `included_salsas` / `included_dips`),
  `sales_channels` (comisión %), `variant_channel_prices`, `modifier_groups` (`salsa` | `dip`), `modifiers`, `app_settings`.
- **Combos:** `combos`, `combo_slots` (con `included_salsas` / `included_dips`), `combo_slot_options`.
- **Inventario:** `ingredients` (`unit` g/ml/pza, `min_stock`, `avg_cost`), `recipe_items`,
  `modifier_recipe_items`, `inventory_movements` (libro de movimientos: compra, venta, merma, ajuste, devolucion).
- **Ventas:** `orders`, `order_items` (los hijos de un combo apuntan a `parent_item_id`),
  `order_item_modifiers`, `payments`.
- **Caja:** `cash_sessions`, `cash_movements`.
- **Compras y gastos:** `suppliers`, `purchases`, `purchase_items`, `expense_categories`, `expenses`, `other_incomes`.
- **Clientes:** `customers`, `customer_payments` (abonos).

### Vistas
`ingredient_stock`, `v_low_stock`, `v_cash_session_summary`, `v_sales_by_day_channel`, `v_finance_ledger`,
`v_finance_weekly`, `v_finance_monthly`, `v_top_sellers`, `v_variant_margin`, `v_customer_balances`,
`v_customer_ledger`, `v_canceled_orders`. Todas con `security_invoker = true`.

### Funciones y triggers principales
| Objeto | Qué hace |
|---|---|
| `fn_create_order(jsonb)` | Crea pedido + renglones + modificadores + pagos y descuenta inventario, en una transacción. **Idempotente por `id`**. Valida estado inicial; exige cliente si hay pago a crédito; calcula comisión; asigna turno de caja por fecha de creación |
| `fn_consume_inventory(uuid)` | Inserta movimientos `venta` por receta de la variante y por cada salsa/dip |
| `fn_cancel_order(uuid, text)` | Cancela con motivo, devuelve inventario, registra salida de caja si el turno ya estaba cerrado y se pagó en efectivo, impide saldo negativo del cliente |
| `fn_close_cash(...)` | Cierra el turno guardando esperado, contado y diferencia |
| `fn_register_purchase(jsonb)` | Alta atómica de compra (crea proveedor por nombre si no existe) |
| `fn_customer_balance(uuid)` | Saldo = ventas a crédito no canceladas − abonos |
| `trg_purchase_item` | Entrada a inventario y costo promedio ponderado |
| `trg_expense_cash`, `trg_purchase_cash` | Gasto/compra pagado desde caja ⇒ salida de efectivo (exige caja abierta) |
| `trg_cpay_*` | Valida abono (no mayor a la deuda); abono en efectivo ⇒ entrada de caja |
| `trg_orders_no_delete`, `trg_orders_keep_canceled` | Los pedidos no se borran y un cancelado no se reactiva |

### Seguridad
RLS activada en todas las tablas con una política: `for all to authenticated using (true)`.
No hay roles ni multiusuario. **El registro abierto de Supabase debe estar apagado**; si no, cualquiera
podría crear cuenta y acceder a todo.

## 5. Flujos clave

### 5.1 Venta (terminal)
1. Catálogo desde Supabase (copia en Dexie `kv`/`catalog` para uso sin red).
2. Producto → `ItemModal` (tamaño, salsas, dips). Combo → `ComboModal` (salsas por cada parte).
   "Producto libre" → `CustomItemModal` (sin receta, no mueve inventario).
3. Carrito (`stores/cart.ts`) con canal, método de pago, descuento, envío a domicilio manual,
   cliente (obligatorio si es crédito) e interruptor **Venta rápida**.
4. `lib/order.ts → buildOrder()` arma el JSON del pedido (UUIDs generados en el cliente).
5. `lib/offline/db.ts → submitOrder()` guarda en la cola local y llama `fn_create_order`.

### 5.2 Venta rápida (por defecto activada)
Un clic: pedido con `status = 'entregado'`, inventario descontado, se abre `window.print()` con el ticket
y el carrito se limpia. Apagada: queda `en_preparacion` y aparece en `/pedidos`. El interruptor no se
guarda: siempre arranca encendido.

### 5.3 Precios (`lib/pricing.ts`)
- Producto: precio del canal (o base) + `extras` por cada salsa/dip por encima de lo incluido
  (`app_settings`: 15 y 15).
- Combo: precio cerrado + mejoras de tamaño + extras.
- Libre: el precio capturado.
- El pedido guarda **copias (snapshots)** de nombres y precios.

### 5.4 Modo sin conexión
- Pedidos: se guardan en Dexie y se suben en orden; si falla uno, se detiene la cola (conserva el orden).
- Funciona sin red: vender con catálogo en caché, imprimir ticket, elegir clientes ya guardados.
- Requiere red: todas las pantallas `(admin)`, crear clientes nuevos, el aviso de caja abierta.

### 5.5 Caja
Una sola caja abierta a la vez (índice único parcial).
`esperado = fondo + ventas en efectivo + entradas − salidas`.
Gastos y compras "desde caja" bajan solos como salida; abonos en efectivo suben como entrada.

### 5.6 Crédito (fiado)
Método "Crédito" ⇒ cliente obligatorio (la base de datos también lo exige). El saldo sale de las vistas;
las cancelaciones lo corrigen solas. El abono solo puede ser efectivo o transferencia.

### 5.7 Cancelación
Nunca se borra. Estado `cancelado` + `canceled_at` + `cancel_reason`. Todas las vistas de caja, reportes,
clientes y top de ventas excluyen `status = 'cancelado'`.

### 5.8 Reportes
`v_finance_ledger` junta: ventas (+), comisiones (−), otros ingresos (+), gastos (−), compras (−).
`resultado` = suma. Semanas de lunes a domingo (`date_trunc('week')`). Fechas en hora de Ciudad de México.

## 6. Identidad visual
Colores tomados del logo: negro `#000000`, rojo `#CF0505`, amarillo `#FAD02C`.
Definidos en `globals.css` con `@theme static` (Tailwind v4, sin `tailwind.config.ts`).
Canal activo = rojo; método de pago activo = amarillo; botón principal = rojo; barra superior negra con logo.
Estados de orden: en preparación (amarillo), listo (negro/amarillo), entregado (blanco/borde negro), cancelado (rojo claro).

## 7. PWA
`manifest.ts` (standalone, `start_url: /terminal`), íconos en `public/icons`, `apple-icon.png`,
`appleWebApp` en `layout.tsx`. **No hay service worker.**

## 8. Variables de entorno
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## 9. Datos de arranque (`seed.sql`)
Menú oficial (alitas, boneless, entradas, extras, bebidas), 16 salsas con color, dips (Ranch + cada salsa),
canales (comisión en 0 %), combo "Paquete Alitas + Boneless" ($229), insumos y recetas con las cantidades
que daba el menú, categorías de gasto.

## 10. Supuestos que dejé como valores de arranque (confirmar)
- Comisiones de Rappi/Uber en 0 %.
- Consumo por salsa 30 ml y por dip 59 ml (2 oz).
- "Papas nou" incluye 1 salsa; dedos de queso, aros y jalapeños incluyen 1 dip.
- Combo: 1 salsa por parte, sin dips; descuenta 2 empaques.
- Tocino, quesos y ketchup sin receta (no había cantidad).
- Stock mínimo en 0 para todos ⇒ no hay alertas hasta configurarlos.
- Bebidas como "Pieza".

## 11. Riesgos y limitaciones conocidas (revisar con atención)

**Verificación**
1. Nunca se compiló. Las versiones de `package.json` se escribieron sin poder instalarlas.
2. Sin pruebas automáticas (ni de SQL ni de interfaz).
3. TypeScript en modo `strict`, pero se usa `any` al mapear filas de Supabase; conviene generar tipos con
   `supabase gen types typescript`.

**Integridad de datos**
4. `fn_create_order` **confía en los precios y totales que manda el cliente**. Aceptable con un solo usuario
   de confianza; no lo sería con varios.
5. Si `fn_create_order` falla para un pedido (por ejemplo, crédito sin cliente), ese pedido se queda en la
   cola local y **bloquea los siguientes**; la señal visible es el contador "por sincronizar".
6. El turno de caja de un pedido se asigna por su fecha de creación; si se vende con la caja cerrada, el
   pedido queda sin turno y no entra al arqueo.
7. El stock puede quedar negativo (no se bloquea la venta); es intencional para no frenar el mostrador.
8. Borrar una compra no recalcula hacia atrás el costo promedio del insumo.
9. `trg_orders_no_delete` también impide limpiar datos de prueba con `DELETE`; para ello hay que
   `drop trigger trg_orders_no_delete on orders;` y volver a crearlo después.

**Contabilidad**
10. El reporte mezcla criterios: las ventas a crédito cuentan como ingreso el día de la venta (no al cobrar) y
    las compras de insumos se restan el día de la compra (no el costo de lo vendido). Es flujo, no utilidad contable.
11. La comisión de plataforma se calcula sobre el total del pedido (incluye envío y descuento).
12. El total por cobrar de clientes no aparece en `/reportes`, solo en `/clientes`.

**Operación**
13. Sin service worker, la app **no abre sin internet**; solo protege los pedidos si la red se cae con la app abierta.
14. El código de 4 caracteres del ticket y de las pantallas son los primeros del UUID, no el consecutivo `folio`.
15. Las consultas de día en `/ventas` e `/inventario` usan UTC−6 fijo (válido mientras México no use horario de verano).
16. `window.print()` abre el diálogo del navegador; no hay impresión directa ESC/POS.
17. La caché de clientes sin conexión puede mostrar saldos desactualizados.
18. No hay recuperación de contraseña ni gestión de usuarios dentro de la app (se administra en Supabase).

## 12. Qué conviene revisar primero (sugerencia para un análisis)
1. `supabase/migrations/001…006` en orden: lógica de `fn_create_order`, `fn_cancel_order`, triggers de caja.
2. `src/lib/order.ts` y `src/lib/pricing.ts` frente a `fn_create_order` (coherencia de totales).
3. `src/lib/offline/db.ts` + `src/hooks/useOutbox.ts` (cola, reintentos, bloqueo por un pedido fallido).
4. `src/app/terminal/page.tsx` y `src/components/pos/Cart.tsx` (flujo de cobro y crédito).
5. Políticas RLS y configuración de Auth en Supabase.
---

## Actualización: plataformas, productos y vista celular/escritorio

**Migración nueva:** correr `supabase/migrations/007_plataformas.sql` en Supabase (después de la 006).
Agrega el canal DiDi Food, la tabla `platform_settlements`, las vistas `v_platform_ledger` / `v_platform_balances`,
la función `fn_register_platform_deposit` y actualiza los reportes con la columna `ajustes_plataforma`.

**Pedidos de plataforma (Rappi, Uber Eats, DiDi):** en el carrito se elige *Efectivo* (entra a caja) o *A espera de pago*
(se suma a la cuenta de la plataforma). Pantalla `/plataformas`: saldo por plataforma, movimientos, comisión (%) y
"Registrar depósito" con opción de ajustar la diferencia para dejar la cuenta en $0. Los ajustes se ven en Reportes.
Importante: captura la comisión real (%) de cada plataforma en `/plataformas`, si no, la cuenta no descuenta comisión.

**Productos:** pantalla `/productos` para editar nombre, descripción, precio, salsas/dips incluidos y visibilidad.

**Vista celular / escritorio:** selector Auto · Celular · Escritorio (en el menú ☰ del celular o en la barra de escritorio).
Se guarda por dispositivo (localStorage). El diseño usa la variante de Tailwind `desk:` en lugar de `sm:/md:/lg:`.

---

## Actualización: tickets como imagen, ajustes fuera de la ganancia e inventario por receta

**Tickets:** al cobrar o reimprimir se abre una vista previa del ticket como imagen (dibujada en canvas, sin librerías).
Desde ahí: Compartir por WhatsApp (menú compartir del celular), Guardar imagen, Copiar imagen (para pegar en WhatsApp Web),
Abrir chat del cliente (si capturaste su teléfono) e Imprimir.

**Ajustes de plataforma:** ya no entran al resultado/ganancia. Se muestran aparte en Reportes (tarjeta y detalle).
Migración `008_ajustes_fuera_de_ganancia.sql` (la 007 nueva ya la incluye).

**Inventario por receta:** migración `009_recetas_costeo.sql`. Cada tamaño descuenta producto (con merma), empaque
(charola, papel, servilleta, tenedor, bolsa, ticket), ketchup, harina, etc. La salsa para bañar se define por tamaño en
`product_variants.salsa_ml` y se reparte entre las salsas elegidas. Dips: 60 ml de salsa o 63.3 ml de ranch + vasito.
Para que descuente, registra tus compras en Compras y gastos usando las mismas unidades (g, ml, pza).

---

## Actualización: costeos en tiempo real, aceite, promos y más vendidos

**Migraciones (en orden, después de la 009):** `010_costeos_aceite.sql`, `011_promos_semanales.sql`, `012_mas_vendidos.sql`.

**Aceite:** cada charola frita resta `1000 ÷ órdenes por litro` ml (15 órdenes/litro = 66.7 ml). Las órdenes grandes usan
más charolas (Pareja 2, Familiar 3, Jumbo 5, Boneless Familiar 4), así que restan más. Se configura en Costeos → Parámetros.

**Costeos (`/costeos`):** reproduce tu Excel con datos vivos. Costo de cada tamaño = insumos y empaque (según receta) + gas + aceite
+ refrigeración + desgaste + mano de obra + salsa para bañar + dips incluidos. Muestra utilidad, margen, estado
(Cumple / Revisar / Bajo), precio mínimo y precio en apps. El costo de cada insumo sale de tus compras: `ingredients.last_cost`
(última compra) o el costo promedio, a elegir en la pantalla. Desde ahí también se editan recetas, precios de insumos y parámetros.

**Promos:** 4 combos nuevos (Lunes, Martes, Miércoles, Domingo) siempre activos y marcados `only_direct`
(no aparecen al vender por Rappi / Uber / DiDi). El jueves ya existía como "Paquete Alitas + Boneless".

**Reportes → Lo más vendido:** productos, combos, salsas y dips del periodo (`fn_top_sellers`).

---

## Actualización: charola topo hamburguesero, costos de Excel y promos en apps

**Migración `013_charola_costos_promos_apps.sql`** (después de la 012):
- El insumo "Charola" pasa a llamarse **Charola topo hamburguesero** (conserva inventario y recetas). Si usas otro tipo de
  charola, créalo como insumo aparte en Compras y cámbialo en Costeos → Editar receta.
- Costos exactos de las hojas INSUMOS / PARAMETROS para los insumos que aún no tienen compras. Con la primera compra real,
  el costo (última compra y promedio) pasa a ser el de la compra.
- Las promos de la semana se pueden vender en las apps. `combos.app_price` = precio en Rappi / Uber / DiDi (por defecto
  precio directo ÷ (1 − comisión)); se edita en Costeos → Combos. Si está vacío, se cobra el precio directo.

---

## Actualización: proveedores, detalle de gastos, rendimiento por compra, efectivo de plataformas y WhatsApp

**Migraciones (después de la 013):** `014_proveedores_gastos_rendimiento.sql`, `015_comprobantes_storage.sql`, `016_efectivo_plataforma_sobrante.sql`.

- **Proveedores (`/proveedores`):** lista, alta/edición y perfil con historial de compras (renglones, cantidades, costo por kg/L/pza, total
  acumulado y filtro por fechas), gastos ligados y datos. En Compras y Gastos el proveedor se elige de una lista (con "+ Nuevo").
- **Gastos:** cada gasto abre un detalle (fecha, hora de captura, usuario, categoría, monto, método de pago, de dónde salió, proveedor,
  descripción, notas y foto del comprobante). Métodos: efectivo, transferencia, tarjeta. Los gastos anteriores a la 014 no tienen hora ni usuario.
- **Rendimiento por compra:** al comprar un insumo con "orden estándar" definida (`ingredients.portion_qty`) la app dice cuántas órdenes
  deberían salir y se captura cuántas rindieron (editable después en el detalle de la compra). `v_ingredient_yield` promedia las últimas 5 compras
  y Costeos sube o baja el costo por orden con ese factor (interruptor Real / Ideal). No cambia el inventario: las mermas se siguen registrando a mano.
- **Efectivo de plataformas:** si eliges Efectivo en un pedido de DiDi / Rappi / Uber se captura lo que entregó la plataforma. Es venta en efectivo
  y de ese canal, no suma a lo que te deben, y el sobrante (recibido − neto) se resta de su cuenta como depósito anticipado.
- **Tickets por WhatsApp (sin costo):** botón "Enviar por WhatsApp" con el mensaje "¡Gracias por tu compra! Aquí te entregamos tu ticket."
  En el celular abre el menú de compartir con imagen y mensaje; en la computadora copia la imagen y abre el chat para pegarla.

---

## Actualización: modo cocina con timers y arreglos de pantalla

**Migración `017_cocina_timers.sql`** (después de la 016): `products.cook_minutes` (Alitas 13 min, Boneless 4 min) y
`order_items.cook_started_at / cook_done_at` (los timers quedan guardados en la base).

- **Pedidos en curso → Modo cocina:** pantalla completa con letras grandes, tarjetas en varias columnas (ideal con el celular acostado),
  franja amarilla de timers por cada platillo con tiempo de cocción (en combos, uno por cada platillo), alarma con sonido y vibración al
  terminar, y pantalla siempre encendida. El tiempo de cada producto se edita en Productos ("Tiempo de cocción").
- **Celular acostado:** la columna angosta de la "Vista celular" solo se aplica si se elige Celular en una computadora.
- **Estilos:** `.btn`, `.field`, `.card`, `.nav-link`, etc. pasaron a `@layer components` para que los tamaños de Tailwind
  (`w-24`, `px-2`, `min-h-[40px]`) sí tengan efecto; antes se ignoraban.
- **Costeos → Editar receta:** cada insumo muestra su nombre completo, con cantidad y costo debajo.

---

## Actualización: tiempos reales de cocina, freidoras y aviso de "listo"

**Migración `018_tiempos_cocina.sql`** (después de la 017): `products.cook_label / cook_alt_minutes / cook_alt_label / fryer`
y `order_items.cook_duration_min / cook_option_label`.

- Tiempos: alitas crudas 13 min o precocidas 7 min (dos botones en el timer), boneless / papas / aros / costillas 4 min,
  jalapeños y dedos de queso 2 min. La precocción de alitas (8 min) es un botón aparte, sin pedido.
- Freidoras: F2 (180°, máx. 1 kg) alitas y boneless; F1 (190°, máx. 4 órdenes, aceite más limpio) lo demás. Se muestra en cada timer.
- Al terminar un timer aparece a pantalla completa "BONELESS LISTOS" (según el platillo) con sonido y vibración;
  un toque en cualquier parte de la pantalla lo silencia. La fila sigue en rojo hasta marcar "Listo ✓".

---

## Actualización: cobro al final (comanda sin pago)

**Migración `019_cobro_al_final.sql`** (después de la 018): `orders.paid_at`, el disparador que lo llena al registrar un pago
y `fn_collect_order` (cobra un pedido ya comandado).

Con la **venta rápida apagada** el pedido se comanda sin pago ni ticket y pasa por tres etapas en Pedidos en curso:
1. **En producción** → Marcar listo.
2. **A espera de entregar** → Marcar entregado.
3. **Por cobrar** → Cobrar: método de pago (efectivo, transferencia, tarjeta, crédito), descuento, o pago anticipado de la app
   (Rappi / Uber / DiDi: efectivo o "pago anticipado" = a espera de depósito). Al cobrar se genera el ticket y la venta entra
   a la caja abierta en ese momento.
Con la venta rápida encendida todo sigue igual (cobra, entrega y abre el ticket).
El **Modo cocina** solo muestra las comandas en producción. Los pedidos sin cobrar aparecen en Ventas como "Sin cobrar".

---

## Plataformas 1.0

**Migración `020_plataformas_1_0.sql`** (después de la 019): estado `nuevo` en `orders`, `orders.accepted_at`,
`product_variants.paused`, `combos.paused`, `ingredients.out_of_stock` y `fn_create_order` actualizada para aceptar `nuevo`.

La pantalla **Plataformas** (`/plataformas`) concentra tres pestañas:
- **Pedidos:** tablero solo de Uber Eats / DiDi Food / Rappi. Botones "+ app" abren la terminal con esa app elegida.
  Flujo: Nuevo (alerta con sonido; "Aceptar y preparar") → En producción (timers de cocina) → Listo para repartidor →
  Entregado al repartidor → Por cobrar. Cancelar pide motivo. Control de tiempos: sin aceptar > 3 min, en producción > 20 min,
  esperando repartidor > 10 min se marcan en ámbar/rojo. Abajo, lo completado y cancelado del día (con motivo).
- **Menú y disponibilidad:** precio directo y por app de cada tamaño, pausar tamaños y combos, precio de combos y de apps,
  insumos agotados (pausan los platillos que los usan) y precio de salsa / dip extra. Lista copiable de lo pausado para
  pausarlo a mano en las apps.
- **Cuentas por cobrar:** lo que antes era la pantalla Plataformas.

En la terminal los platillos pausados o agotados se ven como "Pausado" / "Agotado: insumo" y no se pueden vender.
El Modo cocina muestra los pedidos nuevos por aceptar y los que están en producción.

Limitación: no hay conexión automática con Uber Eats, DiDi Food ni Rappi (sus APIs son para socios de integración).
Los pedidos se capturan desde la tablet de cada app y la disponibilidad se pausa a mano en cada una.

---

## Plataformas: confirmación manual y funciones apagadas

**Migración `021_plataformas_confirmacion.sql`** (después de la 020): `ingredients.suggestion_ignored`,
`product_variants.paused_reason` y tres interruptores en `app_settings` (`feat_plat_board`, `feat_plat_alerts`, `feat_plat_menu`),
todos en `off`.

- Las funciones nuevas de Plataformas empiezan **apagadas** y se encienden en Plataformas → Funciones. Apagadas, el POS se comporta como antes
  (los pedidos de apps entran directo a producción y todo el menú se vende normal).
- Un insumo agotado **no pausa nada solo**: genera un aviso con Apagar / Ignorar. Al volver el insumo, aviso para Reactivar / Ignorar.
- El POS no está conectado a Uber Eats, DiDi Food ni Rappi: pausar solo bloquea la venta en el POS; la pausa en las apps es manual.

---

## Importar pedidos de Uber Eats / DiDi Food / Rappi

**Migración `022_importar_pedidos_apps.sql`** (después de la 021): tabla `platform_aliases`.
**Dependencia nueva:** `tesseract.js` (OCR en el navegador); correr `npm install`.

Plataformas → **Importar pedidos**: se pega el texto de un pedido (Ctrl+A, Ctrl+C en la app; Ctrl+V aquí) o se pega / elige una captura
(el OCR lee cada panel por separado y ampliado). `lib/platformOrderParser.ts` interpreta el texto con el menú del POS: reconoce
cantidades, platillos, salsas y dips, el código del pedido, el cliente y la fecha. Arma un borrador editable (con marcas verde / ámbar /
rojo según qué tan seguro está) que se guarda como venta entregada (a espera de pago de la app o efectivo) o como comanda, siempre con
los precios de lista del POS. Los nombres que cada app usa (p. ej. DiDi "Personales 250gr" = Boneless Personal) se aprenden la primera
vez que se confirman y se guardan en `platform_aliases`. Avisa si el código ya existe y si el subtotal de la app no coincide con el del POS.
