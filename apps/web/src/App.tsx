import { Route, Routes } from 'react-router-dom';
import {
  Attention,
  Audit,
  Entities,
  BrandMark,
  Graph,
  ErrorNote,
  Home,
  Connecting,
  Mission,
  Missions,
  NavItem,
  Notes,
  Questions,
  Review,
  Search,
  SessionProvider,
  VoiceNotes,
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
  const { status, me, error, signOut } = useSession();

  if (status === 'signed-out') return <SignIn />;
  if (status === 'error') {
    return (
      <div className="signin">
        <div className="signin__card stack">
          <h1>Could not sign in</h1>
          <ErrorNote error={new Error(error ?? 'Unknown error')} />
          <button className="btn" onClick={signOut}>
            Try a different token
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        {status === 'loading' || !me ? (
          <Connecting />
        ) : (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/missions" element={<Missions />} />
            <Route path="/questions" element={<Questions />} />
            <Route path="/missions/:missionId" element={<Mission />} />
            <Route path="/review" element={<Review />} />
            <Route path="/voice" element={<VoiceNotes />} />
            <Route path="/notes" element={<Notes />} />
            <Route path="/search" element={<Search />} />
            <Route path="/inbox" element={<Attention />} />
            <Route path="/graph" element={<Graph />} />
            <Route path="/entities" element={<Entities />} />
            <Route path="/audit" element={<Audit />} />
          </Routes>
        )}
      </main>
    </div>
  );
}

function Sidebar() {
  const { me, signOut } = useSession();
  const pending = useReviewCount();
  const unread = useUnreadCount();

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="sidebar__brand">
        <BrandMark size={32} />
        <div>
          <div className="sidebar__wordmark">Robbie</div>
          <div className="sidebar__tagline">Positronic Brain</div>
        </div>
      </div>

      <div className="nav">
        <NavItem to="/" end icon="home" label="Home" />
        <NavItem to="/review" icon="review" label="Review" count={pending} />
        <NavItem to="/questions" icon="questions" label="Open questions" />
        <NavItem to="/missions" icon="missions" label="Missions" />
        <NavItem to="/inbox" icon="inbox" label="Inbox" count={unread} />
      </div>

      <p className="zone">Notes</p>
      <div className="nav">
        <NavItem to="/voice" icon="voice" label="Voice notes" />
        <NavItem to="/notes" icon="notes" label="Text notes" />
      </div>

      <p className="zone">What Robbie knows</p>
      <div className="nav">
        <NavItem to="/search" icon="search" label="Search" />
        <NavItem to="/graph" icon="graph" label="Belief map" />
        <NavItem to="/entities" icon="entities" label="Entities" />
        <NavItem to="/audit" icon="audit" label="Audit" />
      </div>

      {/* Which spaces this session can reach. Scope is explicit in the API (§3.6), so it is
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

      <div className="sidebar__foot">
        <span className="sidebar__who">{me?.user.display_name}</span>
        <span>{me?.organizations[0]?.name ?? ''}</span>
        <button className="btn btn--small btn--on-navy" onClick={signOut}>
          Sign out
        </button>
      </div>
    </nav>
  );
}
