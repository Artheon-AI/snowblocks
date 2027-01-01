//! An ordinary save compares documents only after it has locked and read them.
//! Undo uses the same comparison, reporting disputed lines as a field that partly stayed.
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
            if one.asked.yields == super::Yields::Everything && !conflicts.is_empty() {
                one.kept.push(super::Kept {
                    field: Some(edit.field.clone()),
                    want: edit.want.clone(),
                    because: super::Stays::Changed,
                });
            }
            edit.saw = now.cloned();
            edit.want = want;
            if one.asked.yields == super::Yields::Everything {
                continue;
            }
            replies[one.asked.at].extend(conflicts.into_iter().map(|both| LineConflict {
                field: field.clone(),
                line: both.line,
                want_line: both.want_line,
                saw: both.saw,
                saved: both.saved,
                want: both.want,
            }));
        }
    }
    replies
}

/// Append to the locked text. The writer supplies paragraph breaks, continues
/// a list of the same kind and numbers all its items together.
pub(super) fn append(read: &mut [Read<'_>], found: &Found, problems: &mut Vec<Problem>) {
    for one in read {
        let (super::Given::Append(more), What::Change(edits, None)) =
            (&one.asked.given, &mut one.what)
        else {
            continue;
        };
        let Some(record) = one.asked.id.and_then(|id| found.records.get(&id)) else {
            continue;
        };
        let Some(of) = one.fields.iter().find(|f| f.document) else {
            continue;
        };
        let super::Type::Text { longest, .. } = of.is else {
            continue;
        };
        let field = of.field(String::new());
        let saw = record.fields.get(&field);
        let before = text(saw);
        let mut blocks = document::read(before);
        let mut extra = document::read(more);
        let empty = extra.is_empty();
        let gap = document::gap(&blocks, &extra);
        blocks.append(&mut extra);
        let after = document::write(&blocks);
        let left = longest.saturating_sub(before.chars().count() + gap);
        if empty || after.chars().count() > longest {
            let message = if empty {
                "There is no text to append.".to_owned()
            } else {
                format!("There is room for {left} more characters.")
            };
            problems.push(Problem {
                field: Some(field.name.to_string()),
                message: Some(message),
                ..one.asked.problem(Reason::Invalid)
            });
        } else {
            edits.push(super::Edit {
                field,
                saw: saw.cloned(),
                want: Some(after.into()),
            });
        }
    }
}

/// Check the result of the merge. A guess at an ID outside the workspace
/// must behave exactly like a guess at an ID that does not exist.
pub(super) async fn check(
    write: &mut crate::platform::Write,
    workspace: uuid::Uuid,
    read: &mut [Read<'_>],
    problems: &mut Vec<Problem>,
) -> Result<(), crate::platform::Failure> {
    let added: std::collections::BTreeSet<_> = read
        .iter()
        .filter(|one| matches!(one.what, What::Add(_)))
        .filter_map(|one| Some((one.asked.kind.name(), one.asked.id?)))
        .collect();
    for one in read {
        let Some(of) = one.fields.iter().find(|f| f.document) else {
            continue;
        };
        let field = of.field(String::new());
        let Some(value) = (match &mut one.what {
            What::Add(fields) => fields.get_mut(&field),
            What::Change(edits, _) => edits
                .iter_mut()
                .find(|e| e.field == field)
                .and_then(|e| e.want.as_mut()),
        }) else {
            continue;
        };
        let raw = text(Some(value));
        if !raw.contains("@[") {
            continue;
        }
        let mut blocks = document::read(raw);
        let proposed: Value = document::mentions(&blocks)
            .map(|m| serde_json::json!(m))
            .collect();
        let valid = one
            .asked
            .kind
            .mention_targets(
                write.db(),
                workspace,
                one.asked.id,
                proposed,
                one.asked.yields == super::Yields::Everything,
            )
            .await?;
        let valid: std::collections::BTreeSet<_> = valid
            .iter()
            .map(|(kind, id)| (kind.as_str(), *id))
            .collect();
        document::keep_mentions(&mut blocks, |m| {
            uuid::Uuid::parse_str(&m.id).is_ok_and(|id| {
                let key = (m.mention.as_str(), id);
                valid.contains(&key) || added.contains(&key)
            })
        });
        let saved = document::write(&blocks);
        let too_many = document::mentions(&blocks).count() > 200;
        if too_many
            || matches!(of.is,super::Type::Text{longest,..} if saved.chars().count()>longest)
        {
            problems.push(Problem {
                field: Some(field.name.to_string()),
                message: too_many.then(|| "Use at most 200 mentions in one text.".to_owned()),
                ..one.asked.problem(Reason::Invalid)
            });
        } else if raw != saved {
            *value = saved.into();
        }
    }
    Ok(())
}
