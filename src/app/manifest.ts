import type { MetadataRoute } from 'next';

/** Lets phones and desktops install Planegaze as an app with its own window. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Planegaze — live 3D flight tracker',
    short_name: 'Planegaze',
    description: 'Every aircraft in the air, live, on a 3D globe.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/apple-icon', type: 'image/png', sizes: '180x180' },
    ],
  };
}
