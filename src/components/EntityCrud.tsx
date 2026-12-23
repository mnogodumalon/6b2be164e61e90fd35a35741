/**
 * EntityCrud — pre-generated CRUD + overlay plumbing for the dashboard.
 * Compose it; NEVER re-roll dialog state, submit handlers, an overlay stack
 * or a RecordOverlayHost in the page — this file owns all of it.
 *
 * API at a glance:
 *   const data = useDashboardData();
 *   const crud = useEntityCrud(data, {
 *     // optional — the ONE semantic slot on the overlay: the record's next
 *     // workflow step. Return undefined for types without one.
 *     footer: (top) => top.type === 'schueler'
 *       ? { label: …, onClick: () => … }
 *       : undefined,
 *   });
 *
 *   `top.type` is the SAME camelCase key as `crud.<entity>` — one spelling
 *   per entity, everywhere in this API.
 *   …
 *   crud.schueler.openCreate({ …defaults })   // create dialog, prefilled — defaults are
 *                                       // shape-tolerant: bare lookup keys / record ids are fine
 *   crud.schueler.openEdit(record)            // edit dialog (recordId + defaults wired)
 *   crud.schueler.openDetail(record)          // record overlay — pass the RAW record,
 *                                       // enrichment is resolved inside
 *   crud.overlay                         // RecordOverlayStack<OverlayItem> for drills:
 *                                       // push / pop / replace / close
 *   crud.enriched.schueler              // the display-ready array for EVERY entity —
 *                                       // Enriched* where relations exist, the raw array
 *                                       // otherwise. Reuse these; never call enrich*()
 *                                       // in the page, and never guess which entity has
 *                                       // one: they all do.
 *   {crud.surfaces}                      // render ONCE at the end of the page JSX:
 *                                       // all entity dialogs + the overlay host
 *
 * Built in (do NOT re-implement): optimistic update + Rückgängig counter-write
 * on edit, fetchAll-on-error, edit-from-overlay, and per-entity overlay bodies
 * (RecordHeader + <{Entity}Details> with every relation reachable and the
 * contextual "+" prefilled; list-field back-references additionally get a
 * "choose existing" picker that links an EXISTING record — built in, do not
 * re-roll). Drag writes (onEventDrop/onCardMove) stay YOURS:
 * optimistic setter first, PATCH in background, undoToast with counter-write.
 *
 * Overlay content per entity (the host renders these — you never compose
 * Details blocks yourself):
 *   schueler: vorname, nachname, email, telefon  ·  ← unterrichtsstunden (list + contextual +)
 *   lehrkraefte: vorname, nachname, instrument  ·  ← unterrichtsstunden (list + contextual +)
 *   unterrichtsstunden: schueler, lehrkraft, datum_uhrzeit, dauer_minuten, status, notiz  ·  → schueler · → lehrkraefte
 */
import { useState, useMemo, type ReactNode } from 'react';
import type { Schueler, Lehrkraefte, Unterrichtsstunden } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { enrichUnterrichtsstunden } from '@/lib/enrich';
import type { EnrichedUnterrichtsstunden } from '@/types/enriched';
import { useDashboardData } from '@/hooks/useDashboardData';
import {
  useRecordOverlayStack, RecordOverlayHost, RecordHeader,
  type RecordOverlayStack,
} from '@/components/widgets/RecordView';
import { SchuelerDialog, type SchuelerDialogDefaults } from '@/components/dialogs/SchuelerDialog';
import { SchuelerDetails } from '@/components/details/SchuelerDetails';
import { LehrkraefteDialog, type LehrkraefteDialogDefaults } from '@/components/dialogs/LehrkraefteDialog';
import { LehrkraefteDetails } from '@/components/details/LehrkraefteDetails';
import { UnterrichtsstundenDialog, type UnterrichtsstundenDialogDefaults } from '@/components/dialogs/UnterrichtsstundenDialog';
import { UnterrichtsstundenDetails } from '@/components/details/UnterrichtsstundenDetails';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { t, appLabel } from '@/i18n';
import { undoToast } from '@/lib/polish';
import { usePermissions } from '@/lib/permissions';
import { toast } from 'sonner';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import { displayNameOf, displayPart } from '@/lib/journey/rules';
import { formatDate } from '@/lib/formatters';

// The overlay union — one branch per entity, `record` typed the way the data
// flows: Enriched* where enrichment exists, the raw record type otherwise.
// The host resolves enrichment itself; pages pass raw records everywhere.
export type OverlayItem =
  | { type: 'schueler'; record: Schueler }
  | { type: 'lehrkraefte'; record: Lehrkraefte }
  | { type: 'unterrichtsstunden'; record: EnrichedUnterrichtsstunden };

/** The useDashboardData() return — pass it in, never re-fetch inside. */
export type EntityCrudData = ReturnType<typeof useDashboardData>;

