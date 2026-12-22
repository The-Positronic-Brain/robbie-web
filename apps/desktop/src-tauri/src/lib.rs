//! Robbie Desktop — the bridge between the Brain Server and this computer (spec §2.2, §17.4).
//!
//! The list of `#[tauri::command]` functions below is the entire surface the WebView can
//! reach. It is deliberately short and deliberately shaped:
//!
//!   - no command takes an absolute path. Paths are always (folder id, relative path), and
//!     `guard::resolve_within` is the only thing that turns that pair into a real location;
//!   - no command runs a caller-supplied program or argument vector;
//!   - no command returns the bearer token, and no command sends a request anywhere but the
//!     server the person signed in to;
//!   - file bytes are read by this process and sent to the Brain Server by this process. The
//!     WebView sees names, sizes and digests, and the contents of a file only when a person
//!     asks to preview that one file.
//!
//! Reviewing this app's security means reviewing this file, `guard.rs`, `vault.rs` and the
//! capability manifest in `capabilities/default.json`. Nothing else widens what it can do.

mod allow;
mod git;
mod guard;
mod index;
mod realtime;
mod session;
mod vault;

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

use guard::GuardError;
use index::{CaptureIndex, Captured, Changeset};
use session::{BrainResponse, SessionStatus, StoredSession};
use vault::{Grants, Operation, Owner, Registry, Vault};

/// Errors cross into the WebView as plain strings. They are written for a person to read —
/// "This folder is authorised, but not for capture" — and never carry an absolute path the
/// caller did not already know, so a refusal cannot be used to probe the filesystem.
type Reply<T> = Result<T, String>;

fn fail(error: GuardError) -> String {
    error.to_string()
}

pub struct Bridge {
    config_dir: PathBuf,
    registry: Mutex<Registry>,
    session: Mutex<Option<StoredSession>>,
    /// Counts sign-ins and sign-outs. Written only while `session` is locked.
    epoch: AtomicU64,
    device_id: String,
    http: reqwest::Client,
    realtime: Mutex<realtime::Shared<Reader>>,
}

impl Bridge {
    fn registry_file(&self) -> PathBuf {
        self.config_dir.join("folders.json")
    }

    fn session_file(&self) -> PathBuf {
        self.config_dir.join("session.json")
    }

    fn index_file(&self, vault_id: &str) -> PathBuf {
        self.config_dir
            .join("index")
            .join(format!("{vault_id}.json"))
    }

    fn vault(&self, id: &str, operation: Operation, owner: &Owner) -> Result<Vault, GuardError> {
        let registry = self.registry.lock().expect("registry lock");
        let vault = registry.get(id, owner)?;
        vault.require(operation)?;
        Ok(vault.clone())
    }

    /// The stored credential and the number of the session it belongs to.
    fn current(&self) -> Result<(StoredSession, u64), String> {
        let session = self.session.lock().expect("session lock");
        let epoch = self.epoch.load(Ordering::SeqCst);
        session
            .clone()
            .map(|stored| (stored, epoch))
            .ok_or_else(|| "Not signed in.".to_string())
    }

    /// The credential, only if it is still the one `epoch` was issued for. Work begun by one
    /// person is never finished with another's.
    fn credentials(&self, epoch: u64) -> Result<StoredSession, String> {
        match self.current() {
            Ok((stored, now)) if now == epoch => Ok(stored),
            _ => Err(SESSION_CHANGED.to_string()),
        }
    }

    /// Put another credential (or none) in place and hand back the one that was there.
    fn replace(&self, next: Option<StoredSession>) -> Option<StoredSession> {
        let mut session = self.session.lock().expect("session lock");
        self.epoch.fetch_add(1, Ordering::SeqCst);
        std::mem::replace(&mut *session, next)
    }

    /// Who is signed in, as the server says, for deciding whose folders these are.
    async fn owner(&self) -> Result<(Owner, u64), String> {
        let (stored, epoch) = self.current()?;
        let server = url::Url::parse(&stored.base_url)
            .map_err(|_| "The server address is not a valid URL.".to_string())?
            .origin()
            .ascii_serialization();
        let account = match stored.user_id {
            Some(account) => account,
            None => {
                let account = self.account_of(&stored).await?;
                let mut session = self.session.lock().expect("session lock");
                if self.epoch.load(Ordering::SeqCst) != epoch {
                    return Err(SESSION_CHANGED.to_string());
                }
                if let Some(current) = session.as_mut() {
                    current.user_id = Some(account.clone());
                    session::save(&self.session_file(), current).map_err(fail)?;
                }
                account
            }
        };
        Ok((Owner { server, account }, epoch))
    }

    /// `GET /v1/me`: whether the token works, and whose it is.
    async fn account_of(&self, credentials: &StoredSession) -> Result<String, String> {
        let url = session::resolve(&credentials.base_url, "/v1/me").map_err(fail)?;
        let response = self
            .http
            .get(url)
            .bearer_auth(&credentials.token)
            .header("x-robbie-organization", &credentials.organization_id)
            .send()
            .await
            .map_err(|error| format!("Could not reach the Brain Server: {error}"))?;

        if !response.status().is_success() {
            return Err(match response.status().as_u16() {
                401 => "The Brain Server rejected that token.".to_string(),
                403 => "That token does not have access to this organization.".to_string(),
                other => format!("The Brain Server answered {other}."),
            });
        }
        response
            .json::<Me>()
            .await
            .map(|me| me.user.id)
            .map_err(|_| "The server's answer could not be read.".to_string())
    }

