import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { BrandMark } from './Glyph';
import { AccountMenu } from './AccountMenu';

const VIEWS: Record<string, string> = {
  '': 'Home',
  review: 'Review',
  questions: 'Open questions',
  missions: 'Missions',
  inbox: 'Inbox',
  voice: 'Voice notes',
  notes: 'Notes',
  suggestions: 'Suggestions',
  search: 'Search',
  graph: 'Belief map',
  entities: 'Entities',
  audit: 'Audit',
  spaces: 'Spaces',
  people: 'People',
  account: 'Account',
  bridge: 'Folders',
};

/**
 * The frame of the navigation, the same in every client: a sidebar, and on a narrow screen a bar
 * with one button that names the current view and opens the rest. A disclosure, not an ARIA menu.
 */
export function SideNav({ footnote, children }: { footnote: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLElement>(null);
  const location = useLocation();
  const view = VIEWS[location.pathname.split('/')[1] ?? ''] ?? 'Home';

  useEffect(() => setOpen(false), [location.key]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return (
    <nav
      className="sidebar"
      aria-label="Main"
      ref={root}
      onBlur={(event) => {
        // Tabbing out must not leave the list lying over what has the focus.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) setOpen(false);
      }}
      onKeyDown={(event) => {
        // The account menu inside handles its own Escape first.
        if (event.key !== 'Escape' || !open || event.defaultPrevented) return;
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <div className="sidebar__brand">
        <BrandMark size={32} />
        <div className="sidebar__name">
          <div className="sidebar__wordmark">Robbie</div>
          <div className="sidebar__tagline">Positronic Brain</div>
        </div>
      </div>

      <button
        ref={toggle}
        type="button"
        className="sidebar__toggle"
        aria-expanded={open}
        aria-controls="main-views"
        onClick={() => setOpen(!open)}
      >
        {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
        <span className="visually-hidden">Menu, current view: </span>
        <span className="sidebar__current">{view}</span>
      </button>

      <div className="sidebar__foot" onClick={() => setOpen(false)}>
        <AccountMenu />
        <span>{footnote}</span>
      </div>

      {/* Choosing a view closes the list, the one already shown included. */}
      <div
        className="sidebar__body"
        id="main-views"
        data-open={open}
        onClick={(event) => {
          if ((event.target as Element).closest('a')) setOpen(false);
        }}
      >
        {children}
      </div>
    </nav>
  );
}
