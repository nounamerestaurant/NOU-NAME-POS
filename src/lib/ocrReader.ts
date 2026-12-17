/**
 * Lee el texto de una captura de pantalla con OCR (tesseract.js), en el propio navegador: gratis y sin enviar la imagen a ningún servicio.
 * Las capturas de la computadora traen el pedido en un panel (Uber a la izquierda, DiDi a la derecha), así que se lee cada panel por
 * separado y ampliado; eso lee mucho mejor que la pantalla completa. La primera vez descarga el idioma (unos MB).
 */
export async function ocrImage(file: Blob, enough: (texts: string[]) => boolean, onProgress?: (msg: string) => void): Promise<string[]> {
  const { createWorker } = await import('tesseract.js');
  onProgress?.('Preparando el lector (la primera vez descarga el idioma, puede tardar)…');
  const worker = await createWorker('spa');
  const texts: string[] = [];
  try {
    const bm = await createImageBitmap(file);
    const landscape = bm.width >= bm.height;
    // [x0, y0, x1, y1] en proporción de la imagen
    const regions: number[][] = landscape ? [[0.1, 0.05, 0.64, 0.98], [0.48, 0.05, 0.98, 0.98], [0, 0, 1, 1]] : [[0, 0, 1, 1]];
    for (let i = 0; i < regions.length; i++) {
      onProgress?.(`Leyendo la imagen (${i + 1} de ${regions.length})…`);
      const [x0, y0, x1, y1] = regions[i];
      const sx = Math.round(bm.width * x0);
      const sy = Math.round(bm.height * y0);
      const sw = Math.round(bm.width * (x1 - x0));
      const sh = Math.round(bm.height * (y1 - y0));
      const k = Math.min(2.5, 3500 / Math.max(sw, sh)); // ampliar, sin pasarse de tamaño
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(sw * k);
      canvas.height = Math.round(sh * k);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bm, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      const { data } = await worker.recognize(canvas);
      texts.push(data.text);
      if (enough(texts)) break;
    }
    bm.close?.();
  } finally {
    await worker.terminate();
  }
  return texts;
}
