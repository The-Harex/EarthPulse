import type { ObservationFeature } from '@earth-pulse/shared';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EarthMap } from './EarthMap';

const mockSources = new Map<string, { data: unknown; setData: ReturnType<typeof vi.fn> }>();
const listeners = new Map<string, () => void>();
let styleLoaded = true;

vi.mock('maplibre-gl', () => {
  class MockMap {
    addControl = vi.fn();
    addLayer = vi.fn();
    addSource = vi.fn((id: string, config: { data: unknown }) => {
      const entry = {
        data: config.data,
        setData: vi.fn((next: unknown) => {
          entry.data = next;
          // Simulate MapLibre flipping isStyleLoaded() to false while a source update is in flight.
          styleLoaded = false;
        }),
      };
      mockSources.set(id, entry);
    });
    getSource = vi.fn((id: string) => mockSources.get(id));
    isStyleLoaded = vi.fn(() => styleLoaded);
    loaded = vi.fn(() => true);
    on = vi.fn((event: string, layerOrCb: string | (() => void)) => {
      if (typeof layerOrCb === 'function') {
        listeners.set(event, layerOrCb);
      }
    });
    getBounds = vi.fn(() => ({
      getWest: () => -180,
      getSouth: () => -85,
      getEast: () => 180,
      getNorth: () => 85,
    }));
    getZoom = vi.fn(() => 1.45);
    easeTo = vi.fn();
    fitBounds = vi.fn();
    zoomIn = vi.fn();
    zoomOut = vi.fn();
    resize = vi.fn();
    remove = vi.fn();
  }
  return {
    default: {
      Map: MockMap,
      ScaleControl: vi.fn(),
    },
  };
});

class MockResizeObserver {
  observe = vi.fn();
  disconnect = vi.fn();
}

const clusterFeature: ObservationFeature = {
  kind: 'cluster',
  id: 'firms:cluster:1',
  latitude: 27.5,
  longitude: 17.5,
  count: 60,
  latestAt: '2026-09-10T12:00:00.000Z',
};

describe('EarthMap', () => {
  beforeEach(() => {
    mockSources.clear();
    listeners.clear();
    styleLoaded = true;
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  it('updates wildfire source even when isStyleLoaded() is transiently false after an events update', () => {
    const { rerender } = render(
      <EarthMap
        events={[]}
        observations={[clusterFeature]}
        selected={undefined}
        placeTarget={undefined}
        onSelect={vi.fn()}
        onSelectFire={vi.fn()}
      />,
    );

    listeners.get('load')?.();
    const wildfires = mockSources.get('wildfires');
    expect(wildfires).toBeDefined();
    expect((wildfires?.data as { features: unknown[] }).features).toHaveLength(1);

    // Trigger both events and observations updates simultaneously (e.g. toggling Wildfires off).
    rerender(
      <EarthMap
        events={[]}
        observations={[]}
        selected={undefined}
        placeTarget={undefined}
        onSelect={vi.fn()}
        onSelectFire={vi.fn()}
      />,
    );

    expect(wildfires?.setData).toHaveBeenCalled();
    expect((wildfires?.data as { features: unknown[] }).features).toHaveLength(0);
  });
});
