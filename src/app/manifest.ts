import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Nou Name · Punto de venta',
    short_name: 'Nou Name',
    description: 'Punto de venta de Nou Name',
    start_url: '/terminal',
    scope: '/',
    display: 'standalone', // se abre sin la barra del navegador
    orientation: 'any',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
