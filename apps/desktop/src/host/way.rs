//! What a page may ask the native side for, and how that goes out.

use reqwest::Method;
use serde_json::Value;

use super::is_uuid;

/// How an operation goes out.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Way {
    /// With the session of this device, and only with one.
    SignedIn,
    /// Without a session, whether or not there is one.
    Stranger,
    /// Without one too, and the answer holds a new session. It stays on this side.
    Entering,
}

/// The operations the webview may ask for, spelled exactly one way. Everything
/// else is refused, above all what would let another client in. A new
/// operation is added here on purpose.
pub(super) fn way(method: &Method, path: &str, body: Option<&str>) -> Option<Way> {
    let segments: Vec<_> = path.strip_prefix("/api/")?.split('/').collect();
    if *method == Method::GET {
        return matches!(segments[..], ["health" | "readiness"]).then_some(Way::SignedIn);
    }
    match segments[..] {
        ["claim" | "sign-in"] | ["invitations", "join"] => return Some(Way::Entering),
        ["password", "link" | "reset"] => return Some(Way::Stranger),
        // Whoever has no session yet looks at an invitation as nobody.
        ["invitations", "preview"] => {
            let said: Option<Value> = body.and_then(|body| serde_json::from_str(body).ok());
            let nobody = said.is_some_and(|said| said["actor"].is_null());
            return Some(if nobody { Way::Stranger } else { Way::SignedIn });
        }
        _ => {}
    }
    let known = match segments[..] {
        // Of an account only the name and the photo can change here. Its email address and password
        // take a browser.
        // The address can only be read too, because a browser finds out what others reach at it.
        // An agent is only allowed in a browser, and disconnected anywhere.
        ["sessions" | "workspaces" | "account" | "address" | "agents" | "version"]
        | ["sessions", "revoke"]
        | ["agents", "disconnect"]
        | ["account", "name" | "photo"]
        | ["account", "photo", "remove"]
        | ["workspaces", "create"]
        | ["invitations", "accept"]
        | ["version", "check" | "daily" | "update" | "dismiss"] => true,
        [
            "workspaces",
            id,
            "open" | "rename" | "picture" | "blocks" | "layout" | "members" | "invitations"
            | "transfer" | "leave" | "delete" | "settings",
        ]
        | [
            "workspaces",
            id,
            "blocks",
            "changes" | "add" | "edit" | "share" | "remove",
        ]
        | [
            "workspaces",
            id,
            "records",
            "list" | "ids" | "hits" | "read" | "save" | "history" | "fields" | "similar" | "undo"
            | "erase" | "mentions" | "run",
        ]
        | ["workspaces", id, "files", "upload" | "download"]
        | ["workspaces", id, "records", "run", "keep"]
        | ["workspaces", id, "records", "options", "change"]
        | ["workspaces", id, "members", "role" | "remove"]
        | ["workspaces", id, "crm", "settings" | "pipeline"]
        | ["workspaces", id, "crm", "pipeline", "stage"]
        | ["workspaces", id, "crm", "settings", "change"]
        | ["workspaces", id, "picture", "remove"]
        | ["pictures", id]
        | [
            "workspaces",
            id,
            "invitations",
            "create" | "replace" | "revoke",
        ] => is_uuid(id),
        _ => false,
    };
    known.then_some(Way::SignedIn)
}

/// Transfers have no total deadline. The server stops an idle upload.
pub(super) fn transfers(path: &str) -> bool {
    path.strip_prefix("/api/workspaces/")
        .and_then(|within| within.split_once('/'))
        .is_some_and(|(_, what)| matches!(what, "files/upload" | "files/download"))
}

/// Erasing records, removing a stage with all of its deals or bringing it back, and deleting a
/// workspace. Giving up on one early would undo it.
pub(super) fn removes_much(path: &str) -> bool {
    const MUCH: [&str; 4] = [
        "records/erase",
        "records/options/change",
        "records/undo",
        "delete",
    ];
    let within = path.strip_prefix("/api/workspaces/");
    let what = within.and_then(|within| within.split_once('/'));
    what.is_some_and(|(_, what)| MUCH.contains(&what))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_transfers_have_no_deadline() {
        assert!(transfers("/api/workspaces/w1/files/upload"));
        assert!(transfers("/api/workspaces/w1/files/download"));
        assert!(!transfers("/api/workspaces/w1/records/save"));
    }

    #[test]
    fn only_what_removes_much_takes_long() {
        assert!(removes_much("/api/workspaces/w1/records/erase"));
        assert!(removes_much("/api/workspaces/w1/records/options/change"));
        assert!(removes_much("/api/workspaces/w1/delete"));
        assert!(!removes_much("/api/workspaces/w1/records/save"));
    }
}
