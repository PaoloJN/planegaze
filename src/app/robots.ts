import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    host: 'https://planegaze.com',
    sitemap: 'https://planegaze.com/sitemap.xml',
  };
}
