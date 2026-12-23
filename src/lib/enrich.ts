import type { EnrichedUnterrichtsstunden } from '@/types/enriched';
import type { Lehrkraefte, Schueler, Unterrichtsstunden } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import { displayPart } from '@/lib/journey/rules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveDisplay(url: unknown, map: Map<string, any>, ...fields: string[]): string {
  if (!url) return '';
  const id = extractRecordId(url);
  if (!id) return '';
  const r = map.get(id);
  if (!r) return '';
  return fields.map(f => displayPart(r.fields[f])).filter(Boolean).join(' ').trim();
}

interface UnterrichtsstundenMaps {
  schuelerMap: Map<string, Schueler>;
  lehrkraefteMap: Map<string, Lehrkraefte>;
}

export function enrichUnterrichtsstunden(
  unterrichtsstunden: Unterrichtsstunden[],
  maps: UnterrichtsstundenMaps
): EnrichedUnterrichtsstunden[] {
  return unterrichtsstunden.map(r => ({
    ...r,
    schuelerName: resolveDisplay(r.fields.schueler, maps.schuelerMap, 'vorname', 'nachname'),
    lehrkraftName: resolveDisplay(r.fields.lehrkraft, maps.lehrkraefteMap, 'vorname', 'nachname'),
  }));
}
