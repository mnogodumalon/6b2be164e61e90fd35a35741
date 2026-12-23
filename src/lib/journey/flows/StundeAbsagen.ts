/**
 * useStundeAbsagenFlow — the plumbing of the flow « Stunde absagen », generated from the plan.
 *
 * Changes `unterrichtsstunden`: the record to change is picked (`flow.pick('unterrichtsstunden')`), the form is prefilled with its values; asks `notiz`; sets `status` itself.
 * The hook OWNS: the form(s) with exactly these fields and the plan's required
 * ingredients, one record search per picked field (columns and filter from
 * the plan), and the submit plan with its fixed and derived values. A page
 * that only calls `flow.submit.run()` cannot write a field the plan does not
 * know — there is no way to spell it.
 *
 * YOU decide what a person notices, through the options:
 *   steps     which wizard step asks which field (default: one step per pick,
 *             then one for the typed fields, then "Prüfen" = step 3)
 *   items     how a search hit is displayed per pick (title, subtitle, status …)
 *   initial   prefills for typed fields
 *   messages  the sentence for an empty required field, per field
 *
 *   const flow = useStundeAbsagenFlow({
 *     steps: { unterrichtsstunden: 1, notiz: 2 },
 *     items: { unterrichtsstunden: r => ({ id: r.id, title: fieldText(r, 'notiz') }) },
 *   });
 *   <IntentWizardShell forms={flow.forms} draftKey={flow.draftKey} …>
 *     // the record this flow changes: <EntitySelectStep {...flow.picks.unterrichtsstunden.select} {...flow.pick('unterrichtsstunden')} />
 *     <Bound form={flow.forms.unterrichtsstunden} name="notiz" />
 *     <StepNav onNext={() => flow.validateStep(n)} />
 *     {!flow.submit.done && <SummaryStep forms={flow.formList} submit={flow.submit} />}
 *     {flow.submit.result && <SuccessStep result={flow.submit.result} forms={flow.formList} submit={flow.submit} undo={flow.undo} />}
 *   </IntentWizardShell>
 */
import { replaceRoute, routeHash } from '@/lib/host';
import { useEffect, useRef, useState } from 'react';
import { readJourneyExtra, writeJourneyExtra } from '@/lib/journey/draft';
import { DOOR_PARENTS, nounOne } from '@/config/plan';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import {
  useStepForm, useJourneySubmit, useRecordSearch,
  fieldText, fieldLookup, fieldLookups, fieldNumber, fieldDate, fieldRef,
  todayIso, nowIso, isEmptyValue, policyFixedValue, withPickPolicy, usePolicyVersion,  type StepForm, type JourneyRecord, type RefContext, type SelectItemLike, type FormValues, type PlanStep, type PlanContext, type SummaryItem,} from '@/lib/journey';
import { servicePort } from '@/services/journeyPort';
import { readOnly } from '@/lib/journey/port';
import { requestWizardStep } from '@/lib/journey/useStepForm';
import { reportReadFailure } from '@/lib/journey/readFailures';
import { pickHint, whereSentence, type PickWhere } from '@/lib/journey/policy';
import { labelOf, optionsOf, type EntityKey } from '@/lib/journey/rules';
import { entityLabel } from '@/lib/journey/rules';

export type StundeAbsagenFieldKey = 'notiz' | 'unterrichtsstunden';

export interface StundeAbsagenForms {
  unterrichtsstunden: StepForm<'unterrichtsstunden'>;
}

// Alias so the option generics stay readable.
type Key = StundeAbsagenFieldKey;

export interface StundeAbsagenFlowOptions {
  /** field → wizard step that asks it; drives „Ändern“ links and answer chips. */
  steps?: Partial<Record<Key, number>>;
  initial?: Partial<Record<Key, unknown>>;
  messages?: Partial<Record<Key, string>>;
  /** How a search hit reads — the card's title/subtitle/status per pick. */
  items?: {
    unterrichtsstunden?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
  };
  /** A page-side narrowing per pick, on top of the plan's filter (J-3): the
   *  questions of the picked event, the open ones — `r => fieldRef(r, 'veranstaltung') === eventId`. */
  where?: {
    unterrichtsstunden?: (record: JourneyRecord) => boolean;
  };
  /** The plan's checks BEFORE the write (custom-block spec, step 2: they had no way into the send — the page may
   *  not call useJourneySubmit next to its hook): fresh reads, the sentence that refuses, or null. */
  check?: (ctx: PlanContext) => Promise<string | null | undefined> | string | null | undefined;
}

const DEFAULT_STEPS: Record<string, number> = {"notiz": 2, "unterrichtsstunden": 1};
/** The door a page of this flow reads through — one stable object, no write on it. */
const flowReadPort = readOnly(servicePort);

