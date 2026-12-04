import { filterEarthEvents, type EarthEventType, type GeocodeResult, type ObservationFeature } from '@earth-pulse/shared';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ActivityPanel } from '@/components/ActivityPanel';
import { EarthMap } from '@/components/EarthMap';
import { EventDetails } from '@/components/EventDetails';
import { EventFeed } from '@/components/EventFeed';
import { Header } from '@/components/Header';
import { WildfireDetails } from '@/components/WildfireDetails';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useEarthEvents } from '@/hooks/useEarthEvents';
import { useEventDetail } from '@/hooks/useEventDetail';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNearby, type NearbyLocation } from '@/hooks/useNearby';
import { useObservations, type MapViewport } from '@/hooks/useObservations';
import { useSpaceWeather } from '@/hooks/useSpaceWeather';
import { useViewportEvents } from '@/hooks/useViewportEvents';

const otherTypes: EarthEventType[] = ['drought', 'landslide', 'ice', 'dust', 'other'];

const filters: { label: string; value: EarthEventType; types: EarthEventType[] }[] = [
  { label: 'Earthquakes', value: 'earthquake', types: ['earthquake'] },
  { label: 'Wildfires', value: 'wildfire', types: ['wildfire'] },
  { label: 'Storms', value: 'storm', types: ['storm'] },
  { label: 'Weather alerts', value: 'weather-alert', types: ['weather-alert'] },
  { label: 'Volcanoes', value: 'volcano', types: ['volcano'] },
  { label: 'Floods', value: 'flood', types: ['flood'] },
  { label: 'Other', value: 'other', types: otherTypes },
];

const allTypes = new Set<EarthEventType>([
  'earthquake',
  'wildfire',
  'storm',
  'flood',
  'volcano',
  'drought',
  'landslide',
  'weather-alert',
  'ice',
  'dust',
  'other',
]);

const compactCount = (count: number) =>
  count >= 1_000 ? `${(count / 1_000).toFixed(count >= 10_000 ? 0 : 1)}k` : String(count);

