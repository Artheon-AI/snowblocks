//! An ordinary record made for one stay in a closing stage. The last values
//! supplied by the rule are independent: a hand-written title gives no reason
//! to stop passing on changes of owner.
mod memory;

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use self::memory::{Memory, memory};
pub(in crate::native_blocks::crm) use self::memory::{part, remember};
use super::{NAME, STAGE};
use crate::platform::Failure;
use crate::records::{
    Action, Around, EditField, Effect, Field, Following, Loaded, Settled, StandsFor, said,
};

const OWNER: Field = Field::once("owner");
const AGAIN: Field = Field::once("try_again_on");

struct Rule {
    stage: &'static str,
    purpose: &'static str,
    field: Field,
    title: fn(&str) -> String,
    leave: fn() -> Action,
    replace: fn(&Memory, Option<&str>, &str) -> bool,
    due: fn(&Loaded, &Calendar, &str, bool, Option<&str>) -> Option<Appointment>,
    move_due: fn(bool, &Memory, &str) -> bool,
}

struct Appointment {
    for_day: String,
    due: String,
}

type Calendar = HashMap<Uuid, Appointment>;

const RULES: &[Rule] = &[
    Rule {
        stage: "lost",
        purpose: "try_again",
        field: AGAIN,
        title: |name| format!("Try {} again", name.chars().take(390).collect::<String>()),
        leave: || Action::Finish,
        replace: |memory, old, day| {
            day != old.or(memory.due.as_deref()).unwrap_or(&memory.made_for)
        },
        due: |deal, _, today, first, _| {
            let day = deal.fields.get(&AGAIN)?.as_str()?;
            (!first || day > today).then(|| Appointment {
                for_day: day.into(),
                due: day.into(),
            })
        },
        move_due: |_, _, _| true,
    },
    Rule {
        stage: "won",
        purpose: "renew",
        field: Field::once("runs_until"),
        title: |name| format!("Renew: {}", name.chars().take(393).collect::<String>()),
        leave: || Action::Delete,
        replace: |memory, _, end| end >= memory.longer.as_str(),
        due: |deal, calendar, today, _, old| {
            let end = calendar.get(&deal.id)?;
            // Time alone cannot cancel a reminder already made.
            (end.for_day.as_str() >= today || old == Some(&end.for_day)).then(|| Appointment {
                for_day: end.for_day.clone(),
                due: end.due.as_str().max(today).into(),
            })
        },
        move_due: |manual, memory, end| !manual || end >= memory.longer.as_str(),
    },
];

/// The saved row still has the old end. Ask the same function as the page,
/// once for all the new values, before writing any of them.
async fn calendar(
    db: &mut PgConnection,
    around: &Around<'_>,
    settled: &[Settled<'_>],
) -> Result<Calendar, Failure> {
    let mut contracts = Vec::new();
    for one in settled {
        let deal = one.after;
        if around.meaning(&deal.fields, &STAGE) == Some("won")
            && let Some(value) = deal.fields.get(&Field::once("value"))
            && !value["monthly"].is_null()
        {
            contracts.push(
                json!({"id":deal.id,"closed":deal.fields.get(&super::CLOSED),
                "monthly":value["monthly"],"months":value["months"]}),
            );
        }
    }
    if contracts.is_empty() {
        return Ok(Calendar::new());
    }
    let rows = sqlx::query!(
        r#"WITH contracts AS (SELECT id, runs_until(closed,monthly,months) AS ends
            FROM jsonb_to_recordset($1) AS d(id uuid, closed date, monthly numeric, months smallint))
        SELECT id AS "id!",day(ends) AS "ends!", day((ends - interval '1 month')::date) AS "due!"
        FROM contracts WHERE ends IS NOT NULL"#,
        Value::Array(contracts)
    ).fetch_all(db).await?;
    Ok(rows
        .into_iter()
        .map(|one| {
            (
                one.id,
                Appointment {
                    for_day: one.ends,
                    due: one.due,
                },
            )
        })
        .collect())
}

