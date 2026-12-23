/**
 * Stunde absagen — 3-Schritt-Wizard.
 * Steps: 1) Geplante Stunde auswählen → 2) Optional Grund in der Notiz festhalten → 3) Absage bestätigen.
 * Reads: unterrichtsstunden (nur geplante). Writes: unterrichtsstunden (status=abgesagt, notiz) via flow.submit.
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldDate, fieldNumber } from '@/lib/journey';
import { useStundeAbsagenFlow } from '@/lib/journey/flows/StundeAbsagen';
import { tx } from '@/i18n';

function whenText(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy HH:mm');
  } catch {
    return iso;
  }
}

export default function StundeAbsagenPage() {
  const [step, setStep] = useState(1);
  const flow = useStundeAbsagenFlow({
    steps: { unterrichtsstunden: 1, notiz: 2 },
    items: {
      unterrichtsstunden: (r, ctx) => {
        const dauer = fieldNumber(r, 'dauer_minuten');
        const lehrkraft = ctx.ref('lehrkraft');
        return {
          id: r.id,
          title: `${ctx.ref('schueler') ?? tx('Ohne Schüler')} · ${whenText(fieldDate(r, 'datum_uhrzeit'))}`,
          subtitle: [lehrkraft, dauer != null ? `${dauer} min` : null].filter(Boolean).join(' · '),
        };
      },
    },
  });

  return (
    <IntentWizardShell
      title={tx('Stunde absagen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Eine geplante Unterrichtsstunde absagen und optional den Grund festhalten.'),
        needs: [tx('Die geplante Stunde')],
      }}
    >
      <WizardStep label={tx('Stunde')} description={tx('Welche geplante Stunde fällt aus?')}>
        <EntitySelectStep
          {...flow.picks.unterrichtsstunden.select}
          {...flow.pick('unterrichtsstunden')}
          searchPlaceholder={tx('Stunde suchen …')}
          emptyText={tx('Es gibt keine geplante Stunde, die abgesagt werden kann.')}
        />
      </WizardStep>
      <WizardStep label={tx('Grund')} description={tx('Optional: Warum fällt die Stunde aus?')}>
        <div className="space-y-4">
          <Bound form={flow.forms.unterrichtsstunden} name="notiz" rows={4} hint={tx('Optional, z. B. Krankheit oder Terminänderung')} />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>
      <WizardStep label={tx('Prüfen')} description={tx('Alles richtig? Dann sagst du die Stunde jetzt ab.')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Neuer Status'), value: tx('Abgesagt') }]}
            whatHappensNext={tx('Die Stunde wird auf „abgesagt“ gesetzt. Du kannst die Absage danach zurücknehmen.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          title={tx('Stunde abgesagt')}
          actions={{ copy: false, print: false }}
          next={[
            { label: tx('Weitere Stunde absagen'), onClick: () => { flow.reset(); setStep(1); } },
            { label: tx('Stunde planen'), href: '#/intents/stunde-planen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
