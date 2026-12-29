import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import MapView from '@/components/map-view';
import UIOverlay from '@/components/ui-overlay';
import { serverAirports } from '@/lib/airports-server';
import { SITE_URL } from '@/lib/constants';

type Props = { params: Promise<{ code: string }> };

function find(code: string) {
  return /^[A-Za-z]{3}$/.test(code) ? serverAirports().get(code.toUpperCase()) : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const airport = find((await params).code);
  if (!airport) return {};
  const where = airport.city ? ` in ${airport.city}` : '';
  const title = `${airport.name} (${airport.iata}) live arrivals, departures and weather`;
  const description = `Watch aircraft arriving at and departing from ${airport.name}${where} live on a 3D map, with the current weather, the forecast, runways in use and radio frequencies.`;
  const url = `${SITE_URL}/airport/${airport.iata}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url },
    twitter: { title, description },
  };
}

/**
 * The same app, opened on one airport (flight-feed.tsx reads the code from the path).
 * The page exists so each airport has its own address, title and description.
 */
export default async function AirportPage({ params }: Props) {
  const airport = find((await params).code);
  if (!airport) notFound();

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      <h1 className="sr-only">
        {airport.name} ({airport.iata}, {airport.icao}): live flights, weather and runways
      </h1>
      <MapView />
      <UIOverlay />
    </div>
  );
}
