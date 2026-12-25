//! How one member arranged the blocks for themselves. `migrations/003_blocks.sql`
//! explains what is kept, and why nobody else hears of it.
use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::types::Json;
use utoipa::ToSchema;

use super::records::{BlockChange, Effect, Layout, LayoutEntry, Point, few, points};
use crate::platform::{
    Change, Database, Failure, Operation, Taken, Turn, WorkspaceContext, digest, valid_name,
    valid_operation,
};

/// More than anyone arranges by hand. They keep one member's layout small enough
/// to save and send as a whole, and fit the size of a request, see `http.rs`.
const MOST_FOLDERS: usize = 100;
const MOST_BLOCKS: usize = 1000;

/// One member's arrangement, as they ask for it. It may name blocks that
/// were removed since, and lack others that were added. Leave out the first and
/// show the others at the end, in the order they were added. A block in `off` is not on the
/// rail, and stays that way until the member brings it back.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Arrangement {
    /// None means that every block is in the order it was added.
    pub entries: Vec<LayoutEntry>,
    /// The IDs of the blocks that the member took off their rail. None of them is in `entries`.
    /// It has to be there, so that a client that knows nothing of it cannot empty it unnoticed.
    pub off: Vec<String>,
    /// The operation that last changed the place of a block or of a folder, by its ID,
    /// the look of a folder, by `look:` and its ID, or all of it, by `reset`. It tells a
    /// client whether another one got there first.
    pub changed: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ArrangeBlocks {
    pub workspace: WorkspaceContext,
    /// Chosen by the client for this one change and repeated on every retry.
    pub operation_id: String,
    /// Every point that the layout and the blocks in it rely on.
    #[serde(deserialize_with = "few")]
    #[schema(max_items = 50)]
    pub seen: Vec<Point>,
    /// The version of the layout this one was made from. If another client of the
    /// same member saved one since, nothing is changed.
    pub version: i64,
    pub layout: Arrangement,
}

/// An ID as this instance and `crypto.randomUUID` write it.
fn valid_id(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => matches!(b, b'0'..=b'9' | b'a'..=b'f'),
        })
}

/// Everything once, on the rail or off it, folders with something in them, and nothing beyond the limits.
fn check(arrangement: &mut Arrangement) -> Result<(), Failure> {
    let Arrangement {
        entries,
        off,
        changed,
    } = arrangement;
    let mut ids = HashSet::new();
    let mut dressed = HashSet::new();
    let mut folders = 0;
    let mut distinct = true;
    for entry in entries {
        match entry {
            LayoutEntry::Block(id) => distinct &= ids.insert(id.as_str()),
            LayoutEntry::Folder(folder) => {
                if !valid_name(&folder.name) {
                    return Err(Failure::InvalidName);
                }
                folder.name = folder.name.trim().to_owned();
                folders += 1;
                dressed.insert(folder.id.as_str());
                distinct &= !folder.blocks.is_empty() && ids.insert(folder.id.as_str());
                for id in &folder.blocks {
                    distinct &= ids.insert(id.as_str());
                }
            }
        }
    }
    for id in &*off {
        distinct &= ids.insert(id.as_str());
    }
    let names = |what: &str| {
        what == "reset"
            || what
                .strip_prefix("look:")
                .map_or_else(|| ids.contains(what), |id| dressed.contains(id))
    };
    let known = changed
        .iter()
        .all(|(what, operation)| names(what) && valid_operation(operation));
    (distinct
        && known
        && folders <= MOST_FOLDERS
        && ids.len() - folders <= MOST_BLOCKS
        && ids.iter().all(|id| valid_id(id)))
    .then_some(())
    .ok_or(Failure::InvalidRequest)
}

/// Enough to recognise a retry, without keeping what it said in the history.
fn fingerprint(membership: &str, version: i64, arrangement: &Arrangement) -> Value {
    let Arrangement {
        entries,
        off,
        changed,
    } = arrangement;
    let request = json!([membership, version, entries, off, changed]);
    let hex = digest(&request.to_string())
        .into_iter()
        .fold(String::new(), |hex, byte| format!("{hex}{byte:02x}"));
    json!(hex)
}

