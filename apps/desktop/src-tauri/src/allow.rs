//! What the WebView may ask the Brain Server for.
//!
//! An allowlist of method and path, one line per request the interface makes. Everything else is
//! refused, which is what keeps the routes that answer with a credential (sign-in, setup, device
//! enrollment, tokens) out of reach without anybody having to remember to name them.

use reqwest::Method;

/// `{}` stands for one id.
const ALLOWED: &[(&str, &[&str])] = &[
    (
        "GET",
        &[
            "/v1/me",
            "/v1/people",
            "/v1/admin/people",
            "/v1/spaces/{}/members",
            "/v1/missions",
            "/v1/missions/{}",
            "/v1/missions/{}/timeline",
            "/v1/missions/{}/move",
            "/v1/notes",
            "/v1/notes/{}",
            "/v1/evidence/{}/missions",
            "/v1/evidence/{}/deletion",
            "/v1/mission-suggestions",
            "/v1/claims/review-queue",
            "/v1/claims/{}/provenance",
            "/v1/graph",
            "/v1/entities",
            "/v1/audit",
            "/v1/evidence/audio",
            "/v1/evidence/{}/audio",
            "/v1/notifications",
            "/v1/attention/preferences",
            "/v1/devices",
        ],
    ),
    (
        "POST",
        &[
            "/v1/auth/password",
            "/v1/admin/people",
            "/v1/admin/people/{}/setup-code",
            "/v1/spaces",
            "/v1/spaces/{}/members",
            "/v1/spaces/{}/leave",
            "/v1/missions",
            "/v1/missions/{}/transitions",
            "/v1/missions/{}/move",
            "/v1/missions/{}/notes",
            "/v1/missions/{}/notes/{}/unlink",
            "/v1/missions/{}/notes/{}/dismiss",
            "/v1/missions/{}/entities",
            "/v1/evidence/reread-corrected",
            "/v1/claims/proposals",
            "/v1/claims/{}/accept",
            "/v1/claims/{}/correct",
            "/v1/claims/{}/retract",
            "/v1/contradictions/{}/resolve",
            "/v1/open-loops/{}/answer",
            "/v1/captures",
            "/v1/uploads",
            "/v1/search",
            "/v1/entities/backfill",
            "/v1/entities/{}/merge",
            "/v1/entities/{}/split",
            "/v1/entities/{}/names",
            "/v1/entities/{}/rename",
            "/v1/notifications/read",
            // Answers with a pairing code, which is there to be shown, and no token.
            "/v1/devices/enrollments",
        ],
    ),
    (
        "PATCH",
        &[
            "/v1/admin/people/{}",
            "/v1/spaces/{}/members/{}",
            "/v1/evidence/{}/transcript",
            "/v1/evidence/{}",
        ],
    ),
    ("PUT", &["/v1/attention/preferences"]),
    (
        "DELETE",
        &[
            "/v1/spaces/{}/members/{}",
            "/v1/devices/{}",
            "/v1/evidence/{}",
        ],
    ),
];

/// The method to send, when this request is one the interface makes. `path` is the path of the
/// URL after joining, so dot segments have already been resolved.
pub fn allowed(method: &str, path: &str) -> Option<Method> {
    let method = method.to_ascii_uppercase();
    let (_, patterns) = ALLOWED.iter().find(|(name, _)| *name == method)?;
    patterns
        .iter()
        .any(|pattern| matches(pattern, path))
        .then(|| Method::from_bytes(method.as_bytes()).ok())
        .flatten()
}

fn matches(pattern: &str, path: &str) -> bool {
    let id = |part: &str| {
        !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    };
    let mut parts = path.split('/');
    pattern.split('/').all(|expected| {
        parts.next().is_some_and(|part| {
            if expected == "{}" {
                id(part)
            } else {
                part == expected
            }
        })
    }) && parts.next().is_none()
}

