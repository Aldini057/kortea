import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Scissors, ArrowRight } from 'lucide-react';
import { DEMO_SHOPS, type DemoShopProfile } from '../data/demoShops.js';

function getPlanBadgeClass(planTier: DemoShopProfile['shop']['planTier']): string {
  if (planTier === 'PRO') {
    return 'bg-[#FFFFFF] text-[#0B0B0D] font-bold';
  }
  if (planTier === 'BASIC') {
    return 'bg-white/10 text-white border border-white/15 font-semibold';
  }
  return 'bg-white/[0.05] text-neutral-300 border border-white/[0.08] font-medium';
}

export function DemosPage() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Kortea · Demos';

    const existing = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    let createdMeta: HTMLMetaElement | null = null;
    const prevContent = existing?.getAttribute('content') ?? null;

    if (existing) {
      existing.setAttribute('content', 'noindex, nofollow');
    } else {
      createdMeta = document.createElement('meta');
      createdMeta.setAttribute('name', 'robots');
      createdMeta.setAttribute('content', 'noindex, nofollow');
      document.head.appendChild(createdMeta);
    }

    return () => {
      document.title = prevTitle;
      if (existing) {
        if (prevContent === null) existing.removeAttribute('content');
        else existing.setAttribute('content', prevContent);
      } else if (createdMeta && createdMeta.parentNode) {
        createdMeta.parentNode.removeChild(createdMeta);
      }
    };
  }, []);

  return (
    <div
      className="max-w-5xl mx-auto space-y-8 pb-12 text-white antialiased"
      style={{ fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" }}
    >
      <header className="space-y-3 pt-2">
        <span className="inline-flex items-center gap-2 rounded-full bg-[#141417] border border-white/[0.08] px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-neutral-300">
          <span className="w-1.5 h-1.5 rounded-full bg-white/70" />
          Vista privada · Demos
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
          Ejemplos en vivo de Kortea
        </h1>
        <p className="text-sm sm:text-base text-neutral-400 max-w-2xl leading-relaxed">
          Páginas de muestra interactivas para mostrar cómo luce una barbería en cada plan y nivel
          de configuración dentro de Kortea.
        </p>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {DEMO_SHOPS.map((demo) => {
          const { shop } = demo;
          return (
            <article
              key={shop.slug}
              className="rounded-2xl bg-[#141417] border border-white/[0.08] overflow-hidden flex flex-col justify-between transition hover:border-white/20"
            >
              <div>
                <div className="relative h-44 w-full bg-[#0B0B0D] border-b border-white/[0.08] overflow-hidden">
                  {shop.coverUrl ? (
                    <>
                      <img
                        src={shop.coverUrl}
                        alt={`Portada de ${demo.cardTitle}`}
                        loading="lazy"
                        className="w-full h-full object-cover object-center"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141417]/80 via-transparent to-transparent"
                      />
                    </>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-neutral-500">
                      <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
                        <Scissors className="w-4 h-4 text-neutral-400" />
                      </div>
                      <span className="text-xs font-medium text-neutral-500">
                        Sin portada ni fotos
                      </span>
                    </div>
                  )}
                </div>

                <div className="p-5 space-y-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] uppercase tracking-wider ${getPlanBadgeClass(
                        shop.planTier
                      )}`}
                    >
                      {demo.planLabel}
                    </span>
                    {shop.isVerified ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/[0.08] px-2.5 py-0.5 text-[10px] font-medium text-neutral-200">
                        <CheckCircle2 className="w-3 h-3 text-white/80" />
                        Verificado
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-[#0B0B0D] border border-white/[0.08] px-2.5 py-0.5 text-[10px] font-medium text-neutral-500">
                        Sin verificar
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold tracking-tight text-white">
                      {demo.cardTitle}
                    </h2>
                    <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed">
                      {demo.cardSummary}
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-5 pb-5 pt-1">
                <Link
                  to={`/demos/${shop.slug}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] px-5 py-2.5 text-sm font-semibold tracking-tight transition"
                >
                  Ver demo
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