/// A whole layout replaces the saved one, so it has to be made from that one. Otherwise it
/// is refused, whatever it says, and the client makes the same change to the newer layout.
fn replaceable(saved: Option<i64>, version: i64) -> Result<(), Failure> {
    let same = saved.unwrap_or(0) == version;
    same.then_some(()).ok_or(Failure::LayoutChanged)
}

/// Save the layout of the member who asks. There is no way to name another one.
pub(crate) async fn arrange(
    db: &Database,
    input: ArrangeBlocks,
    token: &str,
    route: &str,
) -> Result<BlockChange, Failure> {
    let ArrangeBlocks {
        workspace,
        operation_id,
        seen,
        version,
        layout: mut arrangement,
    } = input;
    let workspace = workspace.at(route)?;
    let checked = if valid_operation(&operation_id) {
        check(&mut arrangement)
    } else {
        Err(Failure::InvalidRequest)
    };
    if let Err(refused) = checked {
        // An invalid layout must not mask an ended session or lost access.
        workspace.allows(db, token, |_| true).await?;
        return Err(refused);
    }
    let operation = Operation {
        id: &operation_id,
        request: &fingerprint(&workspace.membership_id, version, &arrangement),
        outline: None,
        seen: &points(&seen),
        version,
    };
    // A member arranges their own rail in any role.
    let (mark, layout) = match Turn::take_for(db, &workspace, token, |_| true, &operation).await? {
        Taken::New(turn) => save(turn, &operation, arrangement).await?,
        Taken::Repeated(turn, _) => newest(turn).await?,
    };
    Ok(BlockChange {
        position: layout.version,
        mark,
        operation_id,
        effect: Effect::Layout(Some(layout)),
    })
}

async fn save(
    mut turn: Turn,
    operation: &Operation<'_>,
    arrangement: Arrangement,
) -> Result<(String, Layout), Failure> {
    let (membership, next) = (turn.membership, turn.next);
    let saved = sqlx::query_scalar!(
        "SELECT version FROM layouts WHERE membership_id = $1 FOR UPDATE",
        membership,
    )
    .fetch_optional(turn.db())
    .await?;
    replaceable(saved, operation.version)?;
    let Arrangement {
        entries,
        off,
        changed,
    } = arrangement;
    sqlx::query!(
        "INSERT INTO layouts (membership_id, version, entries, off, changed)
        VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (membership_id) DO UPDATE SET version = excluded.version,
            entries = excluded.entries, off = excluded.off, changed = excluded.changed",
        membership,
        next,
        json!(entries),
        json!(off),
        json!(changed),
    )
    .execute(turn.db())
    .await?;
    let recorded = turn.record(operation, Change::Arranged).await?;
    let layout = Layout {
        version: recorded.position,
        entries,
        off,
        changed,
    };
    Ok((recorded.mark.to_string(), layout))
}

