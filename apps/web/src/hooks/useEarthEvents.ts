import { eventsResponseSchema, type EventsResponse } from '@earth-pulse/shared';
import { useQuery } from '@tanstack/react-query';

export function useEarthEvents() {
  const query = useQuery({
    queryKey: ['events', 'global'],
    refetchInterval: 120_000,
    staleTime: 60_000,
    queryFn: async (): Promise<EventsResponse> => {
      const response = await fetch('/api/events?limit=300');
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof body === 'object' && body && 'error' in body
            ? (body as { error?: { message?: string } }).error?.message
            : undefined;
        throw new Error(message ?? 'Live natural event feeds are temporarily unavailable.');
      }
      return eventsResponseSchema.parse(body);
    },
  });

  return {
    data: query.data,
    error: query.error instanceof Error ? query.error.message : undefined,
    isLoading: query.isLoading,
    isRefreshing: query.isFetching && !query.isLoading,
    refresh: () => void query.refetch(),
  };
}
