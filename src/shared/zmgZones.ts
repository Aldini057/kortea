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
  }
];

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