/// The answer to a retry. A later change may have saved a newer layout, and then it comes with
/// the mark of that change, because a client compares the version with the points it relies on.
async fn newest(mut turn: Turn) -> Result<(String, Layout), Failure> {
    let (workspace, membership) = (turn.workspace, turn.membership);
    let saved = sqlx::query!(
        r#"SELECT version, entries AS "entries: Json<Vec<LayoutEntry>>",
            off AS "off: Json<Vec<String>>",
            changed AS "changed: Json<BTreeMap<String, String>>", mark_at($1, version) AS "mark!"
        FROM layouts WHERE membership_id = $2"#,
        workspace,
        membership,
    )
    .fetch_one(turn.db())
    .await?;
    let layout = Layout {
        version: saved.version,
        entries: saved.entries.0,
        off: saved.off.0,
        changed: saved.changed.0,
    };
    Ok((saved.mark, layout))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::{Arrangement, check, fingerprint, replaceable};
    use crate::platform::Failure;

    const A: &str = "11111111-1111-4111-8111-111111111111";
    const B: &str = "22222222-2222-4222-8222-222222222222";
    const FOLDER: &str = "33333333-3333-4333-8333-333333333333";

    fn arrangement(entries: &Value, changed: &Value) -> Arrangement {
        with_off(entries, &[], changed)
    }

    fn with_off(entries: &Value, off: &[&str], changed: &Value) -> Arrangement {
        let layout = json!({ "entries": entries, "off": off, "changed": changed });
        serde_json::from_value(layout).unwrap()
    }

    fn checked(entries: &Value, changed: &Value) -> Result<(), Failure> {
        check(&mut arrangement(entries, changed))
    }

    fn folder(name: &str, blocks: &[&str]) -> Value {
        json!({ "folder": { "folder_id": FOLDER, "name": name, "paint": null, "blocks": blocks } })
    }

    #[test]
    fn a_layout_is_replaced_only_by_one_made_from_it() {
        assert_eq!(replaceable(Some(4), 4), Ok(()));
        assert_eq!(replaceable(Some(5), 4), Err(Failure::LayoutChanged));
        // Nobody saved one yet.
        assert_eq!(replaceable(None, 0), Ok(()));
        assert_eq!(replaceable(None, 4), Err(Failure::LayoutChanged));
    }

    #[test]
    fn each_block_has_one_place() {
        let none = &json!({});
        assert_eq!(checked(&json!([]), none), Ok(()));
        let apart = json!([{ "block": A }, folder("Sales", &[B])]);
        assert_eq!(checked(&apart, none), Ok(()));
        let invalid = Err(Failure::InvalidRequest);
        for twice in [
            json!([{ "block": A }, { "block": A }]),
            json!([{ "block": A }, folder("Sales", &[A])]),
            json!([folder("Sales", &[A, A])]),
            json!([folder("Sales", &[FOLDER])]),
        ] {
            assert_eq!(checked(&twice, none), invalid);
        }
        assert_eq!(checked(&json!([folder("Empty", &[])]), none), invalid);
        assert_eq!(checked(&json!([{ "block": "no-id" }]), none), invalid);
    }

    #[test]
    fn a_block_is_on_the_rail_or_off_it() {
        let check = |off: &[&str]| {
            let changed = json!({ B: "one" });
            check(&mut with_off(&json!([{ "block": A }]), off, &changed))
        };
        assert_eq!(check(&[B]), Ok(()));
        for wrong in [&[A, B][..], &[B, B], &[B, "no-id"], &[]] {
            assert_eq!(check(wrong), Err(Failure::InvalidRequest), "{wrong:?}");
        }
        // A client that does not know of it is refused and brings nothing back unasked.
        let older = json!({ "entries": [], "changed": {} });
        assert!(serde_json::from_value::<Arrangement>(older).is_err());
    }

    #[test]
    fn a_folder_has_a_name_without_space_around_it() {
        let mut named = arrangement(&json!([folder("  Sales ", &[A])]), &json!({}));
        assert_eq!(check(&mut named), Ok(()));
        assert_eq!(json!(named.entries), json!([folder("Sales", &[A])]));
        let blank = checked(&json!([folder(" ", &[A])]), &json!({}));
        assert_eq!(blank, Err(Failure::InvalidName));
    }

    #[test]
    fn only_what_is_there_can_have_changed() {
        let look = format!("look:{FOLDER}");
        let entries = json!([{ "block": A }, folder("Sales", &[B])]);
        for what in [A, B, FOLDER, "reset", &*look] {
            assert_eq!(checked(&entries, &json!({ what: "one" })), Ok(()));
        }
        let elsewhere = format!("look:{A}");
        for (what, operation) in [(&*elsewhere, "one"), ("other", "one"), (A, "no id")] {
            let refused = checked(&entries, &json!({ what: operation }));
            assert_eq!(refused, Err(Failure::InvalidRequest));
        }
    }

    #[test]
    fn a_retry_says_the_same_and_nothing_else_does() {
        let one = || arrangement(&json!([{ "block": A }]), &json!({ A: "one" }));
        let first = fingerprint("member", 1, &one());
        assert_eq!(fingerprint("member", 1, &one()), first);
        let other = arrangement(&json!([{ "block": A }]), &json!({ A: "two" }));
        for another in [
            fingerprint("other", 1, &one()),
            fingerprint("member", 2, &one()),
            fingerprint("member", 1, &other),
            fingerprint(
                "member",
                1,
                &with_off(&json!([{ "block": A }]), &[B], &json!({ A: "one" })),
            ),
        ] {
            assert_ne!(another, first);
        }
    }
}
