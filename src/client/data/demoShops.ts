import { formatTime12 } from '../api.js';
import { haversineDistanceKm } from '../../shared/geo.js';

export type DemoVariantBadge =
  | 'Pro · Verificado'
  | 'Básico · Verificado'
  | 'Gratis · Verificado'
  | 'Sin verificar'
  | 'Sin fotos';

export interface DemoShopDetail {
  id: string;
  slug: string;
  name: string;
  category: string;
  planTier: 'PRO' | 'BASIC' | 'FREE';
  isVerified: boolean;
  isClaimed: boolean;
  municipality: string;
  neighborhood: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  mapsUrl: string | null;
  phoneWhatsapp: string;
  description: string | null;
  isClosedRestOfToday: boolean;
  closedTodayOverride: string | null;
  coverUrl: string | null;
  galleryUrls: string[];
  logoUrl: string | null;
  instagramUrl: string | null;
  tiktokUrl: string | null;
}

export interface DemoServiceItem {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  priceMxn: number;
}

export interface DemoProductItem {
  id: string;
  name: string;
  category: string;
  description: string | null;
  imageUrl: string | null;
  priceMxn: number;
  trackInventory: boolean;
  stockQty: number | null;
  outOfStock: boolean;
}

export interface DemoPromotionItem {
  id: string;
  title: string;
  description: string | null;
  serviceId: string;
  serviceName: string;
  serviceDuration: number;
  includedProductId: string | null;
  includedProductName: string | null;
  includedProductOutOfStock: boolean;
  regularPriceMxn: number;
  promoPriceMxn: number;
  validDays: number[] | null;
  validUntil: string | null;
}

export interface DemoStaffItem {
  id: string;
  displayName: string;
}

export interface DemoScheduleItem {
  day_of_week: number;
  open_time: string;
  close_time: string;
  break_start: string | null;
  break_end: string | null;
  is_closed: boolean;
}

export interface DemoSlotItem {
  startTime: string;
  endTime: string;
  label: string;
}

export interface DemoShopProfile {
  cardTitle: string;
  planLabel: 'Plan Pro' | 'Plan Básico' | 'Plan Gratis';
  variantBadge: DemoVariantBadge;
  cardSummary: string;
  shop: DemoShopDetail;
  services: DemoServiceItem[];
  products: DemoProductItem[];
  promotions: DemoPromotionItem[];
  staff: DemoStaffItem[];
  schedules: DemoScheduleItem[];
}

export interface DemoCatalogFilters {
  q: string;
  municipality: string;
  neighborhood: string;
  category: string;
  openToday: boolean;
  openSunday: boolean;
  hasStore: boolean;
  hasPromos: boolean;
  userCoords: { lat: number; lng: number } | null;
}

export interface DemoCatalogCardItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  planTier: string;
  isVerified: boolean;
  municipality: string;
  neighborhood: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  distanceKm: number | null;
  logoUrl: string | null;
  galleryUrls: string[];
  minPriceMxn: number;
  slotsToday: number;
  closedReason: string;
  todayHours: string | null;
  demoBadge: DemoVariantBadge;
}

export const DEMO_SCHEDULES: DemoScheduleItem[] = [
  {
    day_of_week: 1,
    open_time: '10:00',
    close_time: '20:00',
    break_start: '14:00',
    break_end: '15:00',
    is_closed: false
  },
  {
    day_of_week: 2,
    open_time: '10:00',
    close_time: '20:00',
    break_start: '14:00',
    break_end: '15:00',
    is_closed: false
  },
  {
    day_of_week: 3,
    open_time: '10:00',
    close_time: '20:00',
    break_start: '14:00',
    break_end: '15:00',
    is_closed: false
  },
  {
    day_of_week: 4,
    open_time: '10:00',
    close_time: '20:00',
    break_start: '14:00',
    break_end: '15:00',
    is_closed: false
  },
  {
    day_of_week: 5,
    open_time: '10:00',
    close_time: '20:00',
    break_start: '14:00',
    break_end: '15:00',
    is_closed: false
  },
  {
    day_of_week: 6,
    open_time: '09:00',
    close_time: '18:00',
    break_start: null,
    break_end: null,
    is_closed: false
  },
  {
    day_of_week: 0,
    open_time: '10:00',
    close_time: '15:00',
    break_start: null,
    break_end: null,
    is_closed: true
  }
];

