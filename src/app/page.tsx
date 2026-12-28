import MapView from '@/components/map-view';
import UIOverlay from '@/components/ui-overlay';

export default function Home() {
  return (
    <div className="relative h-screen w-screen overflow-hidden">
      <MapView />
      <UIOverlay />
    </div>
  );
}
