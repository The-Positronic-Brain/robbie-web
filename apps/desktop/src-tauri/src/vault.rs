//! The registry of authorised folders (spec §17.4).
//!
//! A folder becomes reachable only when the person picks it in a native dialog — an act the
//! WebView cannot perform on its own behalf — and even then only for the operations they
//! granted. There is no ambient filesystem access: every command in this app starts from a
//! folder id in this registry, and a folder that is not here cannot be named.
//!
//! Grants are separate rather than a single "trusted" flag because they answer genuinely
//! different questions. Reading a file happens on this machine. Capturing sends its contents
//! to the Brain Server, where it becomes evidence other people and agents can retrieve. A
//! person may well want the first for a folder and not the second.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::guard::{canonical_root, GuardError};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Operation {
    Read,
    Capture,
    Git,
}

impl Operation {
    fn describe(self) -> &'static str {
        match self {
            Operation::Read => "reading",
            Operation::Capture => "capture",
            Operation::Git => "Git",
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Grants {
    /// List, hash, preview and open files. Everything stays on this machine.
    #[serde(default)]
    pub read: bool,
    /// Send file contents to the Brain Server as evidence. Implies `read`.
    #[serde(default)]
    pub capture: bool,
    /// Run the read-only Git commands in `git.rs` against this folder.
    #[serde(default)]
    pub git: bool,
}

/// Who a grant was made by: an account on one server. A folder somebody authorised is not
/// authorised for the next person who signs in on this computer.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub struct Owner {
    pub server: String,
    pub account: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Vault {
    pub id: String,
    pub label: String,
    pub path: PathBuf,
    pub grants: Grants,
    pub added_at: String,
    /// The space captures from this folder land in. Exactly one, chosen when the folder is
    /// authorised — §3.5 has no default space, and picking one per capture is how a file ends
    /// up in the wrong place on a tired afternoon.
    #[serde(default)]
    pub space_id: Option<String>,
    /// Absent in a registry written before accounts. Such a grant permits nothing until
    /// somebody approves the folder again.
    #[serde(default)]
    pub owner: Option<Owner>,
}

impl Vault {
    /// The gate every filesystem command passes through before touching a path.
    pub fn require(&self, operation: Operation) -> Result<(), GuardError> {
        let granted = match operation {
            Operation::Read => self.grants.read || self.grants.capture,
            // Capture reads the file first, so it needs both. Granting capture alone would be
            // a grant that cannot be exercised.
            Operation::Capture => self.grants.capture && self.grants.read,
            Operation::Git => self.grants.git,
        };
        if granted {
            Ok(())
        } else {
            Err(GuardError::NotGranted(operation.describe()))
        }
    }

    pub fn root(&self) -> Result<PathBuf, GuardError> {
        canonical_root(&self.path)
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Registry {
    #[serde(default)]
    pub vaults: BTreeMap<String, Vault>,
}

impl Registry {
    pub fn load(file: &Path) -> Self {
        // A registry that fails to parse is treated as empty rather than fatal. The cost is
        // re-authorising folders; the alternative is an app that will not start.
        fs::read_to_string(file)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, file: &Path) -> Result<(), GuardError> {
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent).map_err(|error| GuardError::Io(error.to_string()))?;
        }
        let body = serde_json::to_string_pretty(self)
            .map_err(|error| GuardError::Io(error.to_string()))?;
        fs::write(file, body).map_err(|error| GuardError::Io(error.to_string()))?;
        restrict(file);
        Ok(())
    }

    /// A folder `owner` authorised. Somebody else's answers exactly like one that does not
    /// exist, so asking cannot reveal it.
    pub fn get(&self, id: &str, owner: &Owner) -> Result<&Vault, GuardError> {
        self.vaults
            .get(id)
            .filter(|vault| vault.owner.as_ref() == Some(owner))
            .ok_or_else(|| GuardError::UnknownVault(id.to_string()))
    }

    pub fn get_mut(&mut self, id: &str, owner: &Owner) -> Result<&mut Vault, GuardError> {
        self.vaults
            .get_mut(id)
            .filter(|vault| vault.owner.as_ref() == Some(owner))
            .ok_or_else(|| GuardError::UnknownVault(id.to_string()))
    }

    pub fn owned<'a>(&'a self, owner: &'a Owner) -> impl Iterator<Item = &'a Vault> {
        self.vaults
            .values()
            .filter(move |vault| vault.owner.as_ref() == Some(owner))
    }

    /// Grants from before accounts, waiting to be approved again. Only their number is told.
    pub fn unowned(&self) -> usize {
        self.vaults.values().filter(|v| v.owner.is_none()).count()
    }

    /// Authorise `path` for `owner`.
    ///
    /// Nesting is refused within one person's folders, in both directions: two entries covering
    /// the same bytes would give one file two sets of grants. Other people's folders are not
    /// compared, since a refusal would say they exist. Picking a folder that has a grant with no
    /// owner takes that entry over, with the new grants and no space; the flag says so.
    pub fn add(
        &mut self,
        path: &Path,
        label: String,
        grants: Grants,
        owner: &Owner,
    ) -> Result<(Vault, bool), GuardError> {
        let root = canonical_root(path)?;
        if !root.is_dir() {
            return Err(GuardError::Io("That is not a folder.".into()));
        }

        for existing in self.owned(owner) {
            let Ok(other) = existing.root() else { continue };
            if root.starts_with(&other) || other.starts_with(&root) {
                return Err(GuardError::Io(format!(
                    "This overlaps the folder already authorised at {}.",
                    other.display()
                )));
            }
        }

        let unowned = self
            .vaults
            .values()
            .find(|v| v.owner.is_none() && v.root().is_ok_and(|other| other == root))
            .map(|v| v.id.clone());
        let claimed = unowned.is_some();
        let vault = Vault {
            id: unowned.unwrap_or_else(new_id),
            label,
            path: root,
            grants,
            added_at: now(),
            space_id: None,
            owner: Some(owner.clone()),
        };
        self.vaults.insert(vault.id.clone(), vault.clone());
        Ok((vault, claimed))
    }
}

/// 0600 on the registry and the session file. They record which folders this machine exposes
/// and, next door, the credential that reaches the Brain Server; neither is other users'
/// business on a shared machine.
pub fn restrict(file: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(file, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    let _ = file;
}

fn new_id() -> String {
    // Identifies a row in a local JSON file, nothing more: it is never a security boundary and
    // never leaves this machine, so 16 bytes of randomness is ample and avoids a uuid crate.
    let mut bytes = [0u8; 16];
    getrandom(&mut bytes);
    hex::encode(bytes)
}

fn getrandom(buffer: &mut [u8]) {
    use std::time::{SystemTime, UNIX_EPOCH};
    // Seeded from the clock and this call's own address; sufficient for a local row id.
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut state = (nanos as u64) ^ (buffer.as_ptr() as u64).rotate_left(17);
    for slot in buffer.iter_mut() {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        *slot = (state >> 24) as u8;
    }
}

pub fn now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format_rfc3339(seconds as i64)
}

/// Days-from-civil, from Howard Hinnant's algorithm. A dependency for this would be four more
/// crates in the tree for one function.
pub fn format_rfc3339(seconds: i64) -> String {
    let days = seconds.div_euclid(86_400);
    let time = seconds.rem_euclid(86_400);

    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };

    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        y,
        m,
        d,
        time / 3_600,
        (time % 3_600) / 60,
        time % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault_with(grants: Grants) -> Vault {
        Vault {
            id: "v".into(),
            label: "notes".into(),
            path: PathBuf::from("/tmp"),
            grants,
            added_at: now(),
            space_id: None,
            owner: None,
        }
    }

    fn person(account: &str) -> Owner {
        Owner {
            server: "http://brain.example".into(),
            account: account.into(),
        }
    }

    fn read_only() -> Grants {
        Grants {
            read: true,
            ..Grants::default()
        }
    }

    #[test]
    fn a_grant_belongs_to_the_account_and_server_that_made_it() {
        let folder = tempfile::tempdir().expect("tempdir");
        let ines = person("ines");
        let mut registry = Registry::default();
        let (vault, _) = registry
            .add(folder.path(), "notes".into(), read_only(), &ines)
            .expect("add");

        let elsewhere = Owner {
            server: "http://other.example".into(),
            ..ines.clone()
        };
        for stranger in [person("lucia"), elsewhere] {
            assert!(registry.get(&vault.id, &stranger).is_err());
            assert!(registry.get_mut(&vault.id, &stranger).is_err());
            assert_eq!(registry.owned(&stranger).count(), 0);
            assert_eq!(registry.unowned(), 0);
        }
        assert!(registry.get(&vault.id, &ines).is_ok());

        // Somebody else authorising the same folder gets their own entry and is not told.
        let (theirs, claimed) = registry
            .add(folder.path(), "notes".into(), read_only(), &person("lucia"))
            .expect("a second person");
        assert!(!claimed);
        assert_ne!(theirs.id, vault.id);
    }

    #[test]
    fn a_grant_from_before_accounts_permits_nothing_until_approved_again() {
        let folder = tempfile::tempdir().expect("tempdir");
        let old = serde_json::json!({ "vaults": { "old": {
            "id": "old", "label": "notes", "path": folder.path().canonicalize().expect("path"),
            "grants": { "read": true, "capture": true, "git": true },
            "added_at": "2026-01-01T00:00:00Z", "space_id": "space-1"
        }}});
        let mut registry: Registry = serde_json::from_value(old).expect("old registry");
        let ines = person("ines");
        assert_eq!(registry.unowned(), 1);
        assert_eq!(registry.owned(&ines).count(), 0);
        assert!(registry.get("old", &ines).is_err());

        let (vault, claimed) = registry
            .add(folder.path(), "notes".into(), read_only(), &ines)
            .expect("approve again");
        assert!(claimed);
        assert_eq!(registry.unowned(), 0);
        assert!(!vault.grants.capture && !vault.grants.git);
        assert_eq!(vault.space_id, None);
    }

    #[test]
    fn capture_implies_read() {
        let vault = vault_with(Grants {
            read: false,
            capture: true,
            git: false,
        });
        assert!(vault.require(Operation::Capture).is_err());

        let vault = vault_with(Grants {
            read: true,
            capture: true,
            git: false,
        });
        assert!(vault.require(Operation::Capture).is_ok());
        assert!(vault.require(Operation::Read).is_ok());
    }

    #[test]
    fn grants_do_not_leak_into_one_another() {
        let vault = vault_with(Grants {
            read: true,
            capture: false,
            git: false,
        });
        assert!(vault.require(Operation::Read).is_ok());
        assert!(vault.require(Operation::Capture).is_err());
        assert!(vault.require(Operation::Git).is_err());
    }

    #[test]
    fn a_folder_with_no_grants_can_do_nothing() {
        let vault = vault_with(Grants::default());
        for operation in [Operation::Read, Operation::Capture, Operation::Git] {
            assert!(vault.require(operation).is_err());
        }
    }

    #[test]
    fn refuses_overlapping_folders() {
        let parent = tempfile::tempdir().expect("tempdir");
        let child = parent.path().join("inner");
        fs::create_dir_all(&child).expect("mkdir");

        let mut registry = Registry::default();
        registry
            .add(parent.path(), "outer".into(), read_only(), &person("ines"))
            .expect("first add");

        assert!(registry
            .add(&child, "inner".into(), read_only(), &person("ines"))
            .is_err());
    }

    #[test]
    fn formats_a_known_instant() {
        assert_eq!(format_rfc3339(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_rfc3339(1_700_000_000), "2023-11-14T22:13:20Z");
    }
}