export const DEMO_SHOPS: DemoShopProfile[] = [
  {
    cardTitle: 'Demo 1',
    planLabel: 'Plan Pro',
    variantBadge: 'Pro · Verificado',
    cardSummary: 'Galería de 4 fotos, 3 barberos, promo activa, tienda y redes.',
    shop: {
      id: 'demo-shop-1',
      slug: 'demo-1',
      name: 'Demo 1 · Plan Pro',
      category: 'BARBERSHOP',
      planTier: 'PRO',
      isVerified: true,
      isClaimed: true,
      municipality: 'Guadalajara',
      neighborhood: 'Providencia',
      addressLine: 'Av. Rubén Darío 1120',
      latitude: 20.6996,
      longitude: -103.3852,
      mapsUrl: 'https://maps.google.com/?q=Providencia+Guadalajara',
      phoneWhatsapp: '3310002026',
      description:
        'Ejemplo completo en Plan Pro: portada editorial, galería de trabajos, 3 sillas, combo activo, tienda con inventario y enlaces directos.',
      isClosedRestOfToday: false,
      closedTodayOverride: null,
      coverUrl: '/demos/portada-pro.jpg',
      galleryUrls: [
        '/demos/galeria-fade.jpg',
        '/demos/galeria-barba.jpg',
        '/demos/portada-pro.jpg',
        '/demos/portada-basico.jpg'
      ],
      logoUrl: null,
      instagramUrl: 'https://instagram.com/kortea.demo',
      tiktokUrl: 'https://tiktok.com/@kortea.demo'
    },
    services: [
      {
        id: 'demo1-svc-1',
        name: 'Corte Fade / Degradado',
        description: 'Degradado limpio a máquina y tijera con lavado y styling mate.',
        durationMin: 40,
        priceMxn: 250
      },
      {
        id: 'demo1-svc-2',
        name: 'Corte + Barba Completo',
        description: 'Corte personalizado, toalla caliente, perfilado con navaja y bálsamo.',
        durationMin: 60,
        priceMxn: 380
      },
      {
        id: 'demo1-svc-3',
        name: 'Perfilado y Ritual de Barba',
        description: 'Diseño con navaja libre, vapor, aceite aromático y toalla fría.',
        durationMin: 30,
        priceMxn: 190
      },
      {
        id: 'demo1-svc-4',
        name: 'Corte Clásico a Tijera',
        description: 'Acabado natural estructurado a tijera con peinado profesional.',
        durationMin: 45,
        priceMxn: 260
      }
    ],
    products: [
      {
        id: 'demo1-prod-1',
        name: 'Pomada Mate',
        category: 'STYLING',
        description: 'Fijación media-alta sin brillo ni residuos. Ideal para texturas y fade.',
        imageUrl: '/demos/producto-pomada.jpg',
        priceMxn: 220,
        trackInventory: true,
        stockQty: 14,
        outOfStock: false
      },
      {
        id: 'demo1-prod-2',
        name: 'Aceite para Barba',
        category: 'BEARD',
        description: 'Mezcla ligera de argán y jojoba que suaviza e hidrata sin engrasar.',
        imageUrl: '/demos/producto-aceite.jpg',
        priceMxn: 260,
        trackInventory: true,
        stockQty: 9,
        outOfStock: false
      },
      {
        id: 'demo1-prod-3',
        name: 'Bálsamo + Peine',
        category: 'BEARD',
        description: 'Kit de lata negra con bálsamo moldeador y peine de madera antiestático.',
        imageUrl: '/demos/producto-balsamo.jpg',
        priceMxn: 310,
        trackInventory: true,
        stockQty: 7,
        outOfStock: false
      }
    ],
    promotions: [
      {
        id: 'demo1-promo-1',
        title: 'Combo Corte + Pomada Mate',
        description: 'Incluye Corte Fade / Degradado y un frasco de Pomada Mate para llevar.',
        serviceId: 'demo1-svc-1',
        serviceName: 'Corte Fade / Degradado',
        serviceDuration: 40,
        includedProductId: 'demo1-prod-1',
        includedProductName: 'Pomada Mate',
        includedProductOutOfStock: false,
        regularPriceMxn: 470,
        promoPriceMxn: 410,
        validDays: null,
        validUntil: null
      }
    ],
    staff: [
      { id: 'demo1-stf-1', displayName: 'Mateo Ríos' },
      { id: 'demo1-stf-2', displayName: 'Diego Navarro' },
      { id: 'demo1-stf-3', displayName: 'Emiliano Cruz' }
    ],
    schedules: DEMO_SCHEDULES
  },
  {
    cardTitle: 'Demo 2',
    planLabel: 'Plan Básico',
    variantBadge: 'Básico · Verificado',
    cardSummary: 'Galería de 2 fotos, 2 barberos y 3 servicios, sin tienda ni promos.',
    shop: {
      id: 'demo-shop-2',
      slug: 'demo-2',
      name: 'Demo 2 · Plan Básico',
      category: 'BARBERSHOP',
      planTier: 'BASIC',
      isVerified: true,
      isClaimed: true,
      municipality: 'Guadalajara',
      neighborhood: 'Minerva / Chapalita',
      addressLine: 'Av. Guadalupe 1450',
      latitude: 20.6656,
      longitude: -103.4005,
      mapsUrl: 'https://maps.google.com/?q=Chapalita+Guadalajara',
      phoneWhatsapp: '3310002027',
      description:
        'Ejemplo en Plan Básico: portada limpia, galería breve de trabajos, 2 barberos disponibles y agenda directa sin tienda.',
      isClosedRestOfToday: false,
      closedTodayOverride: null,
      coverUrl: '/demos/portada-basico.jpg',
      galleryUrls: ['/demos/galeria-fade.jpg', '/demos/galeria-barba.jpg'],
      logoUrl: null,
      instagramUrl: null,
      tiktokUrl: null
    },
    services: [
      {
        id: 'demo2-svc-1',
        name: 'Corte Fade / Degradado',
        description: 'Fade bajo, medio o alto con terminación a navaja.',
        durationMin: 40,
        priceMxn: 220
      },
      {
        id: 'demo2-svc-2',
        name: 'Corte + Barba',
        description: 'Servicio integral de corte y alineado de barba con toalla tibia.',
        durationMin: 55,
        priceMxn: 330
      },
      {
        id: 'demo2-svc-3',
        name: 'Perfilado de Barba',
        description: 'Recorte, simetría y delineado preciso con navaja.',
        durationMin: 25,
        priceMxn: 160
      }
    ],
    products: [],
    promotions: [],
    staff: [
      { id: 'demo2-stf-1', displayName: 'Carlos Méndez' },
      { id: 'demo2-stf-2', displayName: 'Luis Herrera' }
    ],
    schedules: DEMO_SCHEDULES
  },
  {
    cardTitle: 'Demo 3',
    planLabel: 'Plan Gratis',
    variantBadge: 'Gratis · Verificado',
    cardSummary: 'Portada única, 1 barbero y 3 servicios con insignia Verificado.',
    shop: {
      id: 'demo-shop-3',
      slug: 'demo-3',
      name: 'Demo 3 · Plan Gratis',
      category: 'BARBERSHOP',
      planTier: 'FREE',
      isVerified: true,
      isClaimed: true,
      municipality: 'Guadalajara',
      neighborhood: 'Chapultepec / Americana',
      addressLine: 'Calle Libertad 1780',
      latitude: 20.6736,
      longitude: -103.3698,
      mapsUrl: null,
      phoneWhatsapp: '3310002028',
      description:
        'Ejemplo en Plan Gratis verificado: portada principal, 1 silla activa y reservas en línea esenciales.',
      isClosedRestOfToday: false,
      closedTodayOverride: null,
      coverUrl: '/demos/portada-basico.jpg',
      galleryUrls: [],
      logoUrl: null,
      instagramUrl: null,
      tiktokUrl: null
    },
    services: [
      {
        id: 'demo3-svc-1',
        name: 'Corte Clásico o Fade',
        description: 'Corte tradicional o degradado según tu estilo.',
        durationMin: 40,
        priceMxn: 200
      },
      {
        id: 'demo3-svc-2',
        name: 'Corte + Barba',
        description: 'Corte completo y arreglo de barba en una sola visita.',
        durationMin: 55,
        priceMxn: 300
      },
      {
        id: 'demo3-svc-3',
        name: 'Arreglo de Barba',
        description: 'Alineado, rebajado y perfilado rápido.',
        durationMin: 25,
        priceMxn: 140
      }
    ],
    products: [],
    promotions: [],
    staff: [{ id: 'demo3-stf-1', displayName: 'Javier Morales' }],
    schedules: DEMO_SCHEDULES
  },
  {
    cardTitle: 'Demo 4',
    planLabel: 'Plan Gratis',
    variantBadge: 'Sin verificar',
    cardSummary: 'Portada única, 1 barbero y 3 servicios, sin insignia de verificación.',
    shop: {
      id: 'demo-shop-4',
      slug: 'demo-4',
      name: 'Demo 4 · Sin verificar',
      category: 'BARBERSHOP',
      planTier: 'FREE',
      isVerified: false,
      isClaimed: true,
      municipality: 'Zapopan',
      neighborhood: 'Zapopan Centro / Basílica',
      addressLine: 'Av. Hidalgo 380',
      latitude: 20.7213,
      longitude: -103.3917,
      mapsUrl: null,
      phoneWhatsapp: '3310002029',
      description:
        'Contraste visual de una barbería en Plan Gratis que aún no cuenta con la insignia de verificación.',
      isClosedRestOfToday: false,
      closedTodayOverride: null,
      coverUrl: '/demos/portada-basico.jpg',
      galleryUrls: [],
      logoUrl: null,
      instagramUrl: null,
      tiktokUrl: null
    },
    services: [
      {
        id: 'demo4-svc-1',
        name: 'Corte Clásico o Fade',
        description: 'Corte a máquina o tijera con acabado limpio.',
        durationMin: 40,
        priceMxn: 190
      },
      {
        id: 'demo4-svc-2',
        name: 'Corte + Barba',
        description: 'Combo básico de cabello y barba.',
        durationMin: 55,
        priceMxn: 290
      },
      {
        id: 'demo4-svc-3',
        name: 'Arreglo de Barba',
        description: 'Rebajado y contorno de barba.',
        durationMin: 25,
        priceMxn: 130
      }
    ],
    products: [],
    promotions: [],
    staff: [{ id: 'demo4-stf-1', displayName: 'Andrés Silva' }],
    schedules: DEMO_SCHEDULES
  },
  {
    cardTitle: 'Demo 5',
    planLabel: 'Plan Gratis',
    variantBadge: 'Sin fotos',
    cardSummary: 'Perfil recién creado sin portada ni galería, 1 barbero y 3 servicios.',
    shop: {
      id: 'demo-shop-5',
      slug: 'demo-5',
      name: 'Demo 5 · Perfil mínimo',
      category: 'BARBERSHOP',
      planTier: 'FREE',
      isVerified: false,
      isClaimed: true,
      municipality: 'Guadalajara',
      neighborhood: 'Santa Tere',
      addressLine: 'Calle Juan Álvarez 1640',
      latitude: 20.6845,
      longitude: -103.3688,
      mapsUrl: null,
      phoneWhatsapp: '',
      description: null,
      isClosedRestOfToday: false,
      closedTodayOverride: null,
      coverUrl: null,
      galleryUrls: [],
      logoUrl: null,
      instagramUrl: null,
      tiktokUrl: null
    },
    services: [
      {
        id: 'demo5-svc-1',
        name: 'Corte de Cabello',
        description: null,
        durationMin: 35,
        priceMxn: 180
      },
      {
        id: 'demo5-svc-2',
        name: 'Barba',
        description: null,
        durationMin: 25,
        priceMxn: 120
      },
      {
        id: 'demo5-svc-3',
        name: 'Corte + Barba',
        description: null,
        durationMin: 50,
        priceMxn: 260
      }
    ],
    products: [],
    promotions: [],
    staff: [{ id: 'demo5-stf-1', displayName: 'Barbero titular' }],
    schedules: DEMO_SCHEDULES
  }
];

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatMinutesToHHMM(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function getDemoTodayGdl(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getDemoNowMinutesGdl(): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Mexico_City',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date());
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return (hour === 24 ? 0 : hour) * 60 + minute;
  } catch {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

export function getDemoShopBySlug(slug: string): DemoShopProfile | undefined {
  const normalized = slug.trim().toLowerCase();
  return DEMO_SHOPS.find((item) => item.shop.slug === normalized);
}

export function generateDemoSlots(
  demoSlug: string,
  dateStr: string,
  durationMin: number,
  staffId: string,
  schedules: DemoScheduleItem[],
  todayGdl: string
): { slots: DemoSlotItem[]; closedReason: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const sched = schedules.find((sc) => sc.day_of_week === dow);

  if (!sched || sched.is_closed) {
    return { slots: [], closedReason: 'WEEKLY_CLOSED' };
  }

  const maxDate = addDaysIso(todayGdl, 6);
  if (dateStr < todayGdl || dateStr > maxDate) {
    return { slots: [], closedReason: 'NONE' };
  }

  const openMin = parseTimeToMinutes(sched.open_time);
  const closeMin = parseTimeToMinutes(sched.close_time);
  const breakStart = sched.break_start ? parseTimeToMinutes(sched.break_start) : null;
  const breakEnd = sched.break_end ? parseTimeToMinutes(sched.break_end) : null;
  const safeDuration = Math.max(15, durationMin || 30);
  const minAllowedStart = dateStr === todayGdl ? getDemoNowMinutesGdl() + 30 : -1;

  const candidates: DemoSlotItem[] = [];
  for (let start = openMin; start + safeDuration <= closeMin; start += 30) {
    if (start < minAllowedStart) continue;
    const end = start + safeDuration;
    if (breakStart !== null && breakEnd !== null && start < breakEnd && end > breakStart) {
      continue;
    }
    const startTime = formatMinutesToHHMM(start);
    const endTime = formatMinutesToHHMM(end);
    candidates.push({
      startTime,
      endTime,
      label: formatTime12(startTime)
    });
  }

  if (candidates.length < 4) {
    return { slots: candidates, closedReason: 'NONE' };
  }

  const filtered = candidates.filter((slot) => {
    const startMin = parseTimeToMinutes(slot.startTime);
    const bucket = hashSeed(`${demoSlug}|${dateStr}|${staffId}|${startMin}`) % 10;
    return bucket >= 2;
  });

  return {
    slots: filtered.length > 0 ? filtered : candidates,
    closedReason: 'NONE'
  };
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterDemoCatalogCards(filters: DemoCatalogFilters): DemoCatalogCardItem[] {
  const todayGdl = getDemoTodayGdl();
  const [ty, tm, td] = todayGdl.split('-').map(Number);
  const todayDow = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();

  const normalizedQuery = normalizeSearchText(filters.q);
  const normalizedMunicipality = normalizeSearchText(filters.municipality);
  const normalizedNeighborhood = normalizeSearchText(filters.neighborhood);

  const cards = DEMO_SHOPS.map((demo) => {
    const { shop, services, products, promotions, staff, schedules } = demo;
    const coverPhoto = (shop.coverUrl || '').trim();
    const galleryPhotos = shop.galleryUrls.filter((url) => Boolean(url && url.trim()));
    const cardPhotos = coverPhoto
      ? [coverPhoto, ...galleryPhotos.filter((url) => url !== coverPhoto)]
      : galleryPhotos;

    const minPriceMxn =
      services.length > 0 ? Math.min(...services.map((s) => s.priceMxn)) : 150;
    const minDurationMin =
      services.length > 0 ? Math.min(...services.map((s) => s.durationMin)) : 30;
    const primaryStaffId = staff[0]?.id || 'default';
    const slotsRes = generateDemoSlots(
      shop.slug,
      todayGdl,
      minDurationMin,
      primaryStaffId,
      schedules,
      todayGdl
    );

    const todaySched = schedules.find((sc) => sc.day_of_week === todayDow);
    const todayHours =
      todaySched && !todaySched.is_closed
        ? `${formatTime12(todaySched.open_time)} – ${formatTime12(todaySched.close_time)}`
        : null;

    const distanceKm = filters.userCoords
      ? haversineDistanceKm(
          filters.userCoords.lat,
          filters.userCoords.lng,
          shop.latitude,
          shop.longitude
        )
      : null;

    const searchHaystack = normalizeSearchText(
      [
        demo.cardTitle,
        demo.variantBadge,
        shop.name,
        shop.neighborhood,
        shop.municipality,
        shop.addressLine,
        shop.description || '',
        ...services.flatMap((s) => [s.name, s.description || '']),
        ...products.map((p) => p.name),
        ...promotions.map((pr) => pr.title)
      ].join(' ')
    );

    const openOnSunday = schedules.some((sc) => sc.day_of_week === 0 && !sc.is_closed);

    const card: DemoCatalogCardItem = {
      id: shop.id,
      slug: shop.slug,
      name: shop.name,
      category: shop.category,
      planTier: shop.planTier,
      isVerified: shop.isVerified,
      municipality: shop.municipality,
      neighborhood: shop.neighborhood,
      addressLine: shop.addressLine,
      latitude: shop.latitude,
      longitude: shop.longitude,
      distanceKm,
      logoUrl: shop.logoUrl,
      galleryUrls: cardPhotos,
      minPriceMxn,
      slotsToday: slotsRes.slots.length,
      closedReason: slotsRes.closedReason,
      todayHours,
      demoBadge: demo.variantBadge
    };

    return {
      card,
      matches:
        (!normalizedQuery || searchHaystack.includes(normalizedQuery)) &&
        (!normalizedMunicipality ||
          normalizeSearchText(shop.municipality) === normalizedMunicipality) &&
        (!normalizedNeighborhood ||
          normalizeSearchText(shop.neighborhood).includes(normalizedNeighborhood) ||
          normalizedNeighborhood.includes(normalizeSearchText(shop.neighborhood))) &&
        (filters.category === 'ALL' || shop.category === filters.category) &&
        (!filters.openToday || slotsRes.slots.length > 0) &&
        (!filters.openSunday || openOnSunday) &&
        (!filters.hasStore || products.length > 0) &&
        (!filters.hasPromos || promotions.length > 0)
    };
  })
    .filter((item) => item.matches)
    .map((item) => item.card);

  if (filters.userCoords) {
    cards.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }

  return cards;
}
