//! An ordinary save compares documents only after it has locked and read them.
//! An undo keeps the usual rule for a whole field.
use serde_json::Value;
use snowblocks_actions::document;

use super::request::{LineConflict, Problem, Reason};
use super::{Found, Read, What, described};

pub(super) type Conflicts = Vec<Vec<LineConflict>>;

fn text(value: Option<&Value>) -> &str {
    value.and_then(Value::as_str).unwrap_or_default()
}

pub(super) fn merge(
    read: &mut [Read<'_>],
    found: &Found,
    problems: &mut Vec<Problem>,
) -> Option<Conflicts> {
    let mut replies = None;
    let count = read.len();
    for one in read {
        let What::Change(edits, None) = &mut one.what else {
            continue;
        };
        let Some(record) = one.asked.id.and_then(|id| found.records.get(&id)) else {
            continue;
        };
        for edit in edits {
            let Some(of) = described(one.fields, &edit.field.name).filter(|of| of.document) else {
                continue;
            };
            let replies = replies.get_or_insert_with(|| vec![Vec::new(); count]);
            let now = record.fields.get(&edit.field);
            if now == edit.saw.as_ref() || now == edit.want.as_ref() {
                continue;
            }
            let (merged, conflicts) =
                document::merge(text(edit.saw.as_ref()), text(now), text(edit.want.as_ref()));
            let field = edit.field.name.to_string();
            let Ok((_, want)) = of.read(one.fields, &merged.into()) else {
                problems.push(Problem {
                    field: Some(field),
                    ..one.asked.problem(Reason::Invalid)
                });
                continue;
            };
            edit.saw = now.cloned();
            edit.want = want;
            replies[one.asked.at].extend(conflicts.into_iter().map(|both| LineConflict {
                field: field.clone(),
                line: both.line,
                saw: both.saw,
                saved: both.saved,
                want: both.want,
            }));
        }
    }
    replies
}