    fn status(&self) -> SessionStatus {
        let session = self.session.lock().expect("session lock");
        SessionStatus {
            connected: session.is_some(),
            base_url: session.as_ref().map(|s| s.base_url.clone()),
            organization_id: session.as_ref().map(|s| s.organization_id.clone()),
            session: self.epoch.load(Ordering::SeqCst),
        }
    }
}

const SESSION_CHANGED: &str = "The signed-in session changed. Try again.";

#[derive(Deserialize)]
struct Me {
    user: Account,
}

#[derive(Deserialize)]
struct Account {
    id: String,
}

// -- session -----------------------------------------------------------------

#[tauri::command]
fn session_status(bridge: State<'_, Bridge>) -> SessionStatus {
    bridge.status()
}

/// Store credentials, but only after they work.
///
/// The token is verified against `GET /v1/me` before anything is written to disk. A stored
/// credential that has never succeeded is worse than none: the app looks signed in and fails
/// on the first thing the person tries to do.
#[tauri::command]
async fn session_sign_in(
    bridge: State<'_, Bridge>,
    base_url: String,
    token: String,
    organization_id: String,
) -> Reply<SessionStatus> {
    let mut candidate = StoredSession {
        base_url: base_url.trim().trim_end_matches('/').to_string(),
        token: token.trim().to_string(),
        organization_id: organization_id.trim().to_string(),
        user_id: None,
    };
    candidate.user_id = Some(bridge.account_of(&candidate).await?);

    session::save(&bridge.session_file(), &candidate).map_err(fail)?;
    bridge.replace(Some(candidate));
    Ok(bridge.status())
}

/// What the WebView learns from a password or setup-code sign-in. Never the token.
#[derive(Serialize)]
struct SignInOutcome {
    status: u16,
    /// The server's Problem Details when it refused.
    problem: Option<String>,
    session: SessionStatus,
}

#[derive(Deserialize)]
struct LocalSessionReply {
    access_token: String,
    organization_id: String,
    user: Account,
}

/// Sign in with a local account (ADR 0026). The token is read and stored here.
#[tauri::command]
async fn session_login(
    bridge: State<'_, Bridge>,
    base_url: String,
    username: String,
    password: String,
) -> Reply<SignInOutcome> {
    let body = serde_json::json!({ "username": username, "password": password });
    open_session(bridge, base_url, "/v1/auth/login", body).await
}

/// Choose a password with a setup code, and sign in.
#[tauri::command]
async fn session_setup(
    bridge: State<'_, Bridge>,
    base_url: String,
    code: String,
    password: String,
) -> Reply<SignInOutcome> {
    let body = serde_json::json!({ "code": code, "password": password });
    open_session(bridge, base_url, "/v1/auth/setup", body).await
}