/// A deal can gain or lose its first task while another save waits. Only look
/// after locking the deal, before locking any records of the next kind.
pub(super) async fn companions(
    db: &mut PgConnection,
    workspace: Uuid,
    around: Around<'_>,
    before: &[&Loaded],
) -> Result<Vec<(Uuid, &'static str, Uuid)>, Failure> {
    let ids: Vec<_> = before
        .iter()
        .filter(|one| RULES.iter().any(|rule| rule.applies(&around, one)))
        .map(|one| one.id)
        .collect();
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let rows = sqlx::query!(
        r#"SELECT DISTINCT m.deal_id, m.task_id AS "id!" FROM made_tasks m
        WHERE m.workspace_id=$1 AND m.deal_id=ANY($2) AND m.task_id IS NOT NULL
            AND m.stay=(SELECT s.number FROM deal_stays s WHERE s.workspace_id=$1
                AND s.deal_id=m.deal_id AND s.counts ORDER BY s.number DESC LIMIT 1)"#,
        workspace,
        &ids
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| (row.deal_id, "task", row.id))
        .collect())
}

pub(super) async fn following(
    db: &mut PgConnection,
    workspace: Uuid,
    actor: Option<Uuid>,
    around: Around<'_>,
    settled: &[Settled<'_>],
    held: &HashMap<Uuid, Loaded>,
) -> Result<Vec<Following>, Failure> {
    let mut effects = Vec::new();
    let calendar = calendar(db, &around, settled).await?;
    for rule in RULES {
        let cases: Vec<_> = settled
            .iter()
            .filter_map(|one| {
                // History restores the original task itself. A task made in a
                // later save is absent there, but must also end with its stay,
                // and have the name and the owner that the deal has again.
                let applies = rule.applies(&around, one.after);
                let stayed = one.before.is_some_and(|was| rule.applies(&around, was));
                if around.undoes() && applies && !stayed {
                    return None;
                }
                let old = one
                    .before
                    .filter(|was| rule.applies(&around, was))
                    .and_then(|was| rule.day(was));
                let next = applies
                    .then(|| (rule.due)(one.after, &calendar, around.today(), actor.is_none(), old))
                    .flatten();
                if old.is_none() && next.is_none() {
                    return None;
                }
                if old == next.as_ref().map(|day| day.for_day.as_str())
                    && one.before.is_some_and(|was| {
                        owner(was) == owner(one.after)
                            && was.fields.get(&NAME) == one.after.fields.get(&NAME)
                    })
                {
                    return None;
                }
                Some((one, next))
            })
            .collect();
        if cases.is_empty() {
            continue;
        }
        let current: Vec<_> = cases
            .iter()
            .filter(|(one, _)| one.before.is_some_and(|was| rule.applies(&around, was)))
            .map(|(one, _)| one.after.id)
            .collect();
        let memory = memory(db, workspace, &current).await?;
        let owners: Vec<_> = cases
            .iter()
            .filter_map(|(one, _)| owner(one.after))
            .chain(memory.values().filter_map(|m| m.owner))
            .collect();
        let present: HashSet<_> = sqlx::query_scalar!(
            "SELECT account_id FROM memberships WHERE workspace_id=$1 AND account_id=ANY($2)
                ORDER BY account_id FOR KEY SHARE",
            workspace,
            &owners
        )
        .fetch_all(&mut *db)
        .await?
        .into_iter()
        .collect();
        for (one, next) in cases {
            let previous = memory.get(&one.after.id);
            let task = previous.and_then(|m| held.get(&m.task_id?));
            let who = owner(one.after)
                .filter(|id| present.contains(id))
                .or_else(|| {
                    // A fallback does not pass from one editor to the next on a rename.
                    let same = one.before.and_then(owner) == owner(one.after);
                    previous
                        .filter(|_| same)
                        .and_then(|m| m.owner)
                        .filter(|id| present.contains(id))
                        .or(actor)
                });
            if let Some(effect) = rule.decide(&around, one, previous, task, who, next.as_ref()) {
                effects.push(effect);
            }
        }
    }
    Ok(effects)
}

fn owner(one: &Loaded) -> Option<Uuid> {
    said(&one.fields, &OWNER).parse().ok()
}

impl Rule {
    fn day<'a>(&self, deal: &'a Loaded) -> Option<&'a str> {
        deal.fields.get(&self.field)?.as_str()
    }

    fn applies(&self, around: &Around<'_>, one: &Loaded) -> bool {
        around.meaning(&one.fields, &STAGE) == Some(self.stage)
    }

    fn decide(
        &self,
        around: &Around<'_>,
        one: &Settled<'_>,
        previous: Option<&Memory>,
        task: Option<&Loaded>,
        who: Option<Uuid>,
        next: Option<&Appointment>,
    ) -> Option<Following> {
        let deal = one.after;
        let old = one
            .before
            .filter(|was| self.applies(around, was))
            .and_then(|was| self.day(was));
        let appointment = next.map(|day| day.for_day.as_str());
        let day = next.map(|day| day.due.as_str());
        let effect = |action: Action| {
            let what = match &action {
                Action::Add(_) => "added",
                Action::Delete => "deleted",
                Action::Finish => "finished",
                Action::Edit(_) => "edited",
                Action::Restore(_) => "restored",
            };
            let sets_day = match &action {
                Action::Add(_) => true,
                Action::Edit(edits) | Action::Restore(edits) => {
                    edits.iter().any(|e| e.field == "due")
                }
                Action::Delete | Action::Finish => false,
            };
            Following {
                effect: Effect {
                    source: deal.id,
                    purpose: self.purpose.to_owned(),
                    what: what.to_owned(),
                    day: if sets_day {
                        day.map(str::to_owned)
                    } else {
                        task.and_then(|t| t.fields.get(&Field::once("due"))?.as_str())
                            .map(str::to_owned)
                    },
                },
                kind: "task",
                id: task.map(|t| t.id),
                action,
                stands_for: None,
            }
        };
        let open = task.filter(|t| !t.fields.contains_key(&Field::once("finished_at")));
        let visible = open.is_some_and(|t| t.trashed_at.is_none());
        if !self.applies(around, deal) {
            return visible.then(|| effect((self.leave)()));
        }
        let undoes = around.undoes();
        let Some((day, appointment)) = day.zip(appointment) else {
            return (visible && old.is_some() && !undoes).then(|| effect(Action::Delete));
        };
        let moved = old != Some(appointment) && !undoes;
        let for_the_day = |action: Action| Following {
            stands_for: moved.then(|| StandsFor {
                field: Field::once("due"),
                says: day.into(),
                what: appointment.to_owned(),
            }),
            ..effect(action)
        };
        let title = (self.title)(said(&deal.fields, &NAME));
        let restore = !visible && moved && previous.is_some_and(|m| m.automatic);
        if let Some((task, memory)) = open.zip(previous).filter(|_| visible || restore) {
            let mut edits = Vec::new();
            let mut pass = |field, value: Value| {
                let saw = task.fields.get(&Field::once(field));
                if saw != Some(&value) {
                    edits.push(EditField {
                        field: field.to_owned(),
                        saw: saw.cloned(),
                        want: Some(value),
                    });
                }
            };
            let manual = memory.due.as_deref()
                != task.fields.get(&Field::once("due")).and_then(Value::as_str);
            if moved && (self.move_due)(manual, memory, appointment) {
                pass("due", day.into());
            }
            if memory.title.as_deref() == Some(said(&task.fields, &Field::once("title"))) {
                pass("title", title.into());
            }
            if !memory.assigned
                && memory.owner == owner(task)
                && let Some(who) = who
            {
                pass("owner", json!(who));
            }
            return if restore {
                Some(for_the_day(Action::Restore(edits)))
            } else {
                // It can be on that day already.
                (moved || !edits.is_empty()).then(|| for_the_day(Action::Edit(edits)))
            };
        }
        // A person finished or deleted it, or it was erased. Only a new
        // appointment can make a replacement, never a correction of the name.
        // No person ended one that was put away with its day and then erased.
        let ended = previous.filter(|m| m.task_id.is_some() || !m.automatic);
        if !moved || ended.is_some_and(|m| !(self.replace)(m, old, appointment)) {
            return None;
        }
        let fields =
            json!({"title":title,"due":day,"owner":who,"about":[{"kind":"deal","id":deal.id}]});
        Some(for_the_day(Action::Add(fields.as_object()?.clone())))
    }
}
