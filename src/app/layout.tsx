import StateProvider from '@/components/state-provider';
import { Toaster } from '@/components/ui/sonner';
import { SITE_NAME, SITE_URL } from '@/lib/constants';
import '@/styles/globals.css';

import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import Script from 'next/script';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

/** Public by design: it appears in the page source and only identifies the site to Cloudflare. */
const CF_ANALYTICS_TOKEN = '6ff7263bbd544f26ad8d10c8b5cf1832';
const TITLE = 'Planegaze — live 3D flight tracker';
const DESCRIPTION =
  'Watch every aircraft in the air on a live 3D globe. Around 10,000 flights in real time, with military aircraft, emergency squawks and what is flying above you.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: TITLE,
    template: '%s · Planegaze',
  },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    'flight tracker',
    'live flight map',
    '3d flight tracker',
    'ADS-B',
    'military aircraft tracker',
    'planes overhead',
    'planegaze',
  ],
  authors: [{ name: 'Paolo Nessim', url: 'https://paolonessim.com' }],
  creator: 'Paolo Nessim',
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    siteName: SITE_NAME,
    title: TITLE,
    description: DESCRIPTION,
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    creator: '@paolonessim',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <StateProvider>{children}</StateProvider>
        <Toaster />
        {/* Cloudflare Web Analytics: visit counts without cookies. Only on the real site. */}
        {process.env.NODE_ENV === 'production' && (
          <Script
            src="https://static.cloudflareinsights.com/beacon.min.js"
            strategy="afterInteractive"
            data-cf-beacon={`{"token": "${CF_ANALYTICS_TOKEN}"}`}
          />
        )}
      </body>
    </html>
  );
}
