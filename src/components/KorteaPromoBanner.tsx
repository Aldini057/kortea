import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, MessageCircle } from 'lucide-react';

export interface KorteaPromoBannerProps {
  variant: 'panel' | 'public';
  onCtaClick?: () => void;
}

const KORTEA_PROMO_SLIDES = [
  {
    id: 'pro',
    badge: 'KORTEA PRO · $150 MXN/MES',
    title: 'Sube a Kortea Pro ($150 MXN/mes)',
    body: 'Sillas ilimitadas, tienda de productos, combos automáticos, galería de fotos sin anuncios y corte de caja por barbero',
    cta: 'Ver Plan Pro',
    icon: 'pro' as const
  },
  {
    id: 'whatsapp',
    badge: 'BOT DE WHATSAPP KORTEA · 24/7',
    title: 'Bot de WhatsApp Kortea',
    body: "Tus clientes agendan 24/7 directo en WhatsApp conectado a tu disponibilidad real — sin contestar '¿a qué hora tienes?' todo el día",
    cta: 'Quiero el Bot',
    icon: 'whatsapp' as const
  }
];

export function KorteaPromoBanner({ variant, onCtaClick }: KorteaPromoBannerProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [timerReset, setTimerReset] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % KORTEA_PROMO_SLIDES.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [timerReset]);

  const activeIdx = slideIdx % KORTEA_PROMO_SLIDES.length;
  const slide = KORTEA_PROMO_SLIDES[activeIdx];
  const isPanel = variant === 'panel';

  return (
    <div
      role="region"
      aria-label="Beneficios de Kortea para barberías"
      onClick={() => {
        setSlideIdx((prev) => (prev + 1) % KORTEA_PROMO_SLIDES.length);
        setTimerReset((n) => n + 1);
      }}
      className="rounded-2xl bg-[#141417] border border-white/[0.08] hover:border-white/20 p-4 sm:p-5 transition cursor-pointer select-none space-y-3"
    >
      <div
        key={slide.id}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/[0.08] text-[#FAFAFA] flex items-center justify-center shrink-0">
            {slide.icon === 'pro' ? (
              <Crown className="w-4 h-4" />
            ) : (
              <MessageCircle className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-500">
              {slide.badge}
            </div>
            <div className="text-sm font-semibold text-[#FAFAFA] leading-snug">
              {slide.title}
            </div>
            <p className="text-xs text-neutral-400 leading-relaxed">{slide.body}</p>
          </div>
        </div>
        <Link
          to={isPanel ? '/panel/ajustes' : '/registro'}
          state={isPanel ? { settingsTab: 'TEAM' } : undefined}
          onClick={(e) => {
            e.stopPropagation();
            onCtaClick?.();
          }}
          className="inline-flex items-center justify-center rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] px-4 py-2 text-xs font-semibold shrink-0 transition whitespace-nowrap self-start sm:self-center"
        >
          {slide.cta} →
        </Link>
      </div>
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
        <span className="text-[10px] text-neutral-500">
          {isPanel
            ? 'Beneficios Kortea · Se oculta en Plan Pro'
            : '¿Tienes barbería? Haz clic para ver más'}
        </span>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-neutral-500 tabular-nums">
            {activeIdx + 1}/{KORTEA_PROMO_SLIDES.length}
          </span>
          <div className="flex items-center" role="tablist" aria-label="Mensajes de Kortea">
            {KORTEA_PROMO_SLIDES.map((item, idx) => {
              const active = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Ver mensaje ${idx + 1}: ${item.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSlideIdx(idx);
                    setTimerReset((n) => n + 1);
                  }}
                  className="p-1.5 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/50 rounded-full"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all ${
                      active ? 'w-5 bg-white' : 'w-1.5 bg-white/30 hover:bg-white/60'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
