export interface CountryLabel {
  name: string;
  lat: number;
  lon: number;
  minDistance?: number;
  maxDistance?: number;
}

export const WORLD_COUNTRIES: CountryLabel[] = [
  // South Asia & Indian Ocean Rim
  { name: 'INDIA', lat: 21.5, lon: 78.96 },
  { name: 'SRI LANKA', lat: 7.87, lon: 80.77 },
  { name: 'MALDIVES', lat: 3.2, lon: 73.22 },
  { name: 'BANGLADESH', lat: 23.68, lon: 90.35 },
  { name: 'PAKISTAN', lat: 30.37, lon: 69.34 },
  { name: 'NEPAL', lat: 28.39, lon: 84.12 },
  { name: 'BHUTAN', lat: 27.51, lon: 90.43 },
  { name: 'MYANMAR', lat: 21.91, lon: 95.95 },
  { name: 'THAILAND', lat: 15.87, lon: 100.99 },
  { name: 'INDONESIA', lat: -0.78, lon: 113.92 },
  { name: 'MALAYSIA', lat: 4.21, lon: 101.97 },
  { name: 'PHILIPPINES', lat: 12.87, lon: 121.77 },
  { name: 'VIETNAM', lat: 14.05, lon: 108.27 },
  { name: 'SEYCHELLES', lat: -4.67, lon: 55.49 },
  { name: 'MAURITIUS', lat: -20.34, lon: 57.55 },
  { name: 'MADAGASCAR', lat: -18.76, lon: 46.86 },

  // Middle East & Africa
  { name: 'OMAN', lat: 21.47, lon: 57.97 },
  { name: 'UNITED ARAB EMIRATES', lat: 23.42, lon: 53.84 },
  { name: 'SAUDI ARABIA', lat: 23.88, lon: 45.07 },
  { name: 'IRAN', lat: 32.42, lon: 53.68 },
  { name: 'EGYPT', lat: 26.82, lon: 30.80 },
  { name: 'SOUTH AFRICA', lat: -30.55, lon: 22.93 },
  { name: 'KENYA', lat: -0.02, lon: 37.90 },
  { name: 'TANZANIA', lat: -6.36, lon: 34.88 },
  { name: 'NIGERIA', lat: 9.08, lon: 8.67 },

  // East Asia & Oceania
  { name: 'CHINA', lat: 35.86, lon: 104.19 },
  { name: 'JAPAN', lat: 36.20, lon: 138.25 },
  { name: 'SOUTH KOREA', lat: 35.90, lon: 127.76 },
  { name: 'AUSTRALIA', lat: -25.27, lon: 133.77 },
  { name: 'NEW ZEALAND', lat: -40.90, lon: 174.88 },

  // Europe & Russia
  { name: 'RUSSIA', lat: 61.52, lon: 105.31 },
  { name: 'UNITED KINGDOM', lat: 55.37, lon: -3.43 },
  { name: 'FRANCE', lat: 46.22, lon: 2.21 },
  { name: 'GERMANY', lat: 51.16, lon: 10.45 },
  { name: 'ITALY', lat: 41.87, lon: 12.56 },
  { name: 'SPAIN', lat: 40.46, lon: -3.74 },
  { name: 'NORWAY', lat: 60.47, lon: 8.46 },

  // Americas
  { name: 'UNITED STATES', lat: 37.09, lon: -95.71 },
  { name: 'CANADA', lat: 56.13, lon: -106.34 },
  { name: 'MEXICO', lat: 23.63, lon: -102.55 },
  { name: 'BRAZIL', lat: -14.23, lon: -51.92 },
  { name: 'ARGENTINA', lat: -38.41, lon: -63.61 },
  { name: 'CHILE', lat: -35.67, lon: -71.54 },

  // Polar & Major Geographic Regions
  { name: 'GREENLAND', lat: 71.70, lon: -42.60 },
  { name: 'ANTARCTICA', lat: -78.0, lon: 0.0 },
  { name: 'ARCTIC OCEAN', lat: 85.0, lon: 0.0 },
  { name: 'INDIAN OCEAN', lat: -10.0, lon: 80.0 },
  { name: 'BAY OF BENGAL', lat: 15.0, lon: 88.0 },
  { name: 'ARABIAN SEA', lat: 16.0, lon: 65.0 },
  { name: 'PACIFIC OCEAN', lat: 0.0, lon: -160.0 },
  { name: 'ATLANTIC OCEAN', lat: 10.0, lon: -35.0 },
  { name: 'SOUTHERN OCEAN', lat: -60.0, lon: 90.0 },
];
