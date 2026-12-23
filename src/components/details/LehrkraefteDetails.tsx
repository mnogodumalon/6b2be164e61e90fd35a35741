import type { Lehrkraefte, Unterrichtsstunden } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { SatelliteSection } from '@/components/SatelliteSection';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf, displayPart } from '@/lib/journey/rules';

export interface LehrkraefteDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Lehrkraefte;
  /** 1:N „Unterrichtsstunden" (lehrkraft): VOLLE Liste — der Block filtert auf diesen Record. */
  unterrichtsstundenList: Unterrichtsstunden[];
  /** Zeilen-Klick → overlay.push auf das Unterrichtsstunden-Detail (nie der Edit-Dialog). */
  onOpenUnterrichtsstunden: (record: Unterrichtsstunden) => void;
  /** Kontextuelles „+": öffnet den Unterrichtsstunden-Dialog mit diesem Record vorgesetzt. */
  onAddUnterrichtsstunden?: () => void;
}

export function LehrkraefteDetails({
  record,
  unterrichtsstundenList,
  onOpenUnterrichtsstunden,
  onAddUnterrichtsstunden,
}: LehrkraefteDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('lehrkraefte', 'vorname')} value={record.fields.vorname} format="text" />
        <RecordField label={fieldLabel('lehrkraefte', 'nachname')} value={record.fields.nachname} format="text" />
        <RecordField label={fieldLabel('lehrkraefte', 'instrument')} value={record.fields.instrument} format="text" />
      </RecordSection>

      <SatelliteSection
        title={appLabel('unterrichtsstunden')}
        items={unterrichtsstundenList.filter(r => extractRecordId(r.fields.lehrkraft) === record.record_id)}
        map={r => ({ name: displayNameOf('unterrichtsstunden', r.fields as Record<string, unknown>) || appLabel('unterrichtsstunden'), meta: displayPart(r.fields.datum_uhrzeit) })}
        onOpen={onOpenUnterrichtsstunden}
        onAdd={onAddUnterrichtsstunden}
        getKey={r => r.record_id}
      />

      <RecordAttachments appId={APP_IDS.LEHRKRAEFTE} recordId={record.record_id} readOnly={!perms.canWrite('lehrkraefte')} />
    </>
  );
}
