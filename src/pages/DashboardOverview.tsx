import { useMemo, useState } from 'react';
import { addDays, addMinutes, endOfWeek, format, isSameDay, isWithinInterval, parseISO, startOfWeek } from 'date-fns';
import { IconCalendarPlus, IconCalendarOff, IconCalendarEvent, IconCalendarX, IconClockExclamation } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { flowActionFor, countOf } from '@/config/plan';
import type { EnrichedUnterrichtsstunden } from '@/types/enriched';
import { appLabel, dateFnsLocale, tx } from '@/i18n';
import { gruss, namen, useClock } from '@/lib/polish';
import { Button } from '@/components/ui/button';
import { DashboardGrid } from '@/components/DashboardGrid';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { WorkList } from '@/components/WorkList';
import { CalendarWidget, type CalendarEvent } from '@/components/widgets/CalendarWidget';

type Filter = 'all' | 'geplant' | 'abgesagt' | 'heute';

const goTo = (hash: string) => { window.location.hash = hash; };

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const crud = useEntityCrud(data, {
    footer: (top) => {
      if (top.type !== 'unterrichtsstunden') return undefined;
      if (top.record.fields.status?.key !== 'geplant') return undefined;
      const go = flowActionFor('unterrichtsstunden', 'status', top.record.record_id, 'abgesagt');
      return go ? { label: tx('Stunde absagen'), onClick: go } : undefined;
    },
  });
  const stunden: EnrichedUnterrichtsstunden[] = crud.enriched.unterrichtsstunden;
  const clock = useClock();
  const [filter, setFilter] = useState<Filter>('all');

  const weekStart = startOfWeek(clock, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(clock, { weekStartsOn: 1 });
  const nextStart = addDays(weekStart, 7);
  const nextEnd = addDays(weekEnd, 7);

  const dated = useMemo(
    () => stunden.filter(s => !!s.fields.datum_uhrzeit).map(s => ({ s, d: parseISO(s.fields.datum_uhrzeit!) })),
    [stunden],
  );
  const sortByDate = (a: { d: Date }, b: { d: Date }) => a.d.getTime() - b.d.getTime();

  const week = dated.filter(x => isWithinInterval(x.d, { start: weekStart, end: weekEnd })).sort(sortByDate);
  const weekPlanned = week.filter(x => x.s.fields.status?.key === 'geplant');
  const weekCancelled = week.filter(x => x.s.fields.status?.key === 'abgesagt');
  const today = week.filter(x => isSameDay(x.d, clock) && x.s.fields.status?.key !== 'abgesagt');
  const nextWeek = dated
    .filter(x => isWithinInterval(x.d, { start: nextStart, end: nextEnd }) && x.s.fields.status?.key === 'geplant')
    .sort(sortByDate);
  const open = dated
    .filter(x => x.d < clock && x.s.fields.status?.key === 'geplant')
    .sort(sortByDate);

  const shown = useMemo(() => {
    return dated.filter(x => {
      const k = x.s.fields.status?.key;
      if (filter === 'geplant') return k === 'geplant';
      if (filter === 'abgesagt') return k === 'abgesagt';
      if (filter === 'heute') return isSameDay(x.d, clock) && k !== 'abgesagt';
      return true;
    });
  }, [dated, filter, clock]);

  const events: CalendarEvent[] = shown.map(({ s, d }) => {
    const k = s.fields.status?.key;
    return {
      id: `unterrichtsstunden:${s.record_id}`,
      start: format(d, "yyyy-MM-dd'T'HH:mm"),
      end: format(addMinutes(d, s.fields.dauer_minuten ?? 45), "yyyy-MM-dd'T'HH:mm"),
      title: s.schuelerName || tx('Ohne Schüler'),
      subtitle: s.lehrkraftName,
      tone: k === 'abgesagt' ? 'default' : k === 'stattgefunden' ? 'success' : 'primary',
    };
  });

  const cancelAction = (id: string) => {
    const go = flowActionFor('unterrichtsstunden', 'status', id, 'abgesagt');
    return go ? { label: tx('Absagen'), onClick: go } : undefined;
  };
  const timeLine = (d: Date, s: EnrichedUnterrichtsstunden) => (
    <span className="text-muted-foreground">
      {format(d, 'EEE d.M. HH:mm', { locale: dateFnsLocale() })} · {s.lehrkraftName}
    </span>
  );

  const names = namen(weekPlanned.map(x => x.s.schuelerName));
  let context: string;
  if (weekPlanned.length > 0) {
    context = tx`Diese Woche haben ${names} Unterricht — ${countOf('unterrichtsstunden', weekPlanned.length, appLabel('unterrichtsstunden'))} geplant.`;
  } else if (nextWeek.length > 0) {
    context = tx`Diese Woche ist nichts mehr geplant — nächste Woche kommen ${namen(nextWeek.map(x => x.s.schuelerName))}.`;
  } else {
    context = tx`Noch keine Stunden in Sicht — plane die nächste Unterrichtsstunde.`;
  }

  const byId = (id: string) => stunden.find(s => s.record_id === id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{gruss(clock)}</h1>
          <p className="text-sm text-muted-foreground">{context}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => goTo('#/intents/stunde-planen')}>
            <IconCalendarPlus size={16} className="shrink-0" />
            {tx('Stunde planen')}
          </Button>
          <Button variant="outline" onClick={() => goTo('#/intents/stunde-absagen')}>
            <IconCalendarOff size={16} className="shrink-0" />
            {tx('Stunde absagen')}
          </Button>
        </div>
      </div>

      <DashboardGrid
        variant="wide"
        kpis={
          <StatStrip>
            <StatStripItem
              title={tx('Heute')}
              value={today.length}
              icon={<IconCalendarEvent size={18} className="text-muted-foreground" />}
              onClick={() => setFilter(f => (f === 'heute' ? 'all' : 'heute'))}
              active={filter === 'heute'}
            />
            <StatStripItem
              title={tx('Geplant diese Woche')}
              value={weekPlanned.length}
              tone={weekPlanned.length > 0 ? 'primary' : 'default'}
              icon={<IconCalendarEvent size={18} className="text-muted-foreground" />}
              onClick={() => setFilter(f => (f === 'geplant' ? 'all' : 'geplant'))}
              active={filter === 'geplant'}
            />
            <StatStripItem
              title={tx('Abgesagt')}
              value={weekCancelled.length}
              tone={weekCancelled.length > 0 ? 'warning' : 'default'}
              icon={<IconCalendarX size={18} className="text-muted-foreground" />}
              onClick={() => setFilter(f => (f === 'abgesagt' ? 'all' : 'abgesagt'))}
              active={filter === 'abgesagt'}
            />
          </StatStrip>
        }
        primary={
          <CalendarWidget
            events={events}
            defaultView="week"
            locale={dateFnsLocale()}
            dayStartHour={8}
            dayEndHour={21}
            onEventClick={ev => {
              const r = byId(ev.id.split(':')[1] ?? '');
              if (r) crud.unterrichtsstunden.openDetail(r);
            }}
            onEmptyClick={crud.unterrichtsstunden.canWrite ? (date => {
              crud.unterrichtsstunden.openCreate({
                datum_uhrzeit: format(date, "yyyy-MM-dd'T'HH:mm"),
                status: 'geplant',
              });
            }) : undefined}
            renderEvent={ev => (
              <div
                className={`truncate rounded-md px-2 py-1 text-xs ${
                  ev.tone === 'default'
                    ? 'bg-muted text-muted-foreground line-through'
                    : ev.tone === 'success'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-accent text-accent-foreground'
                }`}
              >
                <span className="font-medium">{ev.title}</span>
                {ev.subtitle ? <span> · {ev.subtitle}</span> : null}
              </div>
            )}
          />
        }
        aside={
          <>
            <WorkList
              title={tx('Noch offen — Stunde war schon')}
              items={open.slice(0, 20).map(({ s, d }) => ({
                id: s.record_id,
                title: s.schuelerName || tx('Ohne Schüler'),
                secondLine: (
                  <>
                    <span className="font-medium text-amber-600">{tx('Status klären')}</span>
                    <span className="text-muted-foreground"> · {format(d, 'EEE d.M. HH:mm', { locale: dateFnsLocale() })}</span>
                  </>
                ),
                action: crud.unterrichtsstunden.canWrite
                  ? { label: tx('Bearbeiten'), onClick: () => crud.unterrichtsstunden.openEdit(s) }
                  : undefined,
              }))}
              onItemClick={id => { const r = byId(id); if (r) crud.unterrichtsstunden.openDetail(r); }}
              empty={{ text: tx('Alle vergangenen Stunden sind abgeschlossen.') }}
            />
            <WorkList
              title={tx('Nächste Woche')}
              items={nextWeek.slice(0, 20).map(({ s, d }) => ({
                id: s.record_id,
                title: s.schuelerName || tx('Ohne Schüler'),
                secondLine: timeLine(d, s),
                action: cancelAction(s.record_id),
              }))}
              onItemClick={id => { const r = byId(id); if (r) crud.unterrichtsstunden.openDetail(r); }}
              empty={{
                text: tx('Nächste Woche ist noch nichts geplant.'),
                action: { label: tx('Stunde planen'), onClick: () => goTo('#/intents/stunde-planen') },
              }}
            />
          </>
        }
      />
      {crud.surfaces}
    </div>
  );
}
