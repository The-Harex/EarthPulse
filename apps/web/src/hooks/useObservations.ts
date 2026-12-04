import { observationsResponseSchema, type ObservationsResponse } from '@earth-pulse/shared';
import { useQuery } from '@tanstack/react-query';
import type { ViewportBounds } from './useViewportEvents';

export interface MapViewport {
  bounds: ViewportBounds;
  zoom: number;
}

export function useObservations(viewport?: MapViewport) {
  const roundedBounds = viewport?.bounds.map((value) => Math.round(value * 10) / 10);
  const roundedZoom = viewport ? Math.round(viewport.zoom * 2) / 2 : 1;

  const query = useQuery({
    queryKey: ['observations', 'wildfire-detection', roundedBounds ?? 'global', roundedZoom],
    refetchInterval: 300_000,
    staleTime: 60_000,
    queryFn: async (): Promise<ObservationsResponse> => {
      const params = new URLSearchParams({
        type: 'wildfire-detection',
        zoom: String(roundedZoom),
      });
      if (viewport) {
        params.set('bbox', viewport.bounds.join(','));
      }
      const response = await fetch(`/api/observations?${params.toString()}`);
      if (!response.ok) {
        throw new Error('Wildfire observations are temporarily unavailable.');
      }
      return observationsResponseSchema.parse(await response.json());
    },
  });

  return {
    data: query.data,
    refresh: () => void query.refetch(),
  };
}