export const STUNDEABSAGEN_REVIEW_STEP = 3;
// a label of the plan in the page's language
function labelIn(m: Record<string, string>): string {
  const l = (typeof document !== 'undefined' ? document.documentElement.lang : '') || 'de';
  return m[l.slice(0, 2)] ?? m.de ?? Object.values(m)[0] ?? '';
}
// the counter-action (plan: undo) — what puts the changed record back
const UNDO_SETS: Record<string, unknown> = {"status": "geplant"};

function fromPick<T>(pick: { recordOf(id: string): JourneyRecord | undefined }, form: StepForm, field: string, read: (r: JourneyRecord) => T): T | undefined {
  const id = form.get(field);
  const rec = typeof id === 'string' && id ? pick.recordOf(id) : undefined;
  return rec ? read(rec) : undefined;
}
// local calendar day — the ISO-string of a Date is UTC and flips the date in the evening (J-7)
function isoDaysFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Returns T, not Partial<T>: a Record's index signature is already "maybe
// absent", and Partial<Record<string, string>> does not assign to the
// Record<string, string> useStepForm wants (tsc, live 23.09.2026 — eight
// errors, one per hook, caught only in the sandbox build).
function only<T extends Record<string, unknown>>(obj: T | undefined, keys: string[]): T | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out as T;
}

function hasValues(form: StepForm, keys: readonly string[] = form.keys): boolean {
  return keys.some(k => !isEmptyValue(form.values[k]));
}
// The picked record as `?record=<id>` in the address — a reload or a shared
// address opens the flow on the same record (J-8). replaceState: no navigation.
function mirrorRecordParam(id: string | null): void {
  try {
    const [base, query = ''] = routeHash().split('?');
    const q = new URLSearchParams(query);
    if (id) q.set('record', id); else q.delete('record');
    const qs = q.toString();
    replaceRoute(`${base.slice(1)}${qs ? `?${qs}` : ''}`);
  } catch {
    /* ignore */
  }
}

