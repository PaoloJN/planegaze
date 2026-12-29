'use client';

import { useAtomValue } from 'jotai';
import { cockpitAtom, selectedPlaneAtom } from '@/state/atoms';
import BrandPill from '@/components/brand-pill';
import Search from '@/components/search';
import BottomBar from '@/components/bottom-bar';
import AircraftTable from '@/components/aircraft-table';
import AltitudeLegend from '@/components/altitude-legend';
import FlightInformation from '@/components/flight-information';
import AirportPanel from '@/components/airport-panel';
import { AtcNowPlaying } from '@/components/atc-player';
import FlightFeed from '@/components/flight-feed';
import SiteOnboarding from '@/components/site-onboarding';
import KeyboardShortcuts from '@/components/keyboard-shortcuts';
import CockpitHud from '@/components/cockpit-hud';
import PlaybackBar from '@/components/playback-bar';

export default function UIOverlay() {
  // The ride-along view clears the side panels away; its own instruments take over.
  const cockpitOn = useAtomValue(cockpitAtom);
  const selected = useAtomValue(selectedPlaneAtom);
  const cockpit = cockpitOn && Boolean(selected);
  return (
    <div className="z-10">
      <FlightFeed />
      <KeyboardShortcuts />
      <BrandPill />
      {!cockpit && <Search />}
      {!cockpit && <AircraftTable />}
      <BottomBar />
      <AltitudeLegend />
      {!cockpit && <FlightInformation />}
      {!cockpit && <AirportPanel />}
      <AtcNowPlaying />
      <CockpitHud />
      <PlaybackBar />
      <SiteOnboarding />
    </div>
  );
}