async fn open_session(
    bridge: State<'_, Bridge>,
    base_url: String,
    path: &str,
    body: serde_json::Value,
) -> Reply<SignInOutcome> {
    let base_url = base_url.trim().trim_end_matches('/').to_string();
    let url = session::resolve(&base_url, path).map_err(fail)?;
    // No redirects: a 307 would send the password on to wherever it points.
    let http = reqwest::Client::builder()
        .user_agent(concat!("robbie-desktop/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|error| error.to_string())?;
    let response = http
        .post(url)
        .json(&body)
        .send()
        .await
        .map_err(|error| format!("Could not reach the Brain Server: {error}"))?;

    let status = response.status();
    if !status.is_success() {
        return Ok(SignInOutcome {
            status: status.as_u16(),
            problem: Some(response.text().await.unwrap_or_default()),
            session: bridge.status(),
        });
    }
    let reply: LocalSessionReply = response
        .json()
        .await
        .map_err(|_| "The server's answer could not be read.".to_string())?;
    let session = StoredSession {
        base_url,
        token: reply.access_token,
        organization_id: reply.organization_id,
        user_id: Some(reply.user.id),
    };
    session::save(&bridge.session_file(), &session).map_err(fail)?;
    bridge.replace(Some(session));
    Ok(SignInOutcome {
        status: status.as_u16(),
        problem: None,
        session: bridge.status(),
    })
}

/// What signing out achieved. Each part is reported, so nothing is claimed that did not happen.
#[derive(Serialize)]
struct SignOutOutcome {
    /// False when the saved sign-in is still on disk.
    stored_removed: bool,
    /// The server could not be told: unreachable, or failing.
    server_unreachable: bool,
    /// The server confirmed the token no longer works.
    session_ended: bool,
}

/// Forget the credential, then tell the server to end the session.
///
/// In that order, so that nothing on this computer can use it while the server is being told,
/// and so that a server that cannot be reached does not keep anybody signed in here.
#[tauri::command]
async fn session_sign_out(bridge: State<'_, Bridge>) -> Reply<SignOutOutcome> {
    let stored_removed = session::clear(&bridge.session_file()).is_ok();
    let previous = bridge.replace(None);
    bridge.realtime.lock().expect("realtime lock").stop();
    let mut outcome = SignOutOutcome {
        stored_removed,
        server_unreachable: false,
        session_ended: false,
    };
    if let Some(credentials) = previous {
        let url = session::resolve(&credentials.base_url, "/v1/auth/logout").map_err(fail)?;
        let response = bridge
            .http
            .post(url)
            .bearer_auth(&credentials.token)
            .header("x-robbie-organization", &credentials.organization_id)
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await;
        // Another 4xx means there was no session to end, as with a developer token.
        match response {
            Ok(response) if response.status().is_server_error() => {
                outcome.server_unreachable = true;
            }
            Ok(response) => {
                outcome.session_ended =
                    response.status().is_success() || response.status().as_u16() == 401;
            }
            Err(_) => outcome.server_unreachable = true,
        }
    }
    Ok(outcome)
}

/// The WebView's only route to the network.
///
/// `@robbie-brain/sdk` runs on top of this through its `fetchImpl` hook, so the desktop uses the
/// same typed client as every other interface while the credential stays on this side.
#[tauri::command]
async fn brain_request(
    bridge: State<'_, Bridge>,
    method: String,
    path: String,
    body: Option<String>,
    session: u64,
) -> Reply<BrainResponse> {
    let credentials = bridge.credentials(session)?;
    let url = session::resolve(&credentials.base_url, &path).map_err(fail)?;
    let method = allow::allowed(&method, url.path())
        .ok_or_else(|| "That request is not one the interface may make.".to_string())?;

    let mut request = bridge
        .http
        .request(method, url)
        .bearer_auth(&credentials.token)
        .header("x-robbie-organization", &credentials.organization_id);
    // Only when there is a body: the server refuses a JSON content type with nothing in it.
    if let Some(body) = body {
        request = request
            .header("content-type", "application/json")
            .body(body);
    }

    let response = request
        .send()
        .await
        .map_err(|error| format!("Could not reach the Brain Server: {error}"))?;
    let status = response.status().as_u16();
    let body = response.text().await.unwrap_or_default();
    if allow::carries_token(&body) {
        return Err("That answer is not one the interface may read.".to_string());
    }
    Ok(BrainResponse { status, body })
}

// -- voice notes (§18) -------------------------------------------------------

/// Send one upload chunk as raw bytes.
///
/// A separate command from `brain_request` because Tauri's IPC carries JSON, and a recording
/// is not text. The interface base64-encodes each chunk, this decodes it once and sends the
/// bytes with the right content type — so nothing here holds a whole recording, and the
/// resumable protocol of §17.2 works from the desktop exactly as it does from the browser.
///
/// The path is built here, not supplied: the interface names an upload and an offset, and
/// cannot address anything else through this command.
#[tauri::command]
async fn brain_upload_chunk(
    bridge: State<'_, Bridge>,
    upload_id: String,
    offset: u64,
    chunk_base64: String,
    session: u64,
) -> Reply<BrainResponse> {
    // The session the upload was begun in: another person's credential never carries it on.
    let credentials = bridge.credentials(session)?;

    // The id goes into a URL path, so it has to be an id. Anything else is a caller bug and a
    // way to reach a path this command was not meant to build.
    if !upload_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("That is not an upload id.".into());
    }

    let bytes = base64_decode(&chunk_base64)?;
    if bytes.len() > MAX_UPLOAD_CHUNK {
        return Err(format!("A chunk may not exceed {MAX_UPLOAD_CHUNK} bytes."));
    }

    let path = format!("/v1/uploads/{upload_id}?offset={offset}");
    let url = session::resolve(&credentials.base_url, &path).map_err(fail)?;

    let response = bridge
        .http
        .patch(url)
        .bearer_auth(&credentials.token)
        .header("x-robbie-organization", &credentials.organization_id)
        .header("content-type", "application/octet-stream")
        .body(bytes)
        .send()
        .await
        .map_err(|error| format!("Could not reach the Brain Server: {error}"))?;

    let status = response.status().as_u16();
    let body = response.text().await.unwrap_or_default();
    Ok(BrainResponse { status, body })
}

/// Fetch a stored recording for playback, base64-encoded for the trip across IPC.
///
/// The web app hands an `<audio>` element an object URL built from bytes it fetched itself.
/// The desktop cannot: its credential is in this process, and an `<audio src>` cannot carry an
/// Authorization header. So the bytes come through here and the interface builds the same
/// object URL on the other side.
#[tauri::command]
async fn brain_fetch_audio(
    bridge: State<'_, Bridge>,
    evidence_id: String,
    session: u64,
) -> Reply<String> {
    let credentials = bridge.credentials(session)?;
    if !evidence_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("That is not an evidence id.".into());
    }

    let path = format!("/v1/evidence/{evidence_id}/content");
    let url = session::resolve(&credentials.base_url, &path).map_err(fail)?;

    let response = bridge
        .http
        .get(url)
        .bearer_auth(&credentials.token)
        .header("x-robbie-organization", &credentials.organization_id)
        .send()
        .await
        .map_err(|error| format!("Could not reach the Brain Server: {error}"))?;

    if !response.status().is_success() {
        return Err("That recording is not available.".into());
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("Could not read the recording: {error}"))?;
    Ok(base64_encode(&bytes))
}

