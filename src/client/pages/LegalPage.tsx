import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Scale, Mail } from 'lucide-react';

export function LegalPage({ type }: { type: 'terms' | 'privacy' }) {
  const isPrivacy = type === 'privacy';

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-12">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#c3baad] hover:text-[#F5F2ED] bg-[#1B1916] border border-[#504d46] px-3 py-1.5 rounded-lg transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Volver al inicio
        </Link>
        <div className="flex items-center gap-2 text-xs">
          <Link
            to="/terminos"
            className={`px-3 py-1.5 rounded-lg font-medium border transition ${
              !isPrivacy
                ? 'bg-[#694a37] text-[#F5F2ED] border-[#694a37]'
                : 'bg-[#1B1916] text-[#c3baad] border-[#504d46] hover:text-[#F5F2ED] hover:border-[#c3baad]'
            }`}
          >
            Términos y Condiciones
          </Link>
          <Link
            to="/privacidad"
            className={`px-3 py-1.5 rounded-lg font-medium border transition ${
              isPrivacy
                ? 'bg-[#694a37] text-[#F5F2ED] border-[#694a37]'
                : 'bg-[#1B1916] text-[#c3baad] border-[#504d46] hover:text-[#F5F2ED] hover:border-[#c3baad]'
            }`}
          >
            Aviso de Privacidad
          </Link>
        </div>
      </div>

      <article className="bg-[#1B1916] border border-[#504d46] rounded-2xl shadow-sm overflow-hidden">
        <header className="bg-[#484036] text-[#F5F2ED] px-6 py-6 border-b border-[#504d46]">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#c3baad] mb-2">
            {isPrivacy ? <ShieldCheck className="w-4 h-4" /> : <Scale className="w-4 h-4" />}
            {isPrivacy ? 'LFPDPPP — México' : 'Marco Legal — Kortea ZMG'}
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F5F2ED]">
            {isPrivacy ? 'Aviso de Privacidad Integral' : 'Términos y Condiciones de Uso'}
          </h1>
          <p className="text-xs text-[#c3baad] mt-2">
            Última actualización: diciembre 2026 • Zona Metropolitana de Guadalajara, Jalisco, México.
          </p>
        </header>

        <div className="p-6 sm:p-8 space-y-6 text-sm text-[#c3baad] leading-relaxed">
          {isPrivacy ? (
            <>
              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  1. Identidad del Responsable
                </h2>
                <p>
                  <strong className="text-[#F5F2ED]">Kortea</strong> (en lo sucesivo, “la Plataforma”), operada en la Zona
                  Metropolitana de Guadalajara, Jalisco, México, con domicilio digital en{' '}
                  <span className="font-medium text-[#F5F2ED]">https://kortea.adgg.uk</span>, es
                  responsable del tratamiento legítimo, controlado e informado de los datos personales
                  recabados conforme a la Ley Federal de Protección de Datos Personales en Posesión
                  de los Particulares (LFPDPPP).
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  2. Datos Personales que Recabamos
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong className="text-[#F5F2ED]">Clientes:</strong> nombre o alias, correo electrónico y número telefónico
                    a 10 dígitos para identificar citas, emitir alertas y acreditar puntos de lealtad.
                  </li>
                  <li>
                    <strong className="text-[#F5F2ED]">Dueños de barberías y estéticas:</strong> nombre comercial, dirección,
                    municipio y colonia, enlace de Google Maps, coordenadas aproximadas (si las
                    proporcionas o autorizas con GPS), teléfono de WhatsApp y correo de acceso.
                  </li>
                  <li>
                    <strong className="text-[#F5F2ED]">Datos técnicos mínimos:</strong> suscripciones opcionales Web Push (llaves
                    criptográficas del navegador) y chat ID de Telegram cuando el dueño vincula su
                    bot de forma voluntaria.
                  </li>
                </ul>
                <p className="text-xs text-[#c3baad]/80">
                  Kortea no almacena datos bancarios ni números de tarjeta. La ubicación GPS del cliente
                  en el buscador “Cerca de mí” se procesa únicamente para ordenar resultados por distancia
                  y no se almacena en el servidor.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  3. Finalidades del Tratamiento
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>Gestionar reservas, confirmaciones, contrapropuestas de horario y cancelaciones.</li>
                  <li>Mostrar barberías y estéticas cercanas en el directorio público de la ZMG.</li>
                  <li>Enviar notificaciones autorizadas por Web Push o Telegram cuando una cita cambia.</li>
                  <li>Calcular visitas completadas y tarjetas de lealtad dentro de cada negocio.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  4. Derechos ARCO y Contacto
                </h2>
                <p>
                  Puedes ejercer tus derechos de <strong className="text-[#F5F2ED]">Acceso, Rectificación, Cancelación u
                  Oposición (ARCO)</strong> o revocar tu consentimiento escribiendo a{' '}
                  <a
                    href="mailto:soporte@kortea.adgg.uk"
                    className="inline-flex items-center gap-1 font-semibold text-[#F5F2ED] hover:text-[#c3baad] underline"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    soporte@kortea.adgg.uk
                  </a>
                  . Atenderemos tu solicitud en un plazo máximo de 15 días hábiles.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  1. Naturaleza del Servicio e Intermediación Digital
                </h2>
                <p>
                  <strong className="text-[#F5F2ED]">Kortea</strong> es una plataforma tecnológica de agenda, punto de venta
                  básico, control de caja, catálogo y directorio para barberías y estéticas de
                  Guadalajara, Zapopan, Tlaquepaque, Tonalá y Tlajomulco. Cada establecimiento es
                  independiente y único responsable de la calidad, higiene, puntualidad, precios y
                  productos entregados al cliente.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  2. Cuentas, Citas y Puntualidad
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    Los clientes son responsables de proporcionar un teléfono real y asistir en el
                    horario confirmado o responder oportunamente a las contrapropuestas del local.
                  </li>
                  <li>
                    Los negocios pueden marcar inasistencias (<em>No Show</em>) o rechazar solicitudes
                    cuando su capacidad operativa esté llena.
                  </li>
                  <li>
                    Los pagos por servicios o productos se liquidan directamente en el establecimiento
                    (efectivo, transferencia o terminal propia del negocio).
                  </li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  3. Planes Gratis, Básico y Pro / Activaciones
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong className="text-[#F5F2ED]">Plan Gratis ($0 MXN/mes):</strong> permanente para 1 barbero/silla,
                    presencia en el buscador ZMG, código QR espejo, Caja del Día (PDF y WhatsApp),
                    Bot de Telegram y 1 banner patrocinado discreto.
                  </li>
                  <li>
                    <strong className="text-[#F5F2ED]">Plan Básico ($50 MXN/mes o $135 MXN trimestral):</strong> hasta 2
                    barberos/sillas con acceso <code className="text-[#F5F2ED]">/silla</code>, vitrina <em>Mi Tienda</em> (hasta
                    5 productos apartables y en Caja), historial semanal de Caja (7 días) y cero
                    anuncios.
                  </li>
                  <li>
                    <strong className="text-[#F5F2ED]">Plan Pro ($150 MXN/mes o $400 MXN trimestral):</strong> sillas y
                    productos ilimitados, comisiones por barbero, control automático de inventario,
                    promociones/combos, detector <em>No-Show</em>, Caja mensual/anual con
                    exportación CSV, insignia <em>Verificado</em> y cero anuncios.
                  </li>
                </ul>
                <p>
                  Las activaciones se liquidan vía <strong className="text-[#F5F2ED]">SPEI</strong> sin plazos forzosos ni
                  renovación automática oculta. Si un plan de pago vence y no se renueva tras{' '}
                  <strong className="text-[#F5F2ED]">3 días naturales de gracia</strong>, aplica un <em>Graceful Downgrade</em>{' '}
                  automático al Plan Gratis <strong className="text-[#F5F2ED]">sin borrar datos, clientes ni historial</strong>.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#F5F2ED]">
                  4. Propiedad Intelectual y Soporte
                </h2>
                <p>
                  El código, marca, diseño e instructivos de Kortea pertenecen a sus titulares. El
                  contenido cargado por cada negocio (logotipos, banners, precios y fotografías de
                  productos) es responsabilidad del propietario de la cuenta. Dudas o reportes a{' '}
                  <a
                    href="mailto:soporte@kortea.adgg.uk"
                    className="inline-flex items-center gap-1 font-semibold text-[#F5F2ED] hover:text-[#c3baad] underline"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    soporte@kortea.adgg.uk
                  </a>
                  .
                </p>
              </section>
            </>
          )}
        </div>
      </article>
    </div>
  );
}
