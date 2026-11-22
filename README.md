# Nou Name · Punto de venta

POS para alitas y boneless (Next.js + Supabase, instalable como app en el celular).

## 1. Base de datos (Supabase)

1. Crea un proyecto en https://supabase.com
2. En **SQL Editor** corre estos archivos **en este orden** (copia y pega cada uno):
   1. `supabase/migrations/001_schema.sql`
   2. `supabase/migrations/002_combos_salsas.sql`
   3. `supabase/migrations/003_caja_compras.sql`
   4. `supabase/migrations/004_venta_rapida.sql`
   5. `supabase/migrations/005_clientes_credito.sql`
   6. `supabase/migrations/006_cancelacion_auditable.sql`
   7. `supabase/seed.sql`  (menú, salsas, bebidas, combo, insumos y recetas)
3. **Authentication → Users → Add user**: crea tu usuario (correo y contraseña, marca "Auto confirm user").
4. **Authentication → Sign In / Providers**: apaga **"Allow new users to sign up"**.

## 2. Correrlo en tu computadora

```bash
npm install
cp .env.local.example .env.local     # en Windows: copy .env.local.example .env.local
# edita .env.local con tu URL y tu anon key (Supabase → Project Settings → API)
npm run build                        # revisa que compile sin errores
npm run dev                          # abre http://localhost:3000
```

Necesitas Node.js 20 o más nuevo (https://nodejs.org).

## 3. Publicarlo en internet

Sube la carpeta a un repositorio privado de GitHub y conéctalo a Netlify
(`Add new site → Import an existing project`). Agrega las variables
`NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` antes de desplegar.
Nota: el plan gratuito de Vercel no permite uso comercial; Netlify sí.

## Pantallas

`/terminal` ventas · `/pedidos` en curso · `/ventas` historial y cancelaciones · `/clientes` crédito y abonos · `/caja` apertura y cierre ·
`/inventario` stock, merma y conteo · `/compras-gastos` · `/reportes`