// -- the change stream (§17.2) -----------------------------------------------

/// Relay the Brain Server's change stream into Tauri events.
///
/// The WebView cannot open this socket itself: the server takes credentials in the query
/// string, which would mean handing the token over. So the connection lives here and frames
/// arrive in the interface as `brain://change`.
///
/// Delivery stays best-effort, exactly as it is on the web: a dropped socket costs a refresh,
/// because `GET /v1/changes` with a cursor is the authoritative record.
#[tauri::command]
fn realtime_start(
    app: tauri::AppHandle,
    bridge: State<'_, Bridge>,
    space_ids: Vec<String>,
    session: u64,
) {
    let Ok(credentials) = bridge.credentials(session) else {
        return;
    };
    let scope = realtime::Scope::new(session, space_ids.clone());
    let Some(attempt) = bridge.realtime.lock().expect("realtime lock").begin(&scope) else {
        return;
    };
    let http = bridge.http.clone();

    tauri::async_runtime::spawn(async move {
        let connected = connect_stream(&http, &credentials, &space_ids).await;
        let bridge = app.state::<Bridge>();
        let mut shared = bridge.realtime.lock().expect("realtime lock");
        match connected {
            Some(reader) if bridge.credentials(session).is_ok() => {
                let app = app.clone();
                let handle = tauri::async_runtime::spawn(relay(app, reader));
                shared.install(attempt, Reader(handle));
            }
            _ => shared.failed(attempt),
        }
    });
}

type ChangeStream =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn connect_stream(
    http: &reqwest::Client,
    credentials: &StoredSession,
    space_ids: &[String],
) -> Option<ChangeStream> {
    let tickets_url = session::resolve(&credentials.base_url, "/v1/realtime/tickets").ok()?;
    // The token authenticates the ticket request and stops there. What reaches the socket
    // URL — and therefore any proxy log along the way — is a value good for one stream for
    // a few seconds.
    let response = http
        .post(tickets_url)
        .bearer_auth(&credentials.token)
        .header("x-robbie-organization", &credentials.organization_id)
        .json(&serde_json::json!({ "space_ids": space_ids }))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let issued = response.json::<RealtimeTicket>().await.ok()?;
    let url = session::realtime_url(&credentials.base_url, &issued.ticket).ok()?;
    let (stream, _) = tokio_tungstenite::connect_async(url.as_str()).await.ok()?;
    Some(stream)
}

async fn relay(app: tauri::AppHandle, stream: ChangeStream) {
    use futures_util::StreamExt;

    let (_, mut reader) = stream.split();
    while let Some(Ok(message)) = reader.next().await {
        if let tokio_tungstenite::tungstenite::Message::Text(text) = message {
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
                let _ = app.emit("brain://change", value);
            }
        }
    }
}

struct Reader(tauri::async_runtime::JoinHandle<()>);

impl realtime::Running for Reader {
    fn finished(&self) -> bool {
        self.0.inner().is_finished()
    }
    fn stop(self) {
        self.0.abort();
    }
}

#[tauri::command]
fn realtime_stop(bridge: State<'_, Bridge>) {
    bridge.realtime.lock().expect("realtime lock").stop();
}

// -- authorised folders ------------------------------------------------------

#[derive(Clone, Debug, Serialize)]
pub struct VaultView {
    pub id: String,
    pub label: String,
    /// Shown so a person can see exactly which folder they authorised. It is display-only:
    /// no command accepts a path back.
    pub path: String,
    pub grants: Grants,
    pub added_at: String,
    pub space_id: Option<String>,
    /// False when the folder has been moved, renamed or unmounted since it was authorised.
    pub present: bool,
}

fn view(vault: &Vault) -> VaultView {
    VaultView {
        id: vault.id.clone(),
        label: vault.label.clone(),
        path: vault.path.display().to_string(),
        grants: vault.grants.clone(),
        added_at: vault.added_at.clone(),
        space_id: vault.space_id.clone(),
        present: vault.path.is_dir(),
    }
}

#[derive(Serialize)]
struct FolderList {
    folders: Vec<VaultView>,
    /// Grants from before accounts. A number only: whose folders they were is not known.
    to_authorise_again: usize,
}

#[tauri::command]
async fn vault_list(bridge: State<'_, Bridge>) -> Reply<FolderList> {
    let (owner, _) = bridge.owner().await?;
    let registry = bridge.registry.lock().expect("registry lock");
    let folders = registry.owned(&owner).map(view).collect();
    Ok(FolderList {
        folders,
        to_authorise_again: registry.unowned(),
    })
}

