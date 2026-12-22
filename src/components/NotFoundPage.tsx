import { Link } from 'react-router-dom';

interface NotFoundPageProps {
  title?: string;
  description?: string;
}

export function NotFoundPage({
  title = 'Página no encontrada',
  description = 'El enlace que abriste no existe o ya no está disponible.'
}: NotFoundPageProps) {
  return (
    <div className="max-w-md mx-auto mt-10 bg-[#141417] border border-white/[0.08] rounded-2xl p-8 sm:p-10 text-center space-y-4">
      <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9A9AA3]">404</div>
      <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">{title}</h1>
      <p className="text-sm text-[#9A9AA3] leading-relaxed">{description}</p>
      <div className="pt-1">
        <Link
          to="/"
          className="inline-flex items-center justify-center px-6 py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition"
        >
          Volver a Explorar
        </Link>
      </div>
    </div>
  );
}
