import { config } from '../config.js';
import type { EarthPulseDatabase } from '../db/database.js';
import { runRetention } from '../jobs/retention.js';
import { EonetProvider } from '../providers/eonet.js';
import { FirmsProvider } from '../providers/firms.js';
import { NwsProvider } from '../providers/nws.js';
import { SwpcProvider } from '../providers/swpc.js';
import { UsgsProvider } from '../providers/usgs.js';
import { IngestionCoordinator } from './ingestionCoordinator.js';

export function startProductionIngestion(db: EarthPulseDatabase) {
  if (!config.inProcessIngestion) return async () => undefined;

  const coordinator = new IngestionCoordinator(
    db,
    {
      usgs: new UsgsProvider(config.usgsFeedUrl, config.providerUserAgent),
      eonet: new EonetProvider(config.eonetUrl, config.providerUserAgent),
      nws: new NwsProvider(config.nwsAlertsUrl, config.providerUserAgent),
      firms: new FirmsProvider(config.firmsBaseUrl, config.firmsMapKey, config.firmsSource, config.firmsDayRange),
      swpc: new SwpcProvider(config.swpcKpUrl, config.swpcAlertsUrl, config.swpcSolarWindUrl, config.providerUserAgent),
    },
    config.firmsSource,
  );

  let inFlightIngestion: Promise<unknown> | null = null;
  let inFlightMaintenance: Promise<unknown> | null = null;

  const runIngestion = () => {
    if (inFlightIngestion) return;
    inFlightIngestion = coordinator
      .runDue()
      .catch((error) => console.error('Earth Pulse ingestion failed.', error))
      .finally(() => {
        inFlightIngestion = null;
      });
  };

  const runMaintenance = () => {
    if (inFlightMaintenance) return;
    inFlightMaintenance = runRetention(db)
      .catch((error) => console.error('Earth Pulse retention maintenance failed.', error))
      .finally(() => {
        inFlightMaintenance = null;
      });
  };

  runIngestion();
  const ingestionTimer = setInterval(runIngestion, config.ingestionLoopMs);
  ingestionTimer.unref();

  const maintenanceTimer = setInterval(runMaintenance, config.maintenanceIntervalMs);
  maintenanceTimer.unref();

  return async () => {
    clearInterval(ingestionTimer);
    clearInterval(maintenanceTimer);
    await Promise.allSettled([inFlightIngestion, inFlightMaintenance].filter(Boolean));
  };
}