/// Authorise a folder.
///
/// The picker runs *here*, not in the interface. This is the difference between a boundary and
/// a convention: a command that accepted a path would let anything able to call it name a
/// folder of its choosing — `~/.ssh` is readable text under the size limit — and the native
/// dialog would be reduced to a habit the interface happens to follow. No path crosses the IPC
/// boundary inward, so the set of reachable folders is exactly the set a person has pointed at
/// in a window the WebView cannot draw, dismiss or pre-fill.
///
/// Async because `blocking_pick_folder` must not run on the main thread, where a synchronous
/// command would deadlock the event loop it is waiting on.
///
/// Grants are read-only. Capture and Git are escalations, and they go through
/// `vault_set_grants`, which asks natively.
#[tauri::command]
async fn vault_authorize(app: tauri::AppHandle, bridge: State<'_, Bridge>) -> Reply<VaultView> {
    let (owner, epoch) = bridge.owner().await?;
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Err(CANCELLED.to_string());
    };
    let path = picked
        .into_path()
        .map_err(|_| "That folder could not be read.".to_string())?;

    let label = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string());

    // The picker stays open for as long as it takes; the grant is for whoever asked.
    bridge.credentials(epoch)?;
    let mut registry = bridge.registry.lock().expect("registry lock");
    let (vault, claimed) = registry
        .add(
            &path,
            label,
            Grants {
                read: true,
                capture: false,
                git: false,
            },
            &owner,
        )
        .map_err(fail)?;
    if claimed {
        // What an earlier grant sent is not this person's record.
        let _ = std::fs::remove_file(bridge.index_file(&vault.id));
    }
    registry.save(&bridge.registry_file()).map_err(fail)?;
    Ok(view(&vault))
}

/// A cancelled dialog is not an error; the interface drops it rather than showing a message.
const CANCELLED: &str = "cancelled";

/// Must not exceed the server's own chunk ceiling, or every chunk is rejected on arrival.
const MAX_UPLOAD_CHUNK: usize = 1024 * 1024;

fn base64_decode(value: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(value)
        .map_err(|_| "That chunk was not valid base64.".to_string())
}

fn base64_encode(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

#[tauri::command]
async fn vault_forget(bridge: State<'_, Bridge>, id: String) -> Reply<()> {
    let (owner, _) = bridge.owner().await?;
    let mut registry = bridge.registry.lock().expect("registry lock");
    registry.get(&id, &owner).map_err(fail)?;
    registry.vaults.remove(&id);
    registry.save(&bridge.registry_file()).map_err(fail)?;
    // The capture index goes with it. Keeping it would mean a folder re-authorised later
    // silently inherits a record of what was sent from a decision the person has revoked.
    let _ = std::fs::remove_file(bridge.index_file(&id));
    Ok(())
}

/// Change what a folder is authorised for.
///
/// Escalation — turning Capture or Git on — is confirmed in a native dialog naming the folder
/// and what is being granted. Without that, the interface could grant itself the authority to
/// publish a folder's contents, and "the person authorised this" would again be a claim about
/// the interface rather than about the person.
///
/// Reducing authority is not confirmed. A prompt in front of every revocation teaches people
/// to dismiss prompts, and there is nothing to protect: taking a grant away is always safe.
#[tauri::command]
async fn vault_set_grants(
    app: tauri::AppHandle,
    bridge: State<'_, Bridge>,
    id: String,
    grants: Grants,
) -> Reply<VaultView> {
    let (owner, epoch) = bridge.owner().await?;
    let (label, path, escalations) = {
        let registry = bridge.registry.lock().expect("registry lock");
        let vault = registry.get(&id, &owner).map_err(fail)?;
        let mut escalations = Vec::new();
        if grants.capture && !vault.grants.capture {
            escalations.push("send the contents of its files to the Brain Server");
        }
        if grants.git && !vault.grants.git {
            escalations.push("run read-only Git commands in it");
        }
        (vault.label.clone(), vault.path.clone(), escalations)
    };

    if !escalations.is_empty() {
        let confirmed = app
            .dialog()
            .message(format!(
                "Allow Robbie to {} ?\n\n{}",
                escalations.join(", and "),
                path.display()
            ))
            .title(format!("Change what Robbie may do with {label}"))
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Allow".into(),
                "Cancel".into(),
            ))
            .blocking_show();
        if !confirmed {
            return Err(CANCELLED.to_string());
        }
    }

    bridge.credentials(epoch)?;
    let mut registry = bridge.registry.lock().expect("registry lock");
    let vault = registry.get_mut(&id, &owner).map_err(fail)?;
    vault.grants = grants;
    let updated = view(vault);
    registry.save(&bridge.registry_file()).map_err(fail)?;
    Ok(updated)
}

#[tauri::command]
async fn vault_set_space(
    bridge: State<'_, Bridge>,
    id: String,
    space_id: Option<String>,
) -> Reply<VaultView> {
    let (owner, _) = bridge.owner().await?;
    let mut registry = bridge.registry.lock().expect("registry lock");
    let vault = registry.get_mut(&id, &owner).map_err(fail)?;
    vault.space_id = space_id.filter(|value| !value.is_empty());
    let updated = view(vault);
    registry.save(&bridge.registry_file()).map_err(fail)?;
    Ok(updated)
}

