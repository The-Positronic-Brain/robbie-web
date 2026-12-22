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
import { desktopSessionAdapter } from './lib/desktop-session';
import { Connect } from './views/Connect';
import { BridgeView } from './views/Bridge';
import { FolderView } from './views/FolderView';

export function App() {
  return (
    <SessionProvider adapter={desktopSessionAdapter}>
      <Shell />
    </SessionProvider>
  );
}

function Shell() {
  return (
    <SessionGate signIn={<Connect />}>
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
            <Route path="/inbox" element={<Attention />} />
            <Route path="/missions/:missionId" element={<Mission />} />
            <Route path="/review" element={<Review />} />
            <Route path="/voice" element={<VoiceRoute />} />
            <Route path="/notes" element={<NotesRoute />} />
            <Route path="/notes/:noteId" element={<NotePage />} />
            <Route path="/suggestions" element={<Suggestions />} />
            <Route path="/search" element={<Search />} />
            <Route path="/graph" element={<Graph />} />
            <Route path="/entities" element={<Entities />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/spaces" element={<Spaces />} />
            <Route path="/people" element={<People />} />
            <Route path="/account" element={<Account />} />
            <Route path="/bridge" element={<BridgeView />} />
            <Route path="/bridge/:folderId" element={<FolderView />} />
          </Routes>
        )}
      </main>
    </div>
  );
}

/**
 * The navigation is split in two, and the split is the point.
 *
 * Everything above "This computer" is the brain: state held by the server, reachable from any
 * client. Everything below it is this machine, and is reachable from nowhere else. A person
 * should never have to work out which side of that line a screen is on — on the desktop it is
 * the only distinction that changes what an action means.
 */
function Sidebar() {
  const { me } = useSession();
  const pending = useReviewCount();
  const unread = useUnreadCount();

  return (
    <SideNav>
      <p className="zone">The brain</p>
      <div className="nav">
        <NavItem to="/" end icon="home" label="Home" />
        <NavItem to="/review" icon="review" label="Review" count={pending} />
        <NavItem to="/questions" icon="questions" label="Open questions" />
        <NavItem to="/missions" icon="missions" label="Missions" />
        <NavItem to="/inbox" icon="inbox" label="Inbox" count={unread} />
        <NotesNavItems />
        <NavItem to="/search" icon="search" label="Search" />
        <NavItem to="/graph" icon="graph" label="Belief map" />
        <NavItem to="/entities" icon="entities" label="Entities" />
        <NavItem to="/audit" icon="audit" label="Audit" />
        <NavItem to="/spaces" icon="organizations" label="Organizations" />
      </div>

      <p className="zone">This computer</p>
      <div className="nav">
        <NavItem to="/bridge" icon="folders" label="Folders" />
      </div>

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
