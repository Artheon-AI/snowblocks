//! A team changes its fields under the same lock as its options. Saves
//! naming an own value hold that lock shared until the record is written.
use serde_json::{Value, json};
use sqlx::types::Json;
use uuid::Uuid;

use super::enter::By;
use super::erase::earlier;
use super::read::new_id;
use super::{Actor, Beside, Replaced, options, record};
use crate::platform::{Database, Failure, Role, Write, digest, id, stored_name, valid_operation};
use crate::records::kind::{Kind, Kinds, find};
use crate::records::options::{ChangedOption, named};
use crate::records::own::{
    ChangeField, ChangedField, FieldChanged, FieldDid, FieldSays, MOST_OPTIONS, NewField,
    OwnFields, OwnType, ShapeChange,
};

const MOST: usize = 100;

struct Fields {
    kind: &'static dyn Kind,
    own: OwnFields,
    all: Vec<Definition>,
}

#[derive(Clone)]
struct Definition {
    id: Uuid,
    key: String,
    name: String,
    of: OwnType,
    ask: bool,
    removed: bool,
}

impl Fields {
    async fn read(
        write: &mut Write,
        kinds: Kinds,
        workspace: Uuid,
        name: &str,
    ) -> Result<Self, Failure> {
        let kind = find(kinds, name).ok_or(Failure::InvalidRequest)?;
        let own = kind.own_fields().ok_or(Failure::InvalidRequest)?;
        let rows = sqlx::query!(
            r#"SELECT id,key,name,type AS "of!: OwnType",ask,removed_at IS NOT NULL AS "removed!"
               FROM record_fields WHERE workspace_id=$1 AND kind=$2 AND NOT erasing
               AND (removed_at IS NULL OR removed_at > now() - interval '30 days')"#,
            workspace,
            name
        )
        .fetch_all(write.db())
        .await?;
        let all = rows
            .into_iter()
            .map(|r| Definition {
                id: r.id,
                key: r.key,
                name: r.name,
                of: r.of,
                ask: r.ask,
                removed: r.removed,
            })
            .collect();
        Ok(Self { kind, own, all })
    }

    fn check(&self, field: &Definition, adding: bool) -> Result<(), Failure> {
        let same = |name: &str| name.to_lowercase() == field.name.to_lowercase();
        let mut active = self
            .all
            .iter()
            .filter(|one| !one.removed && one.id != field.id);
        if adding && active.clone().count() >= MOST {
            return Err(Failure::FieldLimit);
        }
        if active.any(|one| same(&one.name))
            || self.kind.fields().iter().any(|one| same(&one.name))
            || self.own.labels.iter().any(|label| same(label))
        {
            return Err(Failure::FieldNameTaken);
        }
        Ok(())
    }

    async fn filled(
        &self,
        write: &mut Write,
        workspace: Uuid,
        field: &Definition,
    ) -> Result<i64, Failure> {
        let key = field.key.strip_prefix("own.").ok_or(Failure::Unavailable)?;
        (self.own.filled)(write.db(), workspace, key).await
    }

    async fn add(
        &self,
        write: &mut Write,
        workspace: Uuid,
        add: &NewField,
    ) -> Result<ChangedField, Failure> {
        let name = stored_name(&add.name)?;
        let id = new_id().ok_or(Failure::Unavailable)?;
        let key = key(&name, id);
        let field = Definition {
            id,
            key,
            name,
            of: add.r#type,
            ask: add.ask,
            removed: false,
        };
        self.check(&field, true)?;
        let kind = self.kind.name();
        let reserved = sqlx::query!(
            "INSERT INTO record_field_keys (workspace_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING",
            workspace, field.key
        ).execute(write.db()).await?;
        if reserved.rows_affected() == 0 {
            return Err(Failure::Unavailable);
        }
        sqlx::query!(
            "INSERT INTO record_fields (workspace_id,kind,id,key,name,type,ask,place)
             SELECT $1,$2,$3,$4,$5,$6,$7,coalesce(max(place),0)+1 FROM record_fields
             WHERE workspace_id=$1 AND kind=$2",
            workspace,
            kind,
            id,
            field.key,
            field.name,
            field.of as _,
            field.ask
        )
        .execute(write.db())
        .await?;
        first_options(write, workspace, kind, &field, add).await?;
        let before = Definition {
            removed: true,
            ..field.clone()
        };
        Ok(field.changed(kind, &before, FieldDid::Added, 0))
    }
}