export function useStundeAbsagenFlow(options: StundeAbsagenFlowOptions = {}) {
  const steps = { ...DEFAULT_STEPS, ...(options.steps ?? {}) } as Record<string, number>;
  const [unterrichtsstundenTargetId, setUnterrichtsstundenTargetId] = useState<string | null>(null);
  const unterrichtsstunden = useStepForm('unterrichtsstunden', {
    fields: ["notiz"],
    steps: only(steps, ["notiz"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["notiz"]),
    messages: only(options.messages as Record<string, string> | undefined, ["notiz"]),
  });
  const forms: StundeAbsagenForms = { unterrichtsstunden };
  // the editor of a list is not a record of its own: the review and the success
  // page read the entries (PlanStep.review), never the half-filled editor
  const formList: StepForm[] = [unterrichtsstunden];
  // The owner's rules after the build (intent-policies.json): a fixed value
  // for a field this flow sets itself, a narrower or wider pick — read at
  // render time, so a change works on the running application.
  usePolicyVersion();
  const searches = {
    unterrichtsstunden: useRecordSearch(servicePort, 'unterrichtsstunden', withPickPolicy('unterrichtsstunden', {
      searchFields: ["notiz"] as never,
      filter: "r.v_status == 'geplant'",
      where: (r: JourneyRecord) => ((fieldLookup(r, "status")?.key ?? null) === "geplant") && (options.where?.unterrichtsstunden?.(r) ?? true),
      toItem: options.items?.unterrichtsstunden as never,
      includeTaken: true,
    })),
  };
  // Whether a pick offers „Neu anlegen“ is the plan's call: off for the record
  // this flow changes, for multi picks, for a catalogue entity and for an
  // entity with its own flow. The page spreads `.select` and writes no `create=`.
  // what the person sees under the search field: the rule that narrows the
  // pick (the owner's, else the plan's) — and the link that changes it
  const hintFor = (key: string, entity: EntityKey, planned: PickWhere | null) => pickHint(key, planned,
    w => whereSentence(w, f => labelOf(entity, f), (f, v) => optionsOf(entity, f).find(o => o.key === String(v))?.label ?? String(v)),
    `#/verwaltung/anwendung?line=intent:stunde-absagen:read:${entity}`);
  // a fixed value the flow sets itself, as a review row with the link that changes it
  const setting = (entity: EntityKey, field: string, value: unknown): SummaryItem => ({
    key: `setting:${entity}.${field}`, label: labelOf(entity, field),
    value: optionsOf(entity, field).find(o => o.key === String(value))?.label ?? String(value ?? ''),
    href: `#/verwaltung/anwendung?line=intent:stunde-absagen:write:${entity}.${field}`,
  });
  const picks = {
    unterrichtsstunden: { ...searches.unterrichtsstunden, select: { ...searches.unterrichtsstunden.select, create: false as boolean, hint: hintFor('unterrichtsstunden', 'unterrichtsstunden', {"conditions": [{"field": "status", "op": "eq", "value": "geplant"}], "mode": "all"} as PickWhere | null) } },
  };

  const plan: PlanStep[] = [
    {
      key: 'unterrichtsstunden', entity: 'unterrichtsstunden', form: unterrichtsstunden, label: nounOne('unterrichtsstunden', entityLabel('unterrichtsstunden')), primary: true,
      updates: () => unterrichtsstundenTargetId ?? undefined,
      // the review names the record this step changes; "Ändern" leads back to its pick
      target: () => unterrichtsstundenTargetId
        ? { key: 'target:unterrichtsstunden', label: nounOne('unterrichtsstunden', entityLabel('unterrichtsstunden')), value: picks.unterrichtsstunden.labelOf(unterrichtsstundenTargetId) ?? unterrichtsstundenTargetId, step: steps.unterrichtsstunden }
        : undefined,
      values: (): FormValues => ({
        status: policyFixedValue('unterrichtsstunden', 'status') ?? "abgesagt",
      }),

      // the review shows what this step sets itself — changeable on „Deine Anwendung“, not here
      settings: () => [setting('unterrichtsstunden', 'status', policyFixedValue('unterrichtsstunden', 'status') ?? "abgesagt")],
    },
  ];

  const submit = useJourneySubmit(servicePort, plan, { draftKey: 'stunde-absagen', ...(options.check ? { check: options.check } : {}), onSuccess: (r) => {
    // EF-51: a created or changed parent record keeps its pair of doors in step (made, closed, reopened)
    for (const [k, rec] of Object.entries(r.records)) {
      const ent = plan.find(s => s.key === k)?.entity;
      if (ent && Object.values(DOOR_PARENTS).some(d => d.entity === ent)) void syncDoorsAfterWrite(ent, rec.id, rec.fields);
    }
  } });

  // A typed field the plan prefills from the picked record (`user:from_pick`),
  // still the person's to change: filled once, only while empty (PV-12)
  const prefillFrom = (pickKey: string, rec: JourneyRecord) => {
    void pickKey; void rec;
  };

  // Opened with `?<field>=<value>` for a field this flow asks — a dashboard
  // link that pre-picks the event, a form that hands the question on (J-2):
  // a typed field takes the value while it is empty (a draft wins), a pick
  // loads the record, takes it into the pick and selects it WITH its name.
  // `initial` with a bare record id gets its name the same way.
  const [linkedParams] = useState(() => new URLSearchParams(routeHash().split('?')[1] ?? ''));
  useEffect(() => {
    let on = true;
    const coerce = (form: StepForm, key: string, raw: string): unknown => {
      const kind = form.rules[key]?.kind;
      if (kind === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : raw; }
      if (kind === 'bool') return raw === 'true' || raw === '1' || raw === 'ja';
      return raw;
    };
    { const v = linkedParams.get('notiz'); if (v !== null && isEmptyValue(unterrichtsstunden.get('notiz'))) (unterrichtsstunden.set as (k: string, v: unknown) => void)('notiz', coerce(unterrichtsstunden, 'notiz', v)); }
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, []);

  /** The record(s) this flow CHANGES: picked through {...flow.picks.<entity>.select} {...flow.pick('<entity>')};
   *  picking prefills the form with the record's current values, and the plan step updates that record. */
  const targets = {
    unterrichtsstunden: {
      selectedId: unterrichtsstundenTargetId,
      onSelect: (id: string) => {
        setUnterrichtsstundenTargetId(id);
        const rec = picks.unterrichtsstunden.recordOf(id);
        if (rec) unterrichtsstunden.reset({ notiz: fieldText(rec, "notiz"), });
        // survives a reload: in the draft's side data, and as `?record=` in the address (J-8)
        writeJourneyExtra('stunde-absagen', 'target:unterrichtsstunden', id);
        mirrorRecordParam(id);
      },
      get record(): JourneyRecord | undefined { return unterrichtsstundenTargetId ? picks.unterrichtsstunden.recordOf(unterrichtsstundenTargetId) : undefined; },
    },
  };
  // Opened for one record — `#/intents/stunde-absagen?record=<id>`, the dashboard's
  // flowActionFor(): that record is the one to change. Loaded, taken into the
  // pick and selected — when this flow may change it at all (the pick's rule).
  // After a reload the pick comes back the same way: from the address, else
  // from the draft's side data (J-8).
  const [linkedId] = useState(() => new URLSearchParams(routeHash().split('?')[1] ?? '').get('record')
    ?? readJourneyExtra<string>('stunde-absagen', 'target:unterrichtsstunden'));
  useEffect(() => {
    if (!linkedId) return;
    let on = true;
    void servicePort.get('unterrichtsstunden', linkedId).then(rec => {
      if (!on || !rec || !((r: JourneyRecord) => (fieldLookup(r, "status")?.key ?? null) === "geplant")(rec)) return;
      reportReadFailure('stunde-absagen:linked', null);
      picks.unterrichtsstunden.adopt(rec);
      targets.unterrichtsstunden.onSelect(rec.id);
      // the link named the record — start after the steps that pick it, without the start screen
      const after = Math.max(...Object.keys(targets).map(k => steps[k] ?? 1)) + 1;
      if (new URLSearchParams(routeHash().split('?')[1] ?? '').get('record') === linkedId) requestWizardStep(after);
    }).catch(() => { if (on) reportReadFailure('stunde-absagen:linked', 'unterrichtsstunden'); });
    return () => { on = false; reportReadFailure('stunde-absagen:linked', null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, [linkedId]);
  /** Props for a single-record pick step: {...flow.picks.x.select} {...flow.pick('x')} */
  const pick = (field: StundeAbsagenFieldKey) => {
    if (field in targets) {
      const t = targets[field as keyof typeof targets];
      return { selectedId: t.selectedId, onSelect: t.onSelect };
    }
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined; recordOf?(id: string): JourneyRecord | undefined }>)[field];
    return {
      selectedId: (typeof owner.get(field) === 'string' ? (owner.get(field) as string) : null) || null,
      // `field as never` collapsed the conditional SetArgs<E, never> to never and
      // no argument was assignable any more (tsc, live 23.09.2026); widen `set`
      // itself instead — the label stays a required third argument.
      onSelect: (id: string) => {
        (owner.set as (k: string, v: unknown, l?: string) => void)(field, id, search?.labelOf(id));
        const rec = search?.recordOf?.(id);
        if (rec) prefillFrom(field, rec);
      },
    };
  };
  /** Props for a multi-record pick step: {...flow.picks.x.select} {...flow.pickMany('x')} */
  const pickMany = (field: StundeAbsagenFieldKey) => {
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined }>)[field];
    return owner.records(field, id => search?.labelOf(id));
  };
  /** Validate every field the wizard asks in step `n` — for StepNav.onNext. */
  const validateStep = (n: number): boolean =>
    formList.every(f => f.validate(f.keys.filter(k => steps[k] === n)))    && Object.entries(targets).every(([k, t]) => steps[k] !== n || !!t.selectedId);
  const reset = () => { submit.reset(); formList.forEach(f => f.reset()); setUnterrichtsstundenTargetId(null); writeJourneyExtra('stunde-absagen', 'target:unterrichtsstunden', null); mirrorRecordParam(null); };

  /** The counter-action of the changed record — `undo={flow.undo}` on <SuccessStep> (PV-15). */
  const flowUndo = unterrichtsstundenTargetId
    ? { label: labelIn({"de": "Absage zur\u00fccknehmen", "en": "Undo cancellation"}), run: async () => {
        const id = unterrichtsstundenTargetId;
        await servicePort.update('unterrichtsstunden', id, UNDO_SETS);
        // the way back is a write like any other: the record's doors follow (a reopened record
        // takes submissions again, EF-58) and the overview re-reads
        if (Object.values(DOOR_PARENTS).some(d => d.entity === 'unterrichtsstunden')) await syncDoorsAfterWrite('unterrichtsstunden', id, UNDO_SETS);
        window.dispatchEvent(new CustomEvent('assistant:data-changed'));
      } }
    : undefined;
  return {
    slug: 'stunde-absagen' as const,
    draftKey: 'stunde-absagen' as const,    undo: flowUndo,    entity: 'unterrichtsstunden' as const,
    form: unterrichtsstunden,
    forms, formList, picks, submit, steps, targets,    reviewStep: STUNDEABSAGEN_REVIEW_STEP,
    pick, pickMany, validateStep, reset,    // the door the hook reads through — for what it does not own: availability
    // (useOccupancy(flow.port, …)), a count (useRecordCount(flow.port, …)). A page
    // importing servicePort next to the hook fails gate 3 (fewo 05.10.2026: the
    // gate taught useOccupancy(servicePort, …) and forbade servicePort at once)
    // READ ONLY (list, count, get): the hook's submit plan is the one way this flow
    // writes — `flow.port.create` / `.update` do not exist, in the type or at runtime.
    port: flowReadPort,
  };
}

export type StundeAbsagenFlow = ReturnType<typeof useStundeAbsagenFlow>;
