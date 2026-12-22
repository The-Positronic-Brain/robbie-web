import { invoke } from '@tauri-apps/api/core';

/**
 * Typed wrappers over the Tauri commands in `src-tauri/src/lib.rs`.
 *
 * Every one of them is a request to a process that will check a grant before it acts. This
 * file adds no authority of its own: it exists so the views call the bridge through names and
 * types rather than through string literals.
 */

export interface Grants {
  /** List, hash, preview and open. Everything stays on this machine. */
  read: boolean;
  /** Send file contents to the Brain Server as evidence. Implies read. */
  capture: boolean;
  /** Run the fixed, read-only Git commands. */
  git: boolean;
}

export interface Folder {
  id: string;
  label: string;
  path: string;
  grants: Grants;
  added_at: string;
  space_id: string | null;
  present: boolean;
}

/**
 * What the Brain Server holds for a file, as far as this machine knows.
 *
 * Same four words as a claim's standing, because it is the same question about a different
 * kind of object. See `standingOfFile` in `standing.ts`.
 */
export type FileStanding = 'captured' | 'changed' | 'new' | 'gone';

export interface FileEntry {
  path: string;
  size: number;
  modified: string | null;
  sha256: string;
  text: boolean;
  standing: FileStanding;
  evidence_id: string | null;
  captured_at: string | null;
  blocked: string | null;
}

export interface Changeset {
  entries: FileEntry[];
  scanned_at: string;
  skipped: Record<string, number>;
}

export interface CaptureOutcome {
  path: string;
  ok: boolean;
  evidence_id: string | null;
  status: string | null;
  error: string | null;
}

export interface GitSummary {
  repository: boolean;
  branch: string | null;
  head: string | null;
  status: { code: string; path: string }[];
  log: { sha: string; author: string; at: string; subject: string }[];
}

export interface SessionStatus {
  connected: boolean;
  base_url: string | null;
  organization_id: string | null;
  /** Changes with every sign-in and sign-out. Requests name the one they were made under. */
  session: number;
}

export interface SignOutOutcome {
  /** False when the saved sign-in is still on this computer. */
  stored_removed: boolean;
  server_unreachable: boolean;
  /** The server confirmed the token no longer works. */
  session_ended: boolean;
}

export interface FolderList {
  folders: Folder[];
  /** Grants from before accounts: how many, and nothing about them. */
  to_authorise_again: number;
}

export interface SignInOutcome {
  status: number;
  /** The server's Problem Details when it refused, null when signed in. Never the token. */
  problem: string | null;
  session: SessionStatus;
}

export interface BrainResponse {
  status: number;
  body: string;
}

export interface BridgeFacts {
  max_capture_bytes: number;
  skipped_directories: string[];
  device_id: string;
}

/** Rust returns this when a person dismisses a native dialog. Not an error to report. */
export const CANCELLED = 'cancelled';

export const bridge = {
  facts: () => invoke<BridgeFacts>('bridge_facts'),

  sessionStatus: () => invoke<SessionStatus>('session_status'),
  /** The WebView's only route to the network; Rust attaches the credentials. */
  request: (method: string, path: string, body: string | null, session: number) =>
    invoke<BrainResponse>('brain_request', { method, path, body, session }),
  signIn: (baseUrl: string, token: string, organizationId: string) =>
    invoke<SessionStatus>('session_sign_in', { baseUrl, token, organizationId }),
  signOut: () => invoke<SignOutOutcome>('session_sign_out'),
  login: (baseUrl: string, username: string, password: string) =>
    invoke<SignInOutcome>('session_login', { baseUrl, username, password }),
  setup: (baseUrl: string, code: string, password: string) =>
    invoke<SignInOutcome>('session_setup', { baseUrl, code, password }),

  /** One upload chunk, base64 across IPC because Tauri's channel carries JSON (§17.2). */
  uploadChunk: (uploadId: string, offset: number, chunkBase64: string, session: number) =>
    invoke<BrainResponse>('brain_upload_chunk', { uploadId, offset, chunkBase64, session }),
  /** A recording's bytes, base64. An `<audio src>` cannot carry the credential Rust holds. */
  fetchAudio: (evidenceId: string, session: number) =>
    invoke<string>('brain_fetch_audio', { evidenceId, session }),

  realtimeStart: (spaceIds: string[], session: number) =>
    invoke<void>('realtime_start', { spaceIds, session }),
  realtimeStop: () => invoke<void>('realtime_stop'),

  folders: () => invoke<FolderList>('vault_list'),
  /**
   * Opens the native folder picker — in the Rust process, not here. Nothing about which folder
   * gets authorised is decided on this side of the boundary, and there is no argument through
   * which it could be.
   */
  authorizeFolder: () => invoke<Folder>('vault_authorize'),
  forgetFolder: (id: string) => invoke<void>('vault_forget', { id }),
  setGrants: (id: string, grants: Grants) => invoke<Folder>('vault_set_grants', { id, grants }),
  setSpace: (id: string, spaceId: string | null) =>
    invoke<Folder>('vault_set_space', { id, spaceId }),

  scan: (id: string) => invoke<Changeset>('vault_scan', { id }),
  preview: (id: string, path: string) => invoke<string>('vault_preview', { id, path }),
  open: (id: string, path: string) => invoke<void>('vault_open', { id, path }),
  capture: (id: string, paths: string[]) =>
    invoke<CaptureOutcome[]>('vault_capture', { id, paths }),
  git: (id: string) => invoke<GitSummary>('vault_git', { id }),
};

/** Human-readable size. Files are the one place in this app where bytes are the subject. */
export function formatSize(bytes: number): string {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