/// A short readable stem and random suffix. The reservation survives erasure.
fn key(name: &str, id: Uuid) -> String {
    let stem: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .skip_while(char::is_ascii_digit)
        .take(24)
        .map(|c| c.to_ascii_lowercase())
        .collect();
    let stem = if stem.is_empty() { "field" } else { &stem };
    format!("own.{stem}_{}", &id.simple().to_string()[..12])
}

async fn first_options(
    write: &mut Write,
    workspace: Uuid,
    kind: &str,
    field: &Definition,
    add: &NewField,
) -> Result<(), Failure> {
    if add.options.is_empty() {
        return Ok(());
    }
    if !matches!(field.of, OwnType::Choice | OwnType::Several) {
        return Err(Failure::InvalidRequest);
    }
    if add.options.len() > MOST_OPTIONS {
        return Err(Failure::OptionLimit { most: MOST_OPTIONS });
    }
    let mut choices = Vec::new();
    for wish in &add.options {
        if wish.place.is_some() || !wish.numbers.is_empty() {
            return Err(Failure::InvalidRequest);
        }
        let earlier: Vec<_> = choices.iter().collect();
        choices.push(named(
            &earlier,
            None,
            new_id().ok_or(Failure::Unavailable)?,
            wish,
        )?);
    }
    let list = format!("{kind}.{}", field.key);
    sqlx::query!(
        "INSERT INTO record_options (workspace_id,list,id,name,colour,place)
        SELECT $1,$2,(o->>'id')::uuid,o->>'name',o->>'colour',place
        FROM jsonb_array_elements($3) WITH ORDINALITY AS options(o,place)",
        workspace,
        list,
        json!(choices)
    )
    .execute(write.db())
    .await?;
    Ok(())
}

impl Definition {
    fn changed(&self, kind: &str, before: &Self, what: FieldDid, records: i64) -> ChangedField {
        let mut fields = Vec::new();
        for (field, was, now) in [
            ("name", json!(before.name), json!(self.name)),
            ("ask", json!(before.ask), json!(self.ask)),
            ("removed", json!(before.removed), json!(self.removed)),
        ] {
            if was != now {
                fields.push(Replaced {
                    field: field.to_owned(),
                    before: Some(was),
                    after: Some(now),
                });
            }
        }
        ChangedField {
            kind: kind.to_owned(),
            id: self.id,
            key: self.key.clone(),
            name: self.name.clone(),
            r#type: self.of,
            ask: self.ask,
            what,
            records,
            fields,
        }
    }

    fn saw(&self, saw: &FieldSays) -> bool {
        saw.name.as_ref().is_none_or(|name| name == &self.name)
            && saw.ask.is_none_or(|ask| ask == self.ask)
    }

    async fn put(&self, write: &mut Write, actor: &Actor) -> Result<(), Failure> {
        sqlx::query!(
            "UPDATE record_fields SET name=$3,ask=$4,
                removed_at=CASE WHEN $5 THEN clock_timestamp() END,
                removed_by=CASE WHEN $5 THEN $6::uuid END
             WHERE workspace_id=$1 AND id=$2",
            actor.workspace,
            self.id,
            self.name,
            self.ask,
            self.removed,
            actor.account
        )
        .execute(write.db())
        .await?;
        Ok(())
    }
}

async fn from_trash(
    write: &mut Write,
    actor: &Actor,
    fields: &Fields,
    input: &ChangeField,
) -> Result<ChangedField, Failure> {
    if input.restore == input.erase
        || input.add.is_some()
        || input.edit.is_some()
        || input.remove.is_some()
    {
        return Err(Failure::InvalidRequest);
    }
    let id = input
        .id
        .as_deref()
        .and_then(id)
        .ok_or(Failure::InvalidRequest)?;
    let before = fields
        .all
        .iter()
        .find(|f| f.id == id && f.removed)
        .ok_or(Failure::FieldUnknown)?;
    if input.saw.as_ref().is_some_and(|saw| !before.saw(saw)) {
        return Err(Failure::FieldChanged {
            now: json!({"name":before.name,"ask":before.ask}),
        });
    }
    let kind = fields.kind.name();
    if input.erase {
        sqlx::query!(
            "UPDATE record_fields SET erasing=true WHERE workspace_id=$1 AND id=$2",
            actor.workspace,
            id
        )
        .execute(write.db())
        .await?;
        return Ok(before.changed(kind, before, FieldDid::Erased, 0));
    }
    fields.check(before, true)?;
    let after = Definition {
        removed: false,
        ..before.clone()
    };
    after.put(write, actor).await?;
    Ok(after.changed(kind, before, FieldDid::Restored, 0))
}

