import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: 'https://planegaze.com',
      changeFrequency: 'daily',
      priority: 1,
    },
  ];
}