// -- reading, scanning, capturing --------------------------------------------

#[tauri::command]
async fn vault_scan(bridge: State<'_, Bridge>, id: String) -> Reply<Changeset> {
    let (owner, epoch) = bridge.owner().await?;
    let vault = bridge.vault(&id, Operation::Read, &owner).map_err(fail)?;
    let root = vault.root().map_err(fail)?;
    let stored = CaptureIndex::load(&bridge.index_file(&id));
    let changeset = index::scan(&root, &stored).map_err(fail)?;
    bridge.credentials(epoch)?;
    Ok(changeset)
}

/// The first 40 KB of one file, for a person who asked to look at it.
#[tauri::command]
async fn vault_preview(bridge: State<'_, Bridge>, id: String, path: String) -> Reply<String> {
    let (owner, epoch) = bridge.owner().await?;
    let vault = bridge.vault(&id, Operation::Read, &owner).map_err(fail)?;
    let root = vault.root().map_err(fail)?;
    let resolved = guard::resolve_within(&root, &path).map_err(fail)?;
    let text = index::read_text(&resolved).map_err(fail)?;
    bridge.credentials(epoch)?;
    Ok(text.chars().take(40_000).collect())
}

#[tauri::command]
async fn vault_open(bridge: State<'_, Bridge>, id: String, path: String) -> Reply<()> {
    let (owner, _) = bridge.owner().await?;
    let vault = bridge.vault(&id, Operation::Read, &owner).map_err(fail)?;
    let root = vault.root().map_err(fail)?;
    let resolved = guard::resolve_within(&root, &path).map_err(fail)?;

    // The path handed to the OS is the canonical one this process resolved, never the string
    // the WebView sent.
    #[cfg(target_os = "linux")]
    let program = "xdg-open";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(target_os = "windows")]
    let program = "explorer";

    std::process::Command::new(program)
        .arg(&resolved)
        .spawn()
        .map_err(|error| format!("Could not open that file: {error}"))?;
    Ok(())
}

#[derive(Clone, Debug, Serialize)]
pub struct CaptureOutcome {
    pub path: String,
    pub ok: bool,
    pub evidence_id: Option<String>,
    /// `accepted` or `replayed` from the server (§10.4), so a retry is visibly a retry.
    pub status: Option<String>,
    pub error: Option<String>,
}

#[derive(Deserialize)]
struct RealtimeTicket {
    ticket: String,
}

#[derive(Deserialize)]
struct CaptureAccepted {
    evidence_id: String,
    status: String,
}

/// Send selected files to the Brain Server as evidence.
///
/// This is where bytes leave the machine, and it is the only place. The WebView names files;
/// this process reads them, and the contents go straight to the server without passing back
/// through the interface.
///
/// Each file is a separate command with its own idempotency key (§10.4), so a partial failure
/// leaves the successful ones captured and re-running the rest is safe. The digest that was
/// shown before capture travels with the evidence as provenance.
#[tauri::command]
async fn vault_capture(
    bridge: State<'_, Bridge>,
    id: String,
    paths: Vec<String>,
) -> Reply<Vec<CaptureOutcome>> {
    let (owner, epoch) = bridge.owner().await?;
    let vault = bridge
        .vault(&id, Operation::Capture, &owner)
        .map_err(fail)?;
    let space_id = vault
        .space_id
        .clone()
        .ok_or("Choose a space for this folder before capturing. §3.5 has no default space.")?;
    let root = vault.root().map_err(fail)?;
    let credentials = bridge.credentials(epoch)?;
    let url = session::resolve(&credentials.base_url, "/v1/captures").map_err(fail)?;

    let index_file = bridge.index_file(&id);
    let mut stored = CaptureIndex::load(&index_file);
    let mut outcomes = Vec::new();

    for path in paths {
        // Somebody signed out half way: the rest of the files are not sent.
        if bridge.credentials(epoch).is_err() {
            break;
        }
        let outcome = (|| -> Result<(String, String, String, u64, String), String> {
            let resolved = guard::resolve_within(&root, &path).map_err(fail)?;
            let text = index::read_text(&resolved).map_err(fail)?;
            let sha256 = index::digest(&resolved).map_err(fail)?;
            let size = resolved.metadata().map(|m| m.len()).unwrap_or(0);
            let title = std::path::Path::new(&path)
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.clone());
            Ok((path.clone(), text, title, size, sha256))
        })();

        let (path, text, title, size, sha256) = match outcome {
            Ok(parts) => parts,
            Err(error) => {
                outcomes.push(CaptureOutcome {
                    path: String::new(),
                    ok: false,
                    evidence_id: None,
                    status: None,
                    error: Some(error),
                });
                continue;
            }
        };

        let mut body = serde_json::json!({
            "device_id": bridge.device_id,
            "space_id": space_id,
            "kind": "text",
            "title": title,
            "text": text,
            // Files the person keeps in a folder, not necessarily ones they wrote (ADR 0024):
            // a search kept to their own words leaves these out. Part of the hashed body, so a
            // file captured before this label gets a new key and the server deduplicates it.
            "source_type": "import",
            "metadata": {
                "source": "desktop-bridge",
                "folder": vault.label,
                "path": path,
                "file_sha256": sha256,
                "file_size": size,
            }
        });
        body["client_command_id"] =
            serde_json::Value::String(capture_command_id(&bridge.device_id, &space_id, &body));

        let response = bridge
            .http
            .post(url.clone())
            .bearer_auth(&credentials.token)
            .header("x-robbie-organization", &credentials.organization_id)
            .json(&body)
            .send()
            .await;

        match response {
            Ok(response) if response.status().is_success() => {
                match response.json::<CaptureAccepted>().await {
                    Ok(accepted) => {
                        stored.files.insert(
                            path.clone(),
                            Captured {
                                sha256,
                                size,
                                evidence_id: accepted.evidence_id.clone(),
                                captured_at: vault::now(),
                            },
                        );
                        outcomes.push(CaptureOutcome {
                            path,
                            ok: true,
                            evidence_id: Some(accepted.evidence_id),
                            status: Some(accepted.status),
                            error: None,
                        });
                    }
                    Err(error) => outcomes.push(CaptureOutcome {
                        path,
                        ok: false,
                        evidence_id: None,
                        status: None,
                        error: Some(format!("The server's answer could not be read: {error}")),
                    }),
                }
            }
            Ok(response) => {
                let status = response.status().as_u16();
                let detail = response
                    .json::<serde_json::Value>()
                    .await
                    .ok()
                    .and_then(|body| {
                        body.get("detail")
                            .and_then(|d| d.as_str())
                            .map(str::to_string)
                    })
                    .unwrap_or_else(|| format!("The Brain Server answered {status}."));
                outcomes.push(CaptureOutcome {
                    path,
                    ok: false,
                    evidence_id: None,
                    status: None,
                    error: Some(detail),
                });
            }
            Err(error) => outcomes.push(CaptureOutcome {
                path,
                ok: false,
                evidence_id: None,
                status: None,
                error: Some(format!("Could not reach the Brain Server: {error}")),
            }),
        }
    }

    // Written once, after the batch: a crash mid-batch costs a re-scan, and re-capturing an
    // already-captured file is a replay rather than a duplicate (§10.4).
    stored.save(&index_file).map_err(fail)?;
    // The report names files; it is for whoever asked.
    bridge.credentials(epoch)?;
    Ok(outcomes)
}

