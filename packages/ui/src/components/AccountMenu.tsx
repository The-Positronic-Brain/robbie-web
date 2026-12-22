import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, LogOut, Smartphone, UserRound, UserRoundCog, Building2 } from 'lucide-react';
import { useSession } from '../session';
import { isAdministrator, organizationRole } from '../access';

/** Who is signed in, and what they can do about it. A disclosure, not an ARIA menu. */
export function AccountMenu() {
  const { me, client, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.key]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  if (!me) return null;
  return (
    <div
      className="account"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <button
        ref={toggle}
        type="button"
        className="account__toggle"
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={() => setOpen(!open)}
      >
        <UserRound size={18} aria-hidden="true" />
        <span className="visually-hidden">Account: </span>
        <span className="account__name">{me.user.display_name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open ? (
        <ul className="account__menu" id="account-menu">
          <li>
            <Link to="/account">
              <UserRoundCog size={16} aria-hidden="true" /> My account
            </Link>
          </li>
          <li>
            <Link to="/account#devices">
              <Smartphone size={16} aria-hidden="true" /> Pair a device
            </Link>
          </li>
          <li>
            <Link to="/spaces">
              <Building2 size={16} aria-hidden="true" /> Organizations
            </Link>
          </li>
          {isAdministrator(organizationRole(me, client)) ? (
            <li>
              <Link to="/people">
                <UserRound size={16} aria-hidden="true" /> People
              </Link>
            </li>
          ) : null}
          <li>
            <button type="button" onClick={signOut}>
              <LogOut size={16} aria-hidden="true" /> Sign out
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}
