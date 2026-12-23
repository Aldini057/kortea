export interface ZmgZoneGroup {
  municipality: string;
  neighborhoods: string[];
}

export const ZMG_ZONES: ZmgZoneGroup[] = [
  {
    municipality: 'Guadalajara',
    neighborhoods: [
      'Chapultepec / Americana',
      'Providencia',
      'Centro Histórico',
      'Santa Tere',
      'CUCEI / Olímpica',
      'Oblatos',
      'Lafayette / Arcos Vallarta',
      'Minerva / Chapalita',
      'Jardines del Bosque',
      'Analco / Mexicaltzingo',
      'San Juan de Dios / Obregón',
      'Lomas de Polanco / Miravalle'
    ]
  },
  {
    municipality: 'Zapopan',
    neighborhoods: [
      'Zapopan Centro / Basílica',
      'CUCEA / Belenes',
      'Andares / Puerta de Hierro',
      'Ciudad del Sol / Plaza del Sol',
      'La Estancia / Guadalupe',
      'Las Águilas / La Calma',
      'Tesistán / Valle Imperial',
      'San Isidro / Río Blanco',
      'Santa Margarita / Tuzanía'
    ]
  },
  {
    municipality: 'Tlaquepaque',
    neighborhoods: [
      'Tlaquepaque Centro',
      'Río Nilo / Loma Bonita',
      'Toluquilla / Periférico Sur',
      'Las Juntas / Miravalle',
      'El Álamo / Revolución'
    ]
  },
  {
    municipality: 'Tonalá',
    neighborhoods: [
      'Tonalá Centro',
      'Loma Dorada',
      'Zalatitán / Alamedas',
      'Coyula / Jalisco'
    ]
  },
  {
    municipality: 'Tlajomulco',
    neighborhoods: [
      'Santa Anita / López Mateos Sur',
      'Nueva Galicia / San Agustín',
      'Tlajomulco Centro',
      'Concepción del Valle / Santa Fe'
    ]
  },
  {
    municipality: 'El Salto',
    neighborhoods: [
      'El Salto Centro',
      'Las Pintas / Las Pintitas',
      'San José del Castillo',
      'El Verde / La Azucena'
    ]
  }
];

export const ZMG_MUNICIPALITIES = [
  'Guadalajara',
  'Zapopan',
  'Tlaquepaque',
  'Tonalá',
  'Tlajomulco',
  'El Salto'
] as const;

export function normalizeZmgText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function mapToZmgMunicipality(
  candidates: Array<string | null | undefined>
): string | null {
  for (const raw of candidates) {
    if (!raw || !raw.trim()) continue;
    const norm = normalizeZmgText(raw);
    if (norm.includes('zapopan')) return 'Zapopan';
    if (norm.includes('tlaquepaque')) return 'Tlaquepaque';
    if (norm.includes('tonala')) return 'Tonalá';
    if (norm.includes('tlajomulco')) return 'Tlajomulco';
    if (norm.includes('el salto')) return 'El Salto';
    if (norm.includes('guadalajara')) return 'Guadalajara';
  }
  return null;
}

export function matchZmgNeighborhood(
  municipality: string,
  rawNeighborhood?: string | null
): string {
  const trimmed = (rawNeighborhood || '').trim();
  if (!trimmed) return '';

  const group = ZMG_ZONES.find((z) => z.municipality === municipality);
  if (!group) return trimmed;

  const cleaned = normalizeZmgText(trimmed).replace(
    /^(?:colonia|col\.?|fraccionamiento|fracc\.?|zona)\s+/i,
    ''
  );
  if (!cleaned) return trimmed;

  // Exact match on full label or slash-separated segment
  for (const zone of group.neighborhoods) {
    const normZone = normalizeZmgText(zone);
    if (normZone === cleaned) return zone;
    const parts = zone.split('/').map((p) => normalizeZmgText(p));
    if (parts.some((p) => p === cleaned)) return zone;
  }

  // Substring/prefix match (handles e.g. "Santa Teresita" -> "Santa Tere", "Centro" -> "... Centro")
  for (const zone of group.neighborhoods) {
    const normZone = normalizeZmgText(zone);
    if (normZone.includes(cleaned) || cleaned.includes(normZone)) return zone;
    const parts = zone.split('/').map((p) => normalizeZmgText(p));
    if (parts.some((p) => p.length >= 4 && (p.includes(cleaned) || cleaned.includes(p)))) {
      return zone;
    }
  }

  return trimmed;
}

export const DAY_NAMES_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado'
];

export const CATEGORY_LABELS: Record<string, string> = {
  BARBERSHOP: 'Barbería',
  SALON: 'Estética / Salón',
  UNISEX: 'Unisex'
};