async fn snapshot(
    write: &mut Write,
    actor: &Actor,
    fields: &Fields,
    input: &ChangeField,
) -> Result<Vec<crate::records::options::Placed>, Failure> {
    Ok(
        if input
            .edit
            .as_ref()
            .is_some_and(|edit| edit.options.is_some())
        {
            let key = input
                .id
                .as_deref()
                .and_then(id)
                .ok_or(Failure::InvalidRequest)?;
            let before = fields
                .all
                .iter()
                .find(|f| f.id == key && !f.removed)
                .ok_or(Failure::FieldUnknown)?;
            let list = format!("{}.{}", input.kind, before.key);
            let matches = input.saw.as_ref().is_some_and(|saw| before.saw(saw));
            options::form::snapshot(
                write,
                actor.workspace,
                &list,
                input,
                (&before.name, before.ask),
                matches,
            )
            .await?
        } else {
            Vec::new()
        },
    )
}

async fn apply(
    write: &mut Write,
    actor: &Actor,
    fields: &Fields,
    input: &ChangeField,
) -> Result<ChangedField, Failure> {
    let kind = fields.kind.name();
    if input.restore || input.erase {
        return from_trash(write, actor, fields, input).await;
    }
    if let (Some(add), None, None, None, None) = (
        &input.add,
        &input.id,
        &input.edit,
        &input.remove,
        &input.saw,
    ) {
        return fields.add(write, actor.workspace, add).await;
    }
    let id = input
        .id
        .as_deref()
        .and_then(id)
        .ok_or(Failure::InvalidRequest)?;
    let before = fields
        .all
        .iter()
        .find(|f| f.id == id && !f.removed)
        .ok_or(Failure::FieldUnknown)?;
    if input.saw.as_ref().is_some_and(|saw| !before.saw(saw)) {
        return Err(Failure::FieldChanged {
            now: json!({"name":before.name,"ask":before.ask}),
        });
    }
    let mut after = before.clone();
    let (what, records) = match (&input.add, &input.edit, &input.remove) {
        (None, Some(edit), None) => {
            if let Some(name) = &edit.name {
                after.name = stored_name(name)?;
                fields.check(&after, false)?;
            }
            if let Some(ask) = edit.ask {
                after.ask = ask;
            }
            (FieldDid::Edited, 0)
        }
        (None, None, Some(remove)) => {
            let count = fields.filled(write, actor.workspace, before).await?;
            if remove.count != Some(count) {
                return Err(Failure::FieldUsed { records: count });
            }
            after.removed = true;
            (FieldDid::Removed, count)
        }
        _ => return Err(Failure::InvalidRequest),
    };
    let mut changed = after.changed(kind, before, what, records);
    if changed.fields.is_empty() {
        changed.what = FieldDid::Unchanged;
    } else {
        after.put(write, actor).await?;
    }
    Ok(changed)
}

pub(crate) async fn change(
    db: &Database,
    kinds: Kinds,
    input: ChangeField,
    token: &str,
    destination: &str,
) -> Result<FieldChanged, Failure> {
    let workspace = &input.workspace;
    if workspace.workspace_id != destination {
        return Err(Failure::InvalidRequest);
    }
    if !valid_operation(&input.operation_id) {
        return Err(Failure::InvalidRequest);
    }
    let request = json!([
        "field",
        input.kind,
        input.id,
        input.add,
        input.edit,
        input.remove,
        input.saw,
        input.restore,
        input.erase
    ]);
    let operation = (&*input.operation_id, digest(&request.to_string()));
    let by = By::Person {
        workspace,
        token,
        agent: input.agent.as_deref(),
        may: if input.erase {
            Role::manages
        } else {
            Role::edits
        },
    };
    let mut write = Write::in_line(db, &format!("records/{}", workspace.workspace_id)).await?;
    let actor = by.enter(&mut write, operation.0).await?;
    if input.erase && (actor.agent.is_some() || actor.source == "agent") {
        return Err(Failure::Forbidden);
    }
    let mut job = super::jobs::removal::earlier(&mut write, &actor, workspace, &operation).await?;
    let (revision, mark, field) =
        if let Some((revision, mark)) = earlier(&mut write, &actor, &operation).await? {
            let (_, mut shape) = changed_by(&mut write, actor.workspace, revision).await?;
            (
                revision,
                mark,
                shape.fields.pop().ok_or(Failure::Unavailable)?,
            )
        } else {
            options::alone(&mut write, actor.workspace).await?;
            let fields = Fields::read(&mut write, kinds, actor.workspace, &input.kind).await?;
            let snapshot = snapshot(&mut write, &actor, &fields, &input).await?;
            let mut field = apply(&mut write, &actor, &fields, &input).await?;
            let moved = options::form::save(
                &mut write, kinds, &actor, &field, &snapshot, &input, &operation,
            )
            .await?;
            let done = moved.done;
            let options = (!moved.changes.is_empty()).then(|| json!(moved.changes));
            job = moved.job;
            if job.is_some() || options.is_some() {
                field.what = FieldDid::Edited;
            }
            if field.what == FieldDid::Unchanged {
                return Ok(FieldChanged {
                    job: None,
                    revision: None,
                    mark: None,
                    field,
                });
            }
            let mut shape = ShapeChange {
                fields: vec![field],
            };
            let beside = Beside {
                job: job.as_ref().and_then(|job| job.run),
                options,
                shape: Some(json!(shape)),
                ..Beside::default()
            };
            let (revision, mark) = record(write, &actor, &operation, &done, beside).await?;
            (
                revision,
                mark,
                shape.fields.pop().ok_or(Failure::Unavailable)?,
            )
        };
    if field.what == FieldDid::Erased {
        super::clearing::start(db.clone(), kinds, actor.workspace, field.id);
    }
    Ok(FieldChanged {
        job,
        revision: Some(revision),
        mark: Some(mark.to_string()),
        field,
    })
}

