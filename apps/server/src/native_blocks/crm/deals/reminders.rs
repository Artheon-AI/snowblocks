//! An ordinary record made for one stay in a closing stage. The last values
//! supplied by the rule are independent: a hand-written title gives no reason
//! to stop passing on changes of owner.
use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use super::{NAME, STAGE};
use crate::platform::Failure;
use crate::records::{
    Action, Around, Change, EditField, Effect, Field, Following, Loaded, Settled, said,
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
    due: fn(&str, &str) -> Option<String>,
    move_due: fn(bool) -> bool,
}

const RULES: &[Rule] = &[Rule {
    stage: "lost",
    purpose: "try_again",
    field: AGAIN,
    title: |name| format!("Try {} again", name.chars().take(390).collect::<String>()),
    leave: || Action::Finish,
    replace: |memory, old, day| day != old.or(memory.due.as_deref()).unwrap_or(&memory.made_for),
    due: |day, _today| Some(day.to_owned()),
    move_due: |_by_hand| true,
}];

/// A deal can gain or lose its first task while another save waits. Only look
/// after locking the deal, before locking any records of the next kind.
pub(super) async fn companions(
    db: &mut PgConnection,
    workspace: Uuid,
    around: Around<'_>,
    before: &[&Loaded],
) -> Result<Vec<(&'static str, Uuid)>, Failure> {
    let ids: Vec<_> = before
        .iter()
        .filter(|one| RULES.iter().any(|rule| rule.applies(&around, one)))
        .map(|one| one.id)
        .collect();
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let rows = sqlx::query_scalar!(
        r#"SELECT m.task_id AS "id!" FROM made_tasks m
        WHERE m.workspace_id=$1 AND m.deal_id=ANY($2) AND m.task_id IS NOT NULL
            AND m.stay=(SELECT s.number FROM deal_stays s WHERE s.workspace_id=$1
                AND s.deal_id=m.deal_id AND s.counts ORDER BY s.number DESC LIMIT 1)"#,
        workspace,
        &ids
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|id| ("task", id)).collect())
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
    for rule in RULES {
        let cases: Vec<_> = settled
            .iter()
            .filter(|one| {
                // History restores the original task itself. A task made in a
                // later save is absent there, but must also end with its stay.
                if around.undoes() && rule.applies(&around, one.after) {
                    return false;
                }
                (rule.applies(&around, one.after) && rule.day(one.after).is_some())
                    || one
                        .before
                        .is_some_and(|was| rule.applies(&around, was) && rule.day(was).is_some())
            })
            .collect();
        if cases.is_empty() {
            continue;
        }
        let current: Vec<_> = cases
            .iter()
            .filter(|one| one.before.is_some_and(|was| rule.applies(&around, was)))
            .map(|one| one.after.id)
            .collect();
        let memory = memory(db, workspace, &current).await?;
        let owners: Vec<_> = cases
            .iter()
            .filter_map(|one| owner(one.after))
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
        for one in cases {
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
            if let Some(effect) = rule.decide(&around, one, previous, task, who) {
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
    ) -> Option<Following> {
        let deal = one.after;
        let old = one.before.and_then(|deal| self.day(deal));
        let appointment = self.day(deal);
        let due = appointment.and_then(|day| (self.due)(day, around.today()));
        let day = due.as_deref();
        let effect = |action: Action| {
            let what = match &action {
                Action::Add(_) => "added",
                Action::Delete => "deleted",
                Action::Finish => "finished",
                Action::Edit(_) => "edited",
                Action::Restore(_) => "restored",
            };
            Following {
                effect: Effect {
                    source: deal.id,
                    purpose: self.purpose.to_owned(),
                    what: what.to_owned(),
                    day: if old == appointment {
                        task.and_then(|t| t.fields.get(&Field::once("due"))?.as_str())
                            .map(str::to_owned)
                    } else {
                        day.map(str::to_owned)
                    },
                },
                kind: "task",
                id: task.map(|t| t.id),
                action,
            }
        };
        let open = task.filter(|t| !t.fields.contains_key(&Field::once("finished_at")));
        let visible = open.is_some_and(|t| t.trashed_at.is_none());
        if !self.applies(around, deal) {
            return visible.then(|| effect((self.leave)()));
        }
        let Some(day) = day else {
            return (visible && old.is_some()).then(|| effect(Action::Delete));
        };
        let title = (self.title)(said(&deal.fields, &NAME));
        let restore = !visible && old != appointment && previous.is_some_and(|m| m.automatic);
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
            if old != appointment && (self.move_due)(manual) {
                pass("due", day.into());
            }
            if memory.title.as_deref() == Some(said(&task.fields, &Field::once("title"))) {
                pass("title", title.into());
            }
            if memory.owner == owner(task)
                && let Some(who) = who
            {
                pass("owner", json!(who));
            }
            return if restore {
                Some(effect(Action::Restore(edits)))
            } else {
                (!edits.is_empty()).then(|| effect(Action::Edit(edits)))
            };
        }
        // A person finished or deleted it, or it was erased. Only a new
        // appointment can make a replacement, never a correction of the name.
        let appointment = appointment?;
        if old == Some(appointment)
            || previous.is_some_and(|m| !(self.replace)(m, old, appointment))
        {
            return None;
        }
        let fields =
            json!({"title":title,"due":day,"owner":who,"about":[{"kind":"deal","id":deal.id}]});
        Some(effect(Action::Add(fields.as_object()?.clone())))
    }
}