export function App() {
  const { data, error, isLoading, isRefreshing, refresh } = useEarthEvents();
  const [activeTypes, setActiveTypes] = useState<Set<EarthEventType>>(new Set(allTypes));
  const [feedLimit, setFeedLimit] = useState(50);
  const [selectedId, setSelectedId] = useState<string>();
  const [selectedFire, setSelectedFire] = useState<ObservationFeature>();
  const [placeTarget, setPlaceTarget] = useState<GeocodeResult>();
  const [viewport, setViewport] = useState<MapViewport>();
  const [nearbyLocation, setNearbyLocation] = useState<NearbyLocation>();
  const [radiusKm, setRadiusKm] = useState(160.934);
  const [locationError, setLocationError] = useState<string>();
  const [locating, setLocating] = useState(false);

  const observationsQuery = useObservations(viewport);
  const observations = observationsQuery.data;
  const nearby = useNearby(nearbyLocation, radiusKm);
  const spaceWeather = useSpaceWeather();
  const viewportEvents = useViewportEvents(viewport?.bounds);
  const eventDetail = useEventDetail(selectedId);
  const isMobile = useIsMobile();

  const events = useMemo(() => data?.events ?? [], [data?.events]);
  const mapEvents = viewportEvents.data?.events ?? events;
  const visibleEvents = useMemo(() => filterEarthEvents(events, activeTypes), [events, activeTypes]);
  const feedEvents = useMemo(() => visibleEvents.slice(0, feedLimit), [feedLimit, visibleEvents]);
  const visibleMapEvents = useMemo(() => filterEarthEvents(mapEvents, activeTypes), [mapEvents, activeTypes]);

  const selected =
    events.find((event) => event.id === selectedId) ??
    mapEvents.find((event) => event.id === selectedId) ??
    eventDetail.data?.event;

  const wildfireCount = observations?.totalDetections ?? data?.summary.wildfireDetectionCount ?? 0;
  const showWildfires = activeTypes.has('wildfire');
  const visibleSignalCount = visibleEvents.length + (showWildfires ? wildfireCount : 0);

  useEffect(() => {
    setFeedLimit(50);
  }, [activeTypes]);

  useEffect(() => {
    if (selected && !activeTypes.has(selected.type)) setSelectedId(undefined);
  }, [activeTypes, selected]);

  useEffect(() => {
    if (selectedFire && !showWildfires) setSelectedFire(undefined);
  }, [selectedFire, showWildfires]);

  const toggle = (types: EarthEventType[]) =>
    setActiveTypes((current) => {
      const next = new Set(current);
      const allActive = types.every((type) => next.has(type));
      for (const type of types) {
        if (allActive) next.delete(type);
        else next.add(type);
      }
      return next.size ? next : new Set(allTypes);
    });

  const handleRefresh = () => {
    refresh();
    observationsQuery.refresh();
    void viewportEvents.refetch();
  };

  function useMyLocation() {
    if (!navigator.geolocation) {
      setLocationError('Location is not available in this browser.');
      return;
    }
    setLocating(true);
    setLocationError(undefined);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setNearbyLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          label: position.coords.accuracy > 5_000 ? 'Approximate device location' : 'Device location',
        });
        setPlaceTarget(undefined);
        setSelectedId(undefined);
        setSelectedFire(undefined);
        setLocating(false);
      },
      (positionError) => {
        setLocating(false);
        setLocationError(
          positionError.code === positionError.PERMISSION_DENIED
            ? 'Location permission was not granted.'
            : 'Your location could not be determined.',
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }

  const selectedRelations = selected
    ? (eventDetail.data?.relations ??
      data?.relations.filter(
        (relation) =>
          relation.subjectEventId === selected.id ||
          relation.relatedEventId === selected.id ||
          relation.eventIds?.includes(selected.id),
      ) ??
      [])
    : [];

  return (
    <TooltipProvider>
      <div className="app-shell">
        <Header
          fetchedAt={data?.meta.fetchedAt}
          providers={data?.meta.providers}
          live={data?.meta.cache === 'fresh' && !error}
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          onPlaceSelect={(result) => {
            setPlaceTarget(result);
            setNearbyLocation({ latitude: result.latitude, longitude: result.longitude, label: result.label });
            setSelectedId(undefined);
            setSelectedFire(undefined);
          }}
        />
        {(data?.meta.warning || (error && data)) && (
          <div className="warning-banner" role="status">
            <AlertTriangle />
            <span>{data?.meta.warning?.message ?? error}</span>
          </div>
        )}
        <nav className="filter-bar" aria-label="Natural event filters">
          <span>DISPLAY FILTER</span>
          <div>
            <button
              type="button"
              className={activeTypes.size === allTypes.size ? 'active' : ''}
              aria-pressed={activeTypes.size === allTypes.size}
              onClick={() => setActiveTypes(new Set(allTypes))}
            >
              All<small>{compactCount(events.length + wildfireCount)}</small>
            </button>
            {filters.map((filter) => {
              const isActive = filter.types.some((type) => activeTypes.has(type));
              const count =
                filter.value === 'wildfire'
                  ? wildfireCount
                  : events.filter((event) => filter.types.includes(event.type)).length;
              return (
                <button
                  key={filter.value}
                  type="button"
                  className={isActive ? 'active' : ''}
                  aria-pressed={isActive}
                  onClick={() => toggle(filter.types)}
                >
                  {filter.label}
                  <small>{compactCount(count)}</small>
                </button>
              );
            })}
          </div>
          <p>
            <span className="visible-dot" /> {visibleSignalCount.toLocaleString()} visible signals
          </p>
        </nav>
        {error && !data ? (
          <main className="hard-error">
            <div>
              <AlertTriangle />
              <p className="eyebrow">DATA LINK INTERRUPTED</p>
              <h1>Natural event feed unavailable</h1>
              <p>{error}</p>
              <Button onClick={handleRefresh}>
                <RefreshCw /> Retry connection
              </Button>
            </div>
          </main>
        ) : (
          <main className="dashboard-grid">
            <EventFeed
              events={feedEvents}
              total={visibleEvents.length}
              selectedId={selectedId}
              onSelect={(event) => {
                setSelectedId(event.id);
                setSelectedFire(undefined);
                setPlaceTarget(undefined);
              }}
              onShowMore={() => setFeedLimit((limit) => limit + 50)}
              loading={isLoading}
            />
            <EarthMap
              events={visibleMapEvents}
              observations={showWildfires ? (observations?.features ?? []) : []}
              selected={selected}
              selectedFire={selectedFire}
              placeTarget={placeTarget}
              nearbyLocation={nearbyLocation}
              radiusKm={radiusKm}
              onViewportChange={setViewport}
              onSelect={(event) => {
                setSelectedId(event.id);
                setSelectedFire(undefined);
                setPlaceTarget(undefined);
              }}
              onSelectFire={(feature) => {
                setSelectedFire(feature);
                setSelectedId(undefined);
                setPlaceTarget(undefined);
              }}
            />
            <ActivityPanel
              summary={data?.summary}
              selected={selected}
              selectedFire={selectedFire}
              relations={selectedRelations}
              nearby={nearby.data}
              nearbyLoading={nearby.isFetching}
              nearbyError={locationError ?? (nearby.error instanceof Error ? nearby.error.message : undefined)}
              radiusKm={radiusKm}
              onRadiusChange={setRadiusKm}
              onUseMyLocation={useMyLocation}
              locating={locating}
              spaceWeather={spaceWeather.data}
            />
          </main>
        )}
        <Sheet
          open={Boolean(isMobile && (selected || selectedFire))}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedId(undefined);
              setSelectedFire(undefined);
            }
          }}
        >
          <SheetContent side="bottom" className="mobile-sheet">
            <SheetHeader>
              <SheetTitle>Selected activity</SheetTitle>
              <SheetDescription>Earth Pulse event details</SheetDescription>
            </SheetHeader>
            {selected ? (
              <EventDetails event={selected} relations={selectedRelations} />
            ) : (
              selectedFire && <WildfireDetails feature={selectedFire} />
            )}
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}
