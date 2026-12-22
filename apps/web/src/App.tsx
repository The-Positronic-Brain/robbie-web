import { Route, Routes } from 'react-router-dom';
import {
  Attention,
  Audit,
  Entities,
  Graph,
  Home,
  Account,
  Connecting,
  People,
  SessionGate,
  Spaces,
  Mission,
  Missions,
  NavItem,
  NotesRoute,
  NotesNavItems,
  NotePage,
  Suggestions,
  Questions,
  Review,
  Search,
  SessionProvider,
  SideNav,
  VoiceRoute,
  useReviewCount,
  useSession,
  useUnreadCount,
} from '@robbie-brain/ui';
import { webSessionAdapter } from './lib/web-session';
import { SignIn } from './views/SignIn';

export function App() {
  return (
    <SessionProvider adapter={webSessionAdapter}>
      <Shell />
    </SessionProvider>
  );
}

function Shell() {
  return (
    <SessionGate signIn={<SignIn />}>
      <Workspace />
    </SessionGate>
  );
}

function Workspace() {
  const { me } = useSession();

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        {!me ? (
          <Connecting />
        ) : (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/missions" element={<Missions />} />
            <Route path="/questions" element={<Questions />} />
            <Route path="/missions/:missionId" element={<Mission />} />
            <Route path="/review" element={<Review />} />
            <Route path="/voice" element={<VoiceRoute />} />
            <Route path="/notes" element={<NotesRoute />} />
            <Route path="/notes/:noteId" element={<NotePage />} />
            <Route path="/suggestions" element={<Suggestions />} />
            <Route path="/search" element={<Search />} />
            <Route path="/inbox" element={<Attention />} />
            <Route path="/graph" element={<Graph />} />
            <Route path="/entities" element={<Entities />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/spaces" element={<Spaces />} />
            <Route path="/people" element={<People />} />
            <Route path="/account" element={<Account />} />
          </Routes>
        )}
      </main>
    </div>
  );
}

function Sidebar() {
  const { me } = useSession();
  const pending = useReviewCount();
  const unread = useUnreadCount();

  return (
    <SideNav>
      <div className="nav">
        <NavItem to="/" end icon="home" label="Home" />
        <NavItem to="/review" icon="review" label="Review" count={pending} />
        <NavItem to="/questions" icon="questions" label="Open questions" />
        <NavItem to="/missions" icon="missions" label="Missions" />
        <NavItem to="/inbox" icon="inbox" label="Inbox" count={unread} />
      </div>

      <p className="zone">Notes</p>
      <div className="nav">
        <NotesNavItems />
      </div>

      <p className="zone">What Robbie knows</p>
      <div className="nav">
        <NavItem to="/search" icon="search" label="Search" />
        <NavItem to="/graph" icon="graph" label="Belief map" />
        <NavItem to="/entities" icon="entities" label="Entities" />
        <NavItem to="/audit" icon="audit" label="Audit" />
        <NavItem to="/spaces" icon="organizations" label="Organizations" />
      </div>

      {/* What this session can read. Scope is explicit in the API (§3.6), so it is
          explicit here too: a reader should never have to guess what a search covered. */}
      {me && me.spaces.length > 0 ? (
        <div className="sidebar__scope">
          <p className="sidebar__scopetitle">Reading from</p>
          <ul className="sidebar__spaces">
            {me.spaces.map((space) => (
              <li key={space.id}>{space.name}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </SideNav>
  );
}
