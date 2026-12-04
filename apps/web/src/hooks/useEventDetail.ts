import { eventDetailResponseSchema, type EventDetailResponse } from '@earth-pulse/shared';
import { useQuery } from '@tanstack/react-query';

export function useEventDetail(eventId: string | undefined) {
  return useQuery({
    queryKey: ['event-detail', eventId],
    enabled: Boolean(eventId),
    staleTime: 60_000,
    queryFn: async (): Promise<EventDetailResponse> => {
      const response = await fetch(`/api/events/${encodeURIComponent(eventId!)}`);
      if (!response.ok) throw new Error('Event details are temporarily unavailable.');
      return eventDetailResponseSchema.parse(await response.json());
    },
  });
}
