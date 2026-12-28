/** Camera commands and queries the overlay can send to the map. MapView fills these in while mounted. */
export const mapBus: {
  zoomIn?: () => void;
  zoomOut?: () => void;
  resetNorth?: () => void;
  goHome?: () => void;
  flyTo?: (lat: number, lon: number, zoom: number) => void;
  /** Turn the cockpit view: degrees right of the nose and degrees down, absolute or relative. */
  look?: (yaw: number, down: number, relative?: boolean) => void;
  /** Hex codes of the aircraft currently drawn in the viewport. */
  onScreen?: () => string[];
} = {};
