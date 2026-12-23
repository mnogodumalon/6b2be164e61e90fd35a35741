/**
 * Stunde planen — 5-Schritt-Wizard.
 * Steps: 1) Schüler wählen → 2) Lehrkraft wählen → 3) Datum, Uhrzeit & Dauer → 4) Notiz → 5) Prüfen & speichern.
 * Reads: schueler, lehrkraefte, unterrichtsstunden (Überschneidungs-Check). Writes: unterrichtsstunden (status fest „geplant“).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useRef } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldLookup, fieldRef, refFilter } from '@/lib/journey';
import type { StepForm } from '@/lib/journey';
import { useStundePlanenFlow } from '@/lib/journey/flows/StundePlanen';
import { tx } from '@/i18n';
import { useState } from 'react';

export default function StundePlanenPage() {
  const [step, setStep] = useState(1);
  const formRef = useRef<StepForm | null>(null);

  const flow = useStundePlanenFlow({
    steps: { schueler: 1, lehrkraft: 2, datum_uhrzeit: 3, dauer_minuten: 3, notiz: 4 },
    items: {
      schueler: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldText(r, 'email'),
      }),
      lehrkraft: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldText(r, 'instrument'),
      }),
    },
    check: async ctx => {
      const form = formRef.current;
      const lehrkraft = form?.get('lehrkraft');
      const termin = form?.get('datum_uhrzeit');
      if (typeof lehrkraft !== 'string' || typeof termin !== 'string' || !lehrkraft || !termin) return null;
      const stunden = await ctx.port.list('unterrichtsstunden', { filter: refFilter('lehrkraft', lehrkraft) });
      const clash = stunden.some(s => {
        const key = fieldLookup(s, 'status')?.key;
        if (key === 'abgesagt' || key === 'stattgefunden') return false;
        if (fieldRef(s, 'lehrkraft') !== lehrkraft) return false;
        return String(s.fields.datum_uhrzeit ?? '').slice(0, 16) === termin.slice(0, 16);
      });
      return clash ? tx('Die Lehrkraft hat zu dieser Zeit schon eine Stunde.') : null;
    },
  });
  formRef.current = flow.forms.unterrichtsstunden;
  const form = flow.forms.unterrichtsstunden;

  return (
    <IntentWizardShell
      title={tx('Stunde planen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Eine neue Unterrichtsstunde ohne Überschneidung der Lehrkraft anlegen.'),
        needs: [tx('Schüler'), tx('Lehrkraft'), tx('Datum, Uhrzeit und Dauer')],
      }}
    >
      <WizardStep label={tx('Schüler')} description={tx('Wer nimmt an der Stunde teil?')}>
        <EntitySelectStep
          {...flow.picks.schueler.select}
          {...flow.pick('schueler')}
          searchPlaceholder={tx('Name oder E-Mail …')}
        />
      </WizardStep>
      <WizardStep label={tx('Lehrkraft')} description={tx('Wer unterrichtet?')} needs={['schueler']}>
        <EntitySelectStep
          {...flow.picks.lehrkraft.select}
          {...flow.pick('lehrkraft')}
          searchPlaceholder={tx('Name oder Instrument …')}
        />
      </WizardStep>
      <WizardStep label={tx('Termin')} description={tx('Wann und wie lange dauert die Stunde?')} needs={['lehrkraft']}>
        <div className="space-y-4">
          <Bound form={form} name="datum_uhrzeit" />
          <Bound form={form} name="dauer_minuten" hint={tx('z. B. 30, 45 oder 60')} />
          <StepNav
            onBack={() => setStep(2)}
            onNext={() => flow.validateStep(3)}
            nextStepLabel={tx('Notiz')}
          />
        </div>
      </WizardStep>
      <WizardStep label={tx('Notiz')} description={tx('Optional: etwas, das du zur Stunde festhalten möchtest.')}>
        <div className="space-y-4">
          <Bound form={form} name="notiz" rows={4} />
          <StepNav
            onBack={() => setStep(3)}
            onNext={() => flow.validateStep(4)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>
      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Status'), value: tx('Geplant') }]}
            whatHappensNext={tx('Die Stunde erscheint sofort im Stundenplan der Lehrkraft.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Stunde absagen'), href: '#/intents/stunde-absagen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