pub(super) async fn changed_by(
    write: &mut Write,
    workspace: Uuid,
    revision: i64,
) -> Result<(Vec<ChangedOption>, ShapeChange), Failure> {
    let row = sqlx::query!(
        r#"SELECT options AS "options: Json<Vec<ChangedOption>>",
            shape AS "shape: Json<ShapeChange>" FROM record_changes
            WHERE workspace_id=$1 AND revision=$2"#,
        workspace,
        revision
    )
    .fetch_one(write.db())
    .await?;
    Ok((
        row.options.map_or_default(|Json(all)| all),
        row.shape.map_or_default(|Json(shape)| shape),
    ))
}

/// Only put back what still says what this change gave it. The field, its
/// options and its values stay together, even across a second undo.
pub(super) async fn give_back(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    shape: ShapeChange,
    returned: &mut options::Returned,
) -> Result<Option<Value>, Failure> {
    let mut back = ShapeChange::default();
    for change in shape.fields {
        let fields = Fields::read(write, kinds, actor.workspace, &change.kind).await?;
        let current = fields.all.iter().find(|f| f.id == change.id);
        let mut after = current.cloned();
        let mut records = 0;
        if change.what == FieldDid::Erased {
            returned
                .field_rows
                .push(json!({"kind":"field","id":change.id,"field":"removed",
                "key":"","want":false,"because":super::Stays::Erased}));
        }
        for diff in change.fields {
            let mut because = Some(super::Stays::Changed);
            if let Some(field) = &mut after {
                let was = diff.before.as_ref().ok_or(Failure::Unavailable)?;
                let set = diff.after.as_ref().ok_or(Failure::Unavailable)?;
                match diff.field.as_str() {
                    "name" if !field.removed && *set == field.name => {
                        let name = was.as_str().ok_or(Failure::Unavailable)?.to_owned();
                        let candidate = Definition {
                            name,
                            ..field.clone()
                        };
                        if fields.check(&candidate, false).is_ok() {
                            *field = candidate;
                            because = None;
                        }
                    }
                    "ask" if !field.removed && *set == field.ask => {
                        field.ask = was.as_bool().ok_or(Failure::Unavailable)?;
                        because = None;
                    }
                    "removed" if *set == field.removed => {
                        records = fields.filled(write, actor.workspace, field).await?;
                        let adding_back = field.removed;
                        let safe = if adding_back {
                            fields.check(field, true).is_ok()
                        } else {
                            change.what != FieldDid::Added
                                || (records == 0
                                    && field.name == change.name
                                    && field.ask == change.ask)
                        };
                        if safe {
                            field.removed = !field.removed;
                            because = None;
                        }
                    }
                    _ => {}
                }
            } else {
                because = Some(super::Stays::Erased);
            }
            returned
                .field_rows
                .push(json!({"kind":"field","id":change.id,"field":diff.field,
                "key":"","want":diff.before,"because":because}));
        }
        if let (Some(before), Some(after)) = (current, after) {
            let what = if after.removed {
                FieldDid::Removed
            } else if before.removed {
                FieldDid::Restored
            } else {
                FieldDid::Edited
            };
            let changed = after.changed(&change.kind, before, what, records);
            if !changed.fields.is_empty() {
                after.put(write, actor).await?;
                back.fields.push(changed);
            }
        }
    }
    Ok((!back.fields.is_empty()).then(|| json!(back)))
}
