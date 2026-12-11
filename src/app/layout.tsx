import type { Metadata, Viewport } from 'next';
import { Schibsted_Grotesk } from 'next/font/google';
import './globals.css';
import ViewMode from '@/components/ViewMode';

const grotesk = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-grotesk' });

export const metadata: Metadata = {
  title: 'Nou Name · POS',
  description: 'Punto de venta de Nou Name',
  applicationName: 'Nou Name',
  // iPhone: nombre bajo el ícono y apertura como app
  appleWebApp: { capable: true, title: 'Nou Name', statusBarStyle: 'black' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#000000',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-MX" className={grotesk.variable} suppressHydrationWarning>
      <head>
        {/* Aplica la vista elegida (celular / escritorio) antes de pintar, para evitar saltos */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var h=document.documentElement;try{var m=localStorage.getItem('viewMode')||'auto';var d=m==='desktop'||(m==='auto'&&screen.width>=1024&&innerWidth>=1024);h.classList.add(d?'view-desktop':'view-mobile');if(m==='mobile'&&screen.width>=1024)h.classList.add('view-narrow')}catch(e){h.classList.add('view-mobile')}})()`,
          }}
        />
      </head>
      <body>
        <ViewMode />
        {children}
      </body>
    </html>
  );
}
