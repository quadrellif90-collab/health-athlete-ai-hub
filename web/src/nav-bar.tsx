import type { KeyboardEvent, ReactNode } from 'react';
import { NAV_ITEMS, PROFILE_SECTIONS } from './nav.mjs';

type Any = Record<string, any>;

// Icone a linea in stile Pulse: nessun font esterno, ereditano il colore del testo.
const ICONS: Record<string, ReactNode> = {
  today: <><path d="M3.5 10.6 12 3.5l8.5 7.1" /><path d="M5.7 9.4V20h12.6V9.4" /><path d="M10 20v-5h4v5" /></>,
  training: <><path d="M6.5 7.5v9" /><path d="M3.5 9.5v5" /><path d="M17.5 7.5v9" /><path d="M20.5 9.5v5" /><path d="M6.5 12h11" /></>,
  nutrition: <><path d="M12 7.2c-2.9-2-7 .3-7 4.8 0 4.5 3 8.5 7 8.5s7-4 7-8.5c0-4.5-4.1-6.8-7-4.8Z" /><path d="M12 7.2c0-2 1.2-3.6 3.3-4.2" /></>,
  body: <><path d="M20.4 12.7 12 21l-8.4-8.3a5 5 0 0 1 7.1-7.1l1.3 1.3 1.3-1.3a5 5 0 0 1 7.1 7.1Z" /></>,
  profile: <><circle cx="12" cy="8.2" r="3.5" /><path d="M4.8 20c.8-3.6 3.7-5.5 7.2-5.5s6.4 1.9 7.2 5.5" /></>,
  coach: <><path d="M4.5 5.5h15v9.5H9.5l-5 4V5.5Z" /><path d="M8.5 9.2h7M8.5 12h4.5" /></>,
  connect: <><path d="M9 3.5v4.5M15 3.5v4.5" /><path d="M7 8h10v3.2a5 5 0 0 1-10 0V8Z" /><path d="M12 16.2V20.5" /></>,
  team: <><circle cx="9" cy="8.6" r="3.2" /><path d="M3.2 20c.5-3.4 2.8-5.2 5.8-5.2s5.3 1.8 5.8 5.2" /><path d="M15.5 5.8a3 3 0 0 1 0 5.6" /><path d="M17.8 15.1c1.5.8 2.4 2.2 2.7 4.2" /></>,
  appearance: <><circle cx="12" cy="12" r="3.7" /><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" /></>,
  back: <><path d="m14.5 5.5-6.5 6.5 6.5 6.5" /></>,
  arrow: <><path d="m9.5 5.5 6.5 6.5-6.5 6.5" /></>,
};

export function NavIcon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name] || null}
    </svg>
  );
}

/** Barra in basso fissa: Oggi, Allenamento, Nutrizione, Corpo e Profilo. */
export function BottomNav({ tab, onSelect, onKeyNav, onPreload }: { tab: string; onSelect: (id: string) => void; onKeyNav: (event: KeyboardEvent<HTMLDivElement>) => void; onPreload?: (id: string) => void }) {
  return (
    <nav className="bottom-nav" aria-label="Sezioni">
      <div className="rail-brand">Health Athlete <span>AI Hub</span></div>
      <div className="nav-inner" role="tablist" aria-label="Sezioni" onKeyDown={onKeyNav}>
        {NAV_ITEMS.map((item: Any) => {
          const active = tab === item.id;
          const prime = () => onPreload?.(item.id);
          return (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              className={active ? 'active' : ''}
              onPointerEnter={prime}
              onPointerDown={prime}
              onTouchStart={prime}
              onFocus={prime}
              onClick={() => onSelect(item.id)}
            >
              <NavIcon name={item.id} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Profilo: Hub con Coach, Integrazioni, Squadra e Aspetto. */
export function ProfileHub({ onOpen }: { onOpen: (section: string) => void }) {
  return (
    <section>
      <div className="view-head"><p className="kicker">ACCOUNT E SEZIONI</p><h1>Profilo.</h1><p>Coach, integrazioni, squadra e aspetto, tutto da qui.</p></div>
      <div className="card profile-hub">
        {PROFILE_SECTIONS.map((section: Any) => (
          <button key={section.id} type="button" className="profile-link" onClick={() => onOpen(section.id)}>
            <span className="profile-link-icon" aria-hidden="true"><NavIcon name={section.id} /></span>
            <span className="profile-link-text"><strong>{section.label}</strong><span>{section.hint}</span></span>
            <span className="profile-link-arrow" aria-hidden="true"><NavIcon name="arrow" /></span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Ritorno da Coach, Integrazioni o Squadra all'hub Profilo. */
export function ProfileBack({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="btn small profile-back" onClick={onBack} aria-label="Torna a Profilo">
      <NavIcon name="back" />
      <span>Profilo</span>
    </button>
  );
}