/// A second line: whatever the route, an answer carrying a token does not cross to the WebView.
pub fn carries_token(body: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(body).is_ok_and(|value| {
        ["access_token", "refresh_token", "token"]
            .iter()
            .any(|key| value.get(key).is_some())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_that_answers_with_a_credential_is_allowed() {
        for path in [
            "/v1/auth/login",
            "/v1/auth/setup",
            "/v1/devices/enroll",
            "/v1/devices",
            "/v1/devices/token",
            "/v1/devices/d-1/token",
            "/v1/workers/token",
            "/v1/realtime/tickets",
            "/v1/auth/logout",
        ] {
            assert_eq!(allowed("POST", path), None, "{path}");
        }
    }

    #[test]
    fn the_requests_the_interface_makes_are_allowed() {
        assert_eq!(
            allowed("put", "/v1/attention/preferences"),
            Some(Method::PUT)
        );
        assert_eq!(
            allowed("POST", "/v1/devices/enrollments"),
            Some(Method::POST)
        );
        assert_eq!(allowed("GET", "/v1/missions/m-1"), Some(Method::GET));
        assert_eq!(
            allowed("DELETE", "/v1/spaces/a-1/members/b-2"),
            Some(Method::DELETE)
        );
        assert_eq!(allowed("DELETE", "/v1/devices/d-1"), Some(Method::DELETE));
    }

    #[test]
    fn notes_and_their_missions_are_allowed() {
        for path in [
            "/v1/notes",
            "/v1/notes/n-1",
            "/v1/evidence/e-1/missions",
            "/v1/mission-suggestions",
        ] {
            assert_eq!(allowed("GET", path), Some(Method::GET), "{path}");
        }
        for path in [
            "/v1/missions/m-1/notes",
            "/v1/missions/m-1/notes/e-1/unlink",
            "/v1/missions/m-1/notes/e-1/dismiss",
            "/v1/missions/m-1/entities",
            "/v1/evidence/reread-corrected",
        ] {
            assert_eq!(allowed("POST", path), Some(Method::POST), "{path}");
        }
        assert_eq!(allowed("DELETE", "/v1/notes/n-1"), None);
    }

    #[test]
    fn a_mission_can_be_moved() {
        for method in ["GET", "POST"] {
            assert!(
                allowed(method, "/v1/missions/m-1/move").is_some(),
                "{method}"
            );
        }
        assert_eq!(allowed("DELETE", "/v1/missions/m-1/move"), None);
        assert_eq!(allowed("POST", "/v1/missions/m-1"), None);
    }

    #[test]
    fn a_note_can_be_renamed() {
        assert_eq!(allowed("PATCH", "/v1/evidence/e-1"), Some(Method::PATCH));
        assert_eq!(allowed("PATCH", "/v1/evidence"), None);
        assert_eq!(allowed("PATCH", "/v1/evidence/e-1/content"), None);
    }

    #[test]
    fn a_note_can_be_deleted() {
        assert_eq!(
            allowed("GET", "/v1/evidence/e-1/deletion"),
            Some(Method::GET)
        );
        assert_eq!(allowed("DELETE", "/v1/evidence/e-1"), Some(Method::DELETE));
        assert_eq!(allowed("DELETE", "/v1/evidence/e-1/content"), None);
        assert_eq!(allowed("DELETE", "/v1/evidence"), None);
    }

    #[test]
    fn the_method_and_the_whole_path_have_to_match() {
        for (method, path) in [
            ("DELETE", "/v1/spaces/a-1"),
            ("DELETE", "/v1/claims/c-1"),
            ("DELETE", "/v1/devices/d-1/keys"),
            ("DELETE", "/v1/devices/"),
            ("PUT", "/v1/me"),
            ("GET", "/v1/me/"),
            ("GET", "/v1/missions/a%2Fb"),
            ("OPTIONS", "/v1/me"),
        ] {
            assert_eq!(allowed(method, path), None, "{method} {path}");
        }
    }

    #[test]
    fn an_answer_with_a_token_is_recognised() {
        assert!(carries_token(r#"{"access_token":"x"}"#));
        assert!(!carries_token(r#"{"setup_code":"x"}"#));
        assert!(!carries_token(""));
    }
}
