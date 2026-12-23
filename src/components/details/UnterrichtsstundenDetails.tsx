import type { Unterrichtsstunden, Schueler, Lehrkraefte } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface UnterrichtsstundenDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Unterrichtsstunden;
  /** N:1-Ziel „Schueler": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  schuelerList: Schueler[];
  /** Klick auf die Schueler-Relation → overlay.push auf dessen Detail. */
  onOpenSchueler?: (record: Schueler) => void;
  /** N:1-Ziel „Lehrkraefte": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  lehrkraefteList: Lehrkraefte[];
  /** Klick auf die Lehrkraefte-Relation → overlay.push auf dessen Detail. */
  onOpenLehrkraefte?: (record: Lehrkraefte) => void;
}

export function UnterrichtsstundenDetails({
  record,
  schuelerList,
  onOpenSchueler,
  lehrkraefteList,
  onOpenLehrkraefte,
}: UnterrichtsstundenDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  const schuelerTarget = schuelerList.find(r => r.record_id === extractRecordId(record.fields.schueler));
  const lehrkraftTarget = lehrkraefteList.find(r => r.record_id === extractRecordId(record.fields.lehrkraft));
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('unterrichtsstunden', 'datum_uhrzeit')} value={record.fields.datum_uhrzeit} format="datetime" />
        <RecordField label={fieldLabel('unterrichtsstunden', 'dauer_minuten')} value={record.fields.dauer_minuten} format="text" />
        <RecordField label={fieldLabel('unterrichtsstunden', 'status')} value={record.fields.status} format="pill" />
        <RecordField label={fieldLabel('unterrichtsstunden', 'notiz')} value={record.fields.notiz} format="longtext" className="md:col-span-2" />
      </RecordSection>

      {/* N:1 — verknüpfte Records: IMMER klickbar, nie eine Text-Sackgasse. */}
      <RecordSection title={t('relations')} cols={2}>
        <RecordRelation
          label={fieldLabel('unterrichtsstunden', 'schueler')}
          name={schuelerTarget ? (displayNameOf('schueler', schuelerTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={[schuelerTarget?.fields.email, schuelerTarget?.fields.telefon].filter(Boolean).join(' · ') || undefined}
          onClick={schuelerTarget && onOpenSchueler ? () => onOpenSchueler!(schuelerTarget!) : undefined}
        />
        <RecordRelation
          label={fieldLabel('unterrichtsstunden', 'lehrkraft')}
          name={lehrkraftTarget ? (displayNameOf('lehrkraefte', lehrkraftTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={[lehrkraftTarget?.fields.nachname, lehrkraftTarget?.fields.instrument].filter(Boolean).join(' · ') || undefined}
          onClick={lehrkraftTarget && onOpenLehrkraefte ? () => onOpenLehrkraefte!(lehrkraftTarget!) : undefined}
        />
      </RecordSection>

      <RecordAttachments appId={APP_IDS.UNTERRICHTSSTUNDEN} recordId={record.record_id} readOnly={!perms.canWrite('unterrichtsstunden')} />
    </>
  );
}