struct Memory {
    deal_id: Uuid,
    task_id: Option<Uuid>,
    made_for: String,
    due: Option<String>,
    owner: Option<Uuid>,
    title: Option<String>,
    automatic: bool,
}

async fn memory(
    db: &mut PgConnection,
    workspace: Uuid,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, Memory>, Failure> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let rows = sqlx::query_as!(
        Memory,
        r#"SELECT m.deal_id AS "deal_id!",m.task_id AS "task_id?",day(m.made_for) AS "made_for!",
            day(v.due) AS "due?",v.owner AS "owner?",v.title AS "title?",
            coalesce(last.automatic,false) AS "automatic!"
        FROM unnest($2::uuid[]) d(id)
        CROSS JOIN LATERAL (SELECT number FROM deal_stays s WHERE s.workspace_id=$1
            AND s.deal_id=d.id AND s.counts ORDER BY number DESC LIMIT 1) s
        CROSS JOIN LATERAL (SELECT * FROM made_tasks m WHERE m.workspace_id=$1
            AND m.deal_id=d.id AND m.stay=s.number AND in_force($1,m.revision)
            AND NOT EXISTS (SELECT FROM changed_records r JOIN record_changes c
                ON c.workspace_id=$1 AND c.revision=r.revision
                WHERE r.workspace_id=$1 AND r.record_id=m.task_id AND r.what='deleted'
                    AND m.revision=ANY(c.part_of) AND in_force($1,c.revision))
            ORDER BY m.revision DESC LIMIT 1) m
        LEFT JOIN LATERAL (SELECT
            (array_agg(v.owner ORDER BY v.revision DESC)
                FILTER (WHERE v.owner IS NOT NULL AND part.owner IS NOT TRUE))[1] AS owner,
            (array_agg(v.title ORDER BY v.revision DESC)
                FILTER (WHERE v.title IS NOT NULL AND part.title IS NOT TRUE))[1] AS title,
            (array_agg(v.due ORDER BY v.revision DESC)
                FILTER (WHERE v.due IS NOT NULL AND part.due IS NOT TRUE))[1] AS due
            FROM made_task_values v
            LEFT JOIN LATERAL (SELECT bool_or(r.fields @> '[{"field":"owner"}]') AS owner,
                bool_or(r.fields @> '[{"field":"title"}]') AS title,
                bool_or(r.fields @> '[{"field":"due"}]') AS due
                FROM changed_records r JOIN record_changes c
                    ON c.workspace_id=$1 AND c.revision=r.revision
                WHERE r.workspace_id=$1 AND r.record_id=v.task_id AND r.what='edited'
                    AND v.revision=ANY(c.part_of) AND in_force($1,c.revision)) part ON true
            WHERE v.workspace_id=$1 AND v.task_id=m.task_id AND in_force($1,v.revision)) v ON true
        LEFT JOIN LATERAL (SELECT r.effect IS NOT NULL AS automatic FROM changed_records r
            JOIN record_changes c ON c.workspace_id=$1 AND c.revision=r.revision
            WHERE r.workspace_id=$1 AND r.record_id=m.task_id AND r.what='deleted'
                AND c.undoes IS NULL AND in_force($1,r.revision)
            ORDER BY r.revision DESC LIMIT 1) last ON true"#,
        workspace,
        ids
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|one| (one.deal_id, one)).collect())
}

/// Stays have their final numbers now, including a loss added with the deal itself.
pub(super) async fn remember(
    db: &mut PgConnection,
    workspace: Uuid,
    change: &Change<'_>,
) -> Result<(), Failure> {
    if !change.caused {
        return Ok(());
    }
    let days: Value = RULES
        .iter()
        .flat_map(|rule| change.says(&rule.field))
        .map(|(id, day)| (id.to_string(), day.clone()))
        .collect();
    sqlx::query!(
        "WITH made AS (SELECT r.record_id AS id, (r.effect->>'source')::uuid AS deal,
            r.effect->>'purpose' AS purpose,
            r.what='added' AS added, r.fields
            FROM changed_records r WHERE r.workspace_id=$1 AND r.revision=$2 AND r.effect IS NOT NULL),
        kept AS (INSERT INTO made_tasks (workspace_id,deal_id,stay,revision,purpose,made_for,task_id)
            SELECT $1,m.deal,s.number,$2,m.purpose,($3::jsonb->>m.deal::text)::date,m.id
            FROM made m
            CROSS JOIN LATERAL (SELECT number FROM deal_stays s WHERE s.workspace_id=$1
                AND s.deal_id=m.deal AND s.counts ORDER BY number DESC LIMIT 1) s WHERE m.added)
        INSERT INTO made_task_values (workspace_id,task_id,revision,due,owner,title,deal_id)
        SELECT $1,m.id,$2,
            CASE WHEN m.added OR m.fields @> '[{\"field\":\"due\"}]' THEN t.due END,
            CASE WHEN m.added OR m.fields @> '[{\"field\":\"owner\"}]' THEN t.owner END,
            CASE WHEN m.added OR m.fields @> '[{\"field\":\"title\"}]' THEN t.title END, m.deal
        FROM made m JOIN tasks t ON t.workspace_id=$1 AND t.id=m.id
        WHERE m.added OR EXISTS (SELECT FROM jsonb_array_elements(m.fields) f
            WHERE f->>'field' IN ('due','title','owner'))",workspace, change.revision,days
    ).execute(db).await?;
    Ok(())
}
