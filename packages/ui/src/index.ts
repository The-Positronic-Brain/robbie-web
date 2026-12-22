/**
 * @robbie-brain/ui — the workspace surface shared by every Robbie client.
 *
 * What lives here is everything that decides *how the system's state reads*: the standing
 * vocabulary, the rail that renders it, and the views built on it. What does not live here
 * is anything a particular client owns — its shell, its navigation, its sign-in screen, and
 * how it stores credentials and reaches the server.
 *
 * The split matters because the design language must not fork. Two clients that each decide
 * independently what "accepted but flagged" looks like will disagree within a release, and
 * the disagreement lands on the reader as a claim that looks settled in one window and
 * unsettled in the other.
 */

export {
  SessionProvider,
  SignOutIncomplete,
  useSession,
  useClient,
  useVoiceTransport,
} from './session';
export type {
  SessionAdapter,
  SignInInput,
  PasswordInput,
  SetupInput,
  ChangeNotification,
} from './session';
export { rememberTransport } from './deletion-api';
export { SessionGate } from './components/SessionGate';
export { AccountMenu } from './components/AccountMenu';
export { SideNav } from './components/SideNav';
export { SignIn } from './views/SignIn';
export { Account } from './views/Account';
export { People } from './views/People';
export { Spaces } from './views/SpacesView';
export { signInWithPassword, signInWithSetupCode, endSession } from './accounts';
export { writableSpaces, normalizeServerUrl } from './access';

export { useRecorder, sdkVoiceTransport, pickMediaType, sha256Hex, formatDuration } from './voice';
export type { VoiceTransport, RecordedAudio, UploadIntent, Recorder } from './voice';

export { standingOf, STANDING_LABEL, STANDING_HELP } from './standing';
export type { Standing, StandingInput } from './standing';

export { Claim } from './components/Claim';
export {
  Panel,
  Empty,
  ErrorNote,
  Loading,
  Connecting,
  MissionState,
  Revision,
} from './components/Bits';
export { Glyph, BrandMark, SHAPE_PATH } from './components/Glyph';
export type { GlyphShape, GlyphOutline, GlyphTone } from './components/Glyph';
export { NavItem, NAV_ICON } from './components/Nav';

export { Home, CaptureDock } from './views/Home';
export { Questions } from './views/Questions';

export { Missions } from './views/Missions';
export { Mission } from './views/Mission';
export { Review } from './views/Review';
export { Search } from './views/Search';
export { NotesRoute, VoiceRoute } from './views/NoteRoutes';
export { NotePage } from './views/NotePage';
export { Suggestions } from './views/Suggestions';
export { NotesNavItems } from './components/Household';
export { Audit } from './views/Audit';
export { Graph } from './views/Graph';
export { Entities } from './views/Entities';
export { Attention } from './views/Attention';

export { useReviewCount, useUnreadCount } from './hooks';
