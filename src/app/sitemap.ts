import type { MetadataRoute } from 'next';
import { serverAirports } from '@/lib/airports-server';
import { SITE_URL } from '@/lib/constants';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL, changeFrequency: 'daily', priority: 1 },
    ...[...serverAirports().values()].map((airport) => ({
      url: `${SITE_URL}/airport/${airport.iata}`,
      changeFrequency: 'daily' as const,
      priority: airport.large ? 0.6 : 0.3,
    })),
  ];
}
