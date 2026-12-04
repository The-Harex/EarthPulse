import type { GeocodeResult, ProviderStatuses } from '@earth-pulse/shared';
import { RefreshCw, Satellite } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { relativeTime } from '@/lib/format';
import { SearchControl } from './SearchControl';

interface Props { fetchedAt: string | undefined; live: boolean; providers?: ProviderStatuses | undefined; refreshing: boolean; onRefresh: () => void; onPlaceSelect: (result: GeocodeResult) => void }

export function Header({ fetchedAt, live, providers, refreshing, onRefresh, onPlaceSelect }: Props) {
  const feeds = Object.entries(providers ?? {});
  const configured = feeds.filter(([, provider]) => provider.configured);
  const online = configured.filter(([, provider]) => provider.healthy).length;
  const unconfigured = feeds.filter(([, provider]) => !provider.configured).map(([name]) => name.toUpperCase());
  const sourceCount = configured.length > 0 ? `${online}/${configured.length} online` : 'No configured feeds';
  return (
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><Satellite /></span><div><strong>EARTH PULSE</strong><span>PLANETARY MONITORING</span></div></div>
      <SearchControl onSelect={onPlaceSelect} />
      <div className="status-tools">
        <div className={`live-status ${live ? '' : 'degraded'}`}><span className="live-dot" /> {live ? 'LIVE' : fetchedAt ? 'STALE' : 'CONNECTING'}</div>
        {feeds.length > 0 && <div className="updated-status"><span>SOURCES</span><strong>{sourceCount}{unconfigured.length > 0 && ` · ${unconfigured.join(', ')} not configured`}</strong></div>}
        <div className="updated-status"><span>UPDATED</span><strong>{fetchedAt ? relativeTime(fetchedAt) : '—'}</strong></div>
        <Tooltip><TooltipTrigger render={<Button variant="outline" size="icon-lg" aria-label="Refresh natural event data" onClick={onRefresh} disabled={refreshing} />}><RefreshCw className={refreshing ? 'spin' : ''} /></TooltipTrigger><TooltipContent>Refresh natural event data</TooltipContent></Tooltip>
      </div>
    </header>
  );
}