/// The idempotency key for one capture (§10.4).
///
/// Derived from the request rather than generated, because a generated key is only idempotent
/// while the process that generated it is alive. If the server commits and the response is
/// lost — a dropped connection, a body that will not decode, a crash before the index is
/// written — a fresh key on the retry produces a *second* command, and the person ends up with
/// two pieces of evidence for one file and no way to tell which is which.
///
/// A v5 UUID over the request body makes the retry carry the key the first attempt used, so
/// the server replays its stored result (`status: "replayed"`) instead of doing the work
/// twice. No local state is involved, which is the point: a pending-command file would itself
/// be lost by the same crash it exists to survive.
///
/// The hash covers the whole body, not just the file digest. Keying on the digest alone would
/// mean renaming a folder changes the payload but not the key — and the server answers a
/// key-with-different-payload with 409 (§19.1, "acción repetida"), turning a cosmetic rename
/// into a failed capture.
///
/// The consequence to know about: identical bytes, same path, same space always replay, and
/// `idempotency_keys` has no expiry. Re-capturing a file that has not changed is therefore a
/// no-op forever, which matches how the rest of the system treats content-addressed evidence.
fn capture_command_id(device_id: &str, space_id: &str, body: &serde_json::Value) -> String {
    // The name is prefixed so these keys cannot collide with a v5 UUID minted from a bare URL
    // for some other purpose in the standard URL namespace.
    let name = format!("robbie.capture:{device_id}:{space_id}:{body}");
    uuid::Uuid::new_v5(&uuid::Uuid::NAMESPACE_URL, name.as_bytes()).to_string()
}

#[tauri::command]
async fn vault_git(bridge: State<'_, Bridge>, id: String) -> Reply<git::GitSummary> {
    let (owner, epoch) = bridge.owner().await?;
    let vault = bridge.vault(&id, Operation::Git, &owner).map_err(fail)?;
    let root = vault.root().map_err(fail)?;
    let summary = git::summary(&root).map_err(fail)?;
    bridge.credentials(epoch)?;
    Ok(summary)
}

/// The rules the bridge actually enforces, so the interface can state them without keeping a
/// second copy that drifts out of date.
#[derive(Serialize)]
pub struct BridgeFacts {
    max_capture_bytes: u64,
    skipped_directories: Vec<&'static str>,
    device_id: String,
}

#[tauri::command]
fn bridge_facts(bridge: State<'_, Bridge>) -> BridgeFacts {
    BridgeFacts {
        max_capture_bytes: 1_000_000,
        skipped_directories: vec![".git", "node_modules", "target", "dist", "build", ".venv"],
        device_id: bridge.device_id.clone(),
    }
}

