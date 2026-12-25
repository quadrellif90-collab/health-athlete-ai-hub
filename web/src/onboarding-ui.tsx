import { useState } from 'react';
import { buildOnboarding, readOnboardingHidden, writeOnboardingHidden } from './onboarding.mjs';

type Any = Record<string, any>;

function deviceStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch { return null; }
}

/**
 * Scheda «Primi passi» di Oggi: progresso reale, solo passi mancanti con la
 * loro azione, chiusura/ripristino sul dispositivo e scomparsa a checklist
 * completata. Non tocca lo stato dell’account.
 */
export function FirstStepsCard({ state, me, onAction }: { state: Any; me: Any; onAction: (target: string) => void }) {
  const [hidden, setHidden] = useState(() => readOnboardingHidden(deviceStorage()));
  const summary = buildOnboarding({ state, me });
  if (summary.allDone) return null;

  function hide() {
    writeOnboardingHidden(deviceStorage(), true);
    setHidden(true);
  }
  function restore() {
    writeOnboardingHidden(deviceStorage(), false);
    setHidden(false);
  }

  if (hidden) {
    return (
      <article className="card onboarding-restore" aria-label="Primi passi nascosti">
        <div className="onboarding-restore-copy">
          <span className="kicker">Primi passi</span>
          <p className="mini">Checklist nascosta · {summary.completed} di {summary.total} completati.</p>
        </div>
        <button className="btn small" type="button" onClick={restore}>Ripristina Primi passi</button>
      </article>
    );
  }

  return (
    <article className="card onboarding-card" aria-labelledby="onboarding-title">
      <div className="card-head onboarding-head">
        <div>
          <span className="kicker">Avvio</span>
          <h2 className="onboarding-title" id="onboarding-title">Primi passi</h2>
        </div>
        <button className="btn small" type="button" onClick={hide} aria-label="Nascondi Primi passi">Nascondi</button>
      </div>
      <p className="hint onboarding-intro">Completa questi passi per preparare Oggi e i tuoi target.</p>
      <div className="onboarding-progress">
        <div
          className="progress"
          role="progressbar"
          aria-label="Progresso dei primi passi"
          aria-valuemin={0}
          aria-valuemax={summary.total}
          aria-valuenow={summary.completed}
          aria-valuetext={`${summary.completed} di ${summary.total} completati`}
        >
          <span style={{ width: `${summary.percent}%` }} />
        </div>
        <span className="mini">{summary.completed} di {summary.total} completati</span>
      </div>
      <ol className="onboarding-steps">
        {summary.pending.map((step) => (
          <li className="onboarding-step" key={step.id}>
            <div className="onboarding-step-copy">
              <strong>{step.title}</strong>
              <p>{step.description}</p>
            </div>
            <button className="btn small primary" type="button" onClick={() => onAction(step.target)}>{step.actionLabel}</button>
          </li>
        ))}
      </ol>
    </article>
  );
}

/** Stato vuoto uniforme per le sezioni principali: indicazione chiara e pulsante per iniziare. */
export function EmptyState({ title, description, actionLabel, onAction, className = '' }: { title: string; description: string; actionLabel: string; onAction: () => void; className?: string }) {
  return (
    <div className={`card empty empty-state${className ? ` ${className}` : ''}`}>
      <strong>{title}</strong>
      <p>{description}</p>
      <button className="btn primary" type="button" onClick={onAction}>{actionLabel}</button>
    </div>
  );
}