export interface EntityCrudOptions {
  /** Per-type overlay footer — the record's next workflow step. */
  /** The action may return a sentence — the reason the step was NOT taken; the overlay shows it under the button. */
  footer?: (top: OverlayItem) => ReactNode | { label: ReactNode; onClick: () => void | string | Promise<void | string> } | undefined;
  placement?: 'side' | 'center';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export interface EntityCrudApi<TRecord, TDefaults> {
  /** Open the create dialog, optionally prefilled (shape-tolerant defaults). */
  openCreate: (defaults?: TDefaults) => void;
  /** Open the edit dialog for a record (recordId + defaults are wired). */
  openEdit: (record: TRecord) => void;
  /** Open the record overlay (raw record is fine — enrichment resolved inside). */
  openDetail: (record: TRecord) => void;
  /** May the signed-in user create/change records of this list? (the
   *  platform's rights — show a „+ Neu“ only when true; openCreate/openEdit
   *  refuse with a notice otherwise). */
  canWrite: boolean;
}

export interface EntityCrud {
  /** The overlay stack for drills: push / pop / replace / close. */
  overlay: RecordOverlayStack<OverlayItem>;
  /** Render ONCE at the end of the page JSX — all dialogs + the overlay host. */
  surfaces: ReactNode;
  schueler: EntityCrudApi<Schueler, SchuelerDialogDefaults>;
  lehrkraefte: EntityCrudApi<Lehrkraefte, LehrkraefteDialogDefaults>;
  unterrichtsstunden: EntityCrudApi<Unterrichtsstunden, UnterrichtsstundenDialogDefaults>;
  /** The display-ready array per entity: Enriched* where an enrich function
   *  exists, the raw array otherwise. One key per entity so no page has to
   *  know which is which. Reuse these; never re-enrich in the page. */
  enriched: { schueler: Schueler[]; lehrkraefte: Lehrkraefte[]; unterrichtsstunden: EnrichedUnterrichtsstunden[] };
}

export function useEntityCrud(data: EntityCrudData, options?: EntityCrudOptions): EntityCrud {
  const overlay = useRecordOverlayStack<OverlayItem>();
  // the platform's rights of the signed-in user (lib/permissions.ts) — unknown = allowed
  const perms = usePermissions();
  const refuse = () => { toast.error(t('perm_denied_title'), { description: t('perm_denied_desc') }); };
  const [schuelerDialog, setSchuelerDialog] = useState<{ defaults?: SchuelerDialogDefaults; editing?: Schueler } | null>(null);
  const [lehrkraefteDialog, setLehrkraefteDialog] = useState<{ defaults?: LehrkraefteDialogDefaults; editing?: Lehrkraefte } | null>(null);
  const [unterrichtsstundenDialog, setUnterrichtsstundenDialog] = useState<{ defaults?: UnterrichtsstundenDialogDefaults; editing?: Unterrichtsstunden } | null>(null);
  const enrichedUnterrichtsstunden = useMemo(() => enrichUnterrichtsstunden(data.unterrichtsstunden, { schuelerMap: data.schuelerMap, lehrkraefteMap: data.lehrkraefteMap }), [data.unterrichtsstunden, data.schuelerMap, data.lehrkraefteMap]);

  function detailSchueler(record: Schueler, push = false) {
    const item: OverlayItem = { type: 'schueler', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitSchueler(fields: Schueler['fields']) {
    const editing = schuelerDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setSchueler(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateSchuelerEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('schueler')} — ${t('crud_updated')}`, async () => {
        data.setSchueler(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateSchuelerEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('schueler', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createSchuelerEntry(fields);
      undoToast(`${appLabel('schueler')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('schueler', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailLehrkraefte(record: Lehrkraefte, push = false) {
    const item: OverlayItem = { type: 'lehrkraefte', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitLehrkraefte(fields: Lehrkraefte['fields']) {
    const editing = lehrkraefteDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setLehrkraefte(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateLehrkraefteEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('lehrkraefte')} — ${t('crud_updated')}`, async () => {
        data.setLehrkraefte(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateLehrkraefteEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('lehrkraefte', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createLehrkraefteEntry(fields);
      undoToast(`${appLabel('lehrkraefte')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('lehrkraefte', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailUnterrichtsstunden(record: Unterrichtsstunden, push = false) {
    const rec = enrichedUnterrichtsstunden.find(r => r.record_id === record.record_id);
    if (!rec) return;
    const item: OverlayItem = { type: 'unterrichtsstunden', record: rec };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitUnterrichtsstunden(fields: Unterrichtsstunden['fields']) {
    const editing = unterrichtsstundenDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setUnterrichtsstunden(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateUnterrichtsstundenEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('unterrichtsstunden')} — ${t('crud_updated')}`, async () => {
        data.setUnterrichtsstunden(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateUnterrichtsstundenEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('unterrichtsstunden', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createUnterrichtsstundenEntry(fields);
      undoToast(`${appLabel('unterrichtsstunden')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('unterrichtsstunden', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  const surfaces = (
    <>
      <SchuelerDialog
        open={schuelerDialog !== null}
        onClose={() => setSchuelerDialog(null)}
        onSubmit={submitSchueler}
        defaultValues={schuelerDialog?.defaults}
        recordId={schuelerDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Schueler']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Schueler']}
      />
      <LehrkraefteDialog
        open={lehrkraefteDialog !== null}
        onClose={() => setLehrkraefteDialog(null)}
        onSubmit={submitLehrkraefte}
        defaultValues={lehrkraefteDialog?.defaults}
        recordId={lehrkraefteDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Lehrkraefte']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Lehrkraefte']}
      />
      <UnterrichtsstundenDialog
        open={unterrichtsstundenDialog !== null}
        onClose={() => setUnterrichtsstundenDialog(null)}
        onSubmit={submitUnterrichtsstunden}
        defaultValues={unterrichtsstundenDialog?.defaults}
        recordId={unterrichtsstundenDialog?.editing?.record_id}
        schuelerList={data.schueler}
        lehrkraefteList={data.lehrkraefte}
        enablePhotoScan={AI_PHOTO_SCAN['Unterrichtsstunden']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Unterrichtsstunden']}
      />
      <RecordOverlayHost
        overlay={overlay}
        placement={options?.placement}
        size={options?.size}
        footer={options?.footer}
        render={(top) => {
          if (top.type === 'schueler') {
            return (
              <>
                <RecordHeader title={displayNameOf('schueler', top.record.fields as Record<string, unknown>) || appLabel('schueler')} subtitle={undefined} />
                <SchuelerDetails
                  record={top.record}
                  unterrichtsstundenList={data.unterrichtsstunden}
                  onOpenUnterrichtsstunden={(r) => detailUnterrichtsstunden(r, true)}
                  onAddUnterrichtsstunden={perms.canWrite('unterrichtsstunden') ? () => setUnterrichtsstundenDialog({ defaults: { schueler: createRecordUrl(APP_IDS.SCHUELER, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'lehrkraefte') {
            return (
              <>
                <RecordHeader title={displayNameOf('lehrkraefte', top.record.fields as Record<string, unknown>) || appLabel('lehrkraefte')} subtitle={undefined} />
                <LehrkraefteDetails
                  record={top.record}
                  unterrichtsstundenList={data.unterrichtsstunden}
                  onOpenUnterrichtsstunden={(r) => detailUnterrichtsstunden(r, true)}
                  onAddUnterrichtsstunden={perms.canWrite('unterrichtsstunden') ? () => setUnterrichtsstundenDialog({ defaults: { lehrkraft: createRecordUrl(APP_IDS.LEHRKRAEFTE, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'unterrichtsstunden') {
            return (
              <>
                <RecordHeader title={displayNameOf('unterrichtsstunden', top.record.fields as Record<string, unknown>) || appLabel('unterrichtsstunden')} subtitle={top.record.fields.datum_uhrzeit ? formatDate(top.record.fields.datum_uhrzeit) : undefined} />
                <UnterrichtsstundenDetails
                  record={top.record}
                  schuelerList={data.schueler}
                  onOpenSchueler={(r) => detailSchueler(r, true)}
                  lehrkraefteList={data.lehrkraefte}
                  onOpenLehrkraefte={(r) => detailLehrkraefte(r, true)}
                />
              </>
            );
          }
          return null;
        }}
        canEdit={(top) => {
          if (top.type === 'schueler') return perms.canWrite('schueler');
          if (top.type === 'lehrkraefte') return perms.canWrite('lehrkraefte');
          if (top.type === 'unterrichtsstunden') return perms.canWrite('unterrichtsstunden');
          return true;
        }}
        onEdit={(top) => {
          overlay.close();
          if (top.type === 'schueler') setSchuelerDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'lehrkraefte') setLehrkraefteDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'unterrichtsstunden') setUnterrichtsstundenDialog({ editing: top.record, defaults: top.record.fields });
        }}
      />
    </>
  );

  return {
    overlay,
    surfaces,
    schueler: {
      openCreate: (defaults?: SchuelerDialogDefaults) => (perms.canWrite('schueler') ? setSchuelerDialog({ defaults }) : refuse()),
      openEdit: (record: Schueler) => (perms.canWrite('schueler') ? setSchuelerDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Schueler) => detailSchueler(record, false),
      canWrite: perms.canWrite('schueler'),
    },
    lehrkraefte: {
      openCreate: (defaults?: LehrkraefteDialogDefaults) => (perms.canWrite('lehrkraefte') ? setLehrkraefteDialog({ defaults }) : refuse()),
      openEdit: (record: Lehrkraefte) => (perms.canWrite('lehrkraefte') ? setLehrkraefteDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Lehrkraefte) => detailLehrkraefte(record, false),
      canWrite: perms.canWrite('lehrkraefte'),
    },
    unterrichtsstunden: {
      openCreate: (defaults?: UnterrichtsstundenDialogDefaults) => (perms.canWrite('unterrichtsstunden') ? setUnterrichtsstundenDialog({ defaults }) : refuse()),
      openEdit: (record: Unterrichtsstunden) => (perms.canWrite('unterrichtsstunden') ? setUnterrichtsstundenDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Unterrichtsstunden) => detailUnterrichtsstunden(record, false),
      canWrite: perms.canWrite('unterrichtsstunden'),
    },
    enriched: { schueler: data.schueler, lehrkraefte: data.lehrkraefte, unterrichtsstunden: enrichedUnterrichtsstunden },
  };
}