/// A stable identifier for this installation (§7.5, device registration).
///
/// Captures from this machine carry it, so evidence can be traced to where it came in. It is
/// generated once and kept beside the registry; it identifies a device, never a person.
fn device_id(config_dir: &std::path::Path) -> String {
    let file = config_dir.join("device-id");
    if let Ok(existing) = std::fs::read_to_string(&file) {
        let existing = existing.trim().to_string();
        if uuid::Uuid::parse_str(&existing).is_ok() {
            return existing;
        }
    }
    let fresh = uuid::Uuid::now_v7().to_string();
    let _ = std::fs::create_dir_all(config_dir);
    let _ = std::fs::write(&file, &fresh);
    vault::restrict(&file);
    fresh
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            std::fs::create_dir_all(&config_dir)?;

            let registry = Registry::load(&config_dir.join("folders.json"));
            let session = session::load(&config_dir.join("session.json"));

            app.manage(Bridge {
                device_id: device_id(&config_dir),
                registry: Mutex::new(registry),
                session: Mutex::new(session),
                epoch: AtomicU64::new(0),
                http: reqwest::Client::builder()
                    .user_agent(concat!("robbie-desktop/", env!("CARGO_PKG_VERSION")))
                    // An allowed request must not be forwarded to one that is not.
                    .redirect(reqwest::redirect::Policy::none())
                    .build()?,
                realtime: Mutex::default(),
                config_dir,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            session_status,
            session_sign_in,
            session_sign_out,
            session_login,
            session_setup,
            brain_request,
            brain_upload_chunk,
            brain_fetch_audio,
            realtime_start,
            realtime_stop,
            vault_list,
            vault_authorize,
            vault_forget,
            vault_set_grants,
            vault_set_space,
            vault_scan,
            vault_preview,
            vault_open,
            vault_capture,
            vault_git,
            bridge_facts,
        ])
        .run(tauri::generate_context!())
        .expect("Robbie Desktop could not start");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What an upload, or any request, begun by one person meets after another signs in.
    #[test]
    fn a_session_that_has_ended_gets_no_credential() {
        let bridge = Bridge {
            config_dir: PathBuf::new(),
            registry: Mutex::new(Registry::default()),
            session: Mutex::new(None),
            epoch: AtomicU64::new(0),
            device_id: String::new(),
            http: reqwest::Client::new(),
            realtime: Mutex::default(),
        };
        let signed_in = |token: &str| StoredSession {
            base_url: "http://127.0.0.1:8080".into(),
            token: token.into(),
            organization_id: "org".into(),
            user_id: None,
        };
        bridge.replace(Some(signed_in("first")));
        let (_, first) = bridge.current().expect("signed in");
        assert_eq!(bridge.credentials(first).expect("same").token, "first");

        bridge.replace(None);
        assert!(bridge.credentials(first).is_err());
        bridge.replace(Some(signed_in("second")));
        assert!(bridge.credentials(first).is_err());
    }

    fn body(title: &str, folder: &str, text: &str) -> serde_json::Value {
        serde_json::json!({
            "device_id": "dev-1",
            "space_id": "space-1",
            "kind": "text",
            "title": title,
            "text": text,
            "metadata": { "source": "desktop-bridge", "folder": folder, "path": "notes/a.md" }
        })
    }

    /// The property the whole scheme rests on: a retry of the same capture carries the same
    /// key, so the server replays instead of writing a second piece of evidence.
    #[test]
    fn the_same_capture_always_produces_the_same_key() {
        let first = capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha"));
        let second = capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha"));
        assert_eq!(first, second);
    }

    #[test]
    fn it_is_a_valid_uuid() {
        let key = capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha"));
        assert!(uuid::Uuid::parse_str(&key).is_ok());
    }

    /// Edited content is a new capture, not a replay of the old one.
    #[test]
    fn changed_content_produces_a_new_key() {
        let before = capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha"));
        let after =
            capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha, revised"));
        assert_ne!(before, after);
    }

    /// The reason the hash covers the whole body rather than the file digest alone. Renaming a
    /// folder changes the payload; if the key did not move with it the server would answer the
    /// next capture with 409 idempotency-mismatch, and a cosmetic rename would break capture.
    #[test]
    fn a_renamed_folder_moves_the_key_rather_than_causing_a_mismatch() {
        let before = capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha"));
        let after = capture_command_id("dev-1", "space-1", &body("a.md", "field-notes", "alpha"));
        assert_ne!(before, after);
    }

    /// Two machines capturing the same file are two captures, not one.
    #[test]
    fn a_different_device_produces_a_different_key() {
        let here = capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha"));
        let there = capture_command_id("dev-2", "space-1", &body("a.md", "notes", "alpha"));
        assert_ne!(here, there);
    }

    /// The same bytes sent to two spaces are two separate disclosures (§3.5).
    #[test]
    fn a_different_space_produces_a_different_key() {
        let one = capture_command_id("dev-1", "space-1", &body("a.md", "notes", "alpha"));
        let two = capture_command_id("dev-1", "space-2", &body("a.md", "notes", "alpha"));
        assert_ne!(one, two);
    }
}
