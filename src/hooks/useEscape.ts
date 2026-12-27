import { useEffect } from 'react';
import { useCityStore } from '../store/useCityStore';

/** Closes the one thing on top, so each press of Escape takes one step back. Returns false when nothing was open. */
function closeTop(): boolean {
  const s = useCityStore.getState();
  if (s.guideOpen) s.setGuideOpen(false);
  else if (s.tripOpen) s.setTrip(s.tripPlan, false);
  else if (s.dataPanelOpen) s.setDataPanelOpen(false);
  // A stop opened from a route goes back to the route first.
  else if (s.busStop !== null) s.selectBusStop(null);
  else if (s.mappedStop !== null) s.selectMappedStop(null);
  else if (s.busRoute !== null) s.selectBusRoute(null);
  else if (s.mappedRoute !== null) s.selectMappedRoute(null);
  else if (s.directions.open) s.closeDirections();
  // The bus panel closes; the buses stay on the map.
  else if (s.busesOn && s.busSheet && !s.control && !s.isDrawerOpen) s.closeBusSheet();
  else if (s.isDrawerOpen) s.closeDrawer();
  else if (s.discoverOpen) s.toggleDiscover();
  else if (s.liveCard !== null) useCityStore.setState({ liveCard: null, livePinned: false, liveRoute: null });
  else if (s.pickedBuilding) s.setPickedBuilding(null);
  else if (s.place) s.showPlace(null);
  else if (s.tour) s.toggleTour();
  else if (s.street) s.toggleStreet();
  else if (s.control) s.toggleControl();
  else return false;
  return true;
}

/** The app's only Escape listener: with one per panel, a single press closed every open panel at once. */
export function useEscape() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      // In a text field or a drop-down list, Escape belongs to the field.
      if (el?.matches?.('textarea, select, input:not([type=radio], [type=range], [type=checkbox])')) return;
      if (closeTop()) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
