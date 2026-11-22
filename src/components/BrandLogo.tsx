// Logotipo de Nou Name. El archivo vive en /public/logo.png (se sirve como /logo.png).
// Medidas reales de la imagen: 600 × 574 px.
type Props = { className?: string };

export default function BrandLogo({ className = 'h-10 w-auto' }: Props) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/logo.png" alt="Nou Name" width={600} height={574} className={className} />
  );
}
