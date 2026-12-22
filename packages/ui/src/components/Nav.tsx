import { NavLink } from 'react-router-dom';
import {
  Bell,
  Building2,
  ClipboardCheck,
  FileText,
  Flag,
  FolderOpen,
  House,
  MessageCircleQuestionMark,
  Mic,
  ScrollText,
  Search,
  Share2,
  Users,
  type LucideIcon,
} from 'lucide-react';

/**
 * One navigation entry, the same in every client.
 *
 * The icon is the one the phone uses for the same place, so moving between a laptop and a
 * phone never means learning a second map. A count appears only when it is above zero: a badge
 * reading 0 is a permanent nag about nothing.
 */
export const NAV_ICON = {
  home: House,
  review: ClipboardCheck,
  questions: MessageCircleQuestionMark,
  missions: Flag,
  voice: Mic,
  notes: FileText,
  search: Search,
  inbox: Bell,
  graph: Share2,
  entities: Users,
  audit: ScrollText,
  folders: FolderOpen,
  organizations: Building2,
} satisfies Record<string, LucideIcon>;

export function NavItem({
  to,
  icon,
  label,
  count,
  end,
}: {
  to: string;
  icon: keyof typeof NAV_ICON;
  label: string;
  count?: number | null;
  end?: boolean;
}) {
  const Icon = NAV_ICON[icon];
  return (
    <NavLink
      to={to}
      end={end ?? false}
      className={({ isActive }) => `nav__link${isActive ? ' nav__link--active' : ''}`}
    >
      <Icon className="nav__icon" size={18} aria-hidden="true" />
      <span className="nav__label">{label}</span>
      {count ? (
        <span className="nav__count">
          <span className="visually-hidden">, </span>
          {count}
          <span className="visually-hidden"> waiting</span>
        </span>
      ) : null}
    </NavLink>
  );
}
