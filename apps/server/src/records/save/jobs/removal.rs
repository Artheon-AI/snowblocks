//! A removal holds the options while it fixes the set. From then on the
//! active job keeps them out of new saves. Re-read each record under its
//! lock and move only the choices that are still there.
use std::collections::{BTreeMap, BTreeSet};

use super::super::{Beside, Done, MOST, write_change};
use super::{
    Actor, Failure, Job, Kinds, Part, ResultOfPart, Uuid, Work, WorkspaceContext, Write, id, json,
    options, privacy, status,
};
use crate::platform::secret;
use crate::records::{
    kind::find,
    options::{ChangedOption, List, OptionDid, Plain},
    query::settle_options,
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub(in crate::records::save) struct Removal {
    list: String,
    transfers: BTreeMap<Uuid, Option<Uuid>>,
    // Emptying records needs explicit consent. An unused option can
    // also go without a replacement, but redo must not clear new uses.
    clear: BTreeSet<Uuid>,
}

#[derive(Default)]
pub(in crate::records::save) struct Moved {
    pub(in crate::records::save) job: Option<Job>,
    pub(in crate::records::save) done: Vec<Done>,
    pub(in crate::records::save) changes: Vec<ChangedOption>,
}

pub(in crate::records::save) async fn earlier(
    write: &mut Write,
    actor: &Actor,
    context: &WorkspaceContext,
    (operation, request): &(&str, Vec<u8>),
) -> Result<Option<Job>, Failure> {
    let Some(row) = sqlx::query!(
        "SELECT id,request,membership_id FROM jobs WHERE workspace_id=$1 AND operation_id=$2",
        actor.workspace,
        operation
    )
    .fetch_optional(write.db())
    .await?
    else {
        return Ok(None);
    };
    if row.request.as_ref() != Some(request)
        || Some(row.membership_id) != id(&context.membership_id)
    {
        return Err(Failure::OperationReused);
    }
    status(write, actor.workspace, Some(row.id), actor.account)
        .await
        .map(Some)
}

impl Removal {
    pub(in crate::records::save) fn new(
        list: &str,
        transfers: BTreeMap<Uuid, Option<Uuid>>,
        clear: BTreeSet<Uuid>,
    ) -> Self {
        Self {
            list: list.to_owned(),
            transfers,
            clear,
        }
    }

    pub(in crate::records::save) async fn execute(
        self,
        write: &mut Write,
        kinds: Kinds,
        actor: &Actor,
        context: &WorkspaceContext,
        operation: &(&str, Vec<u8>),
    ) -> Result<Moved, Failure> {
        let workspace = actor.workspace;
        privacy::hold(write, workspace).await?;
        let those =
            options::moving::affected(write, kinds, workspace, &self.list, &self.transfers).await?;
        if those.iter().map(|(_, ids)| ids.len()).sum::<usize>() <= MOST {
            let changes = self.finish(write, kinds, workspace).await?;
            let done = options::moving::move_part(
                write,
                kinds,
                actor,
                &self.list,
                &self.transfers,
                &those,
            )
            .await?;
            return Ok(Moved {
                job: None,
                done,
                changes,
            });
        }
        let member = id(&context.membership_id).ok_or(Failure::Forbidden)?;
        let names = those
            .iter()
            .map(|(kind, _)| kind.name().to_owned())
            .collect::<Vec<_>>();
        let mut needs = self
            .transfers
            .values()
            .flatten()
            .copied()
            .collect::<Vec<_>>();
        let admin = options::list_of(kinds, &self.list).is_some();
        let field = if admin {
            self.list.clone()
        } else {
            let field=sqlx::query!("SELECT key,id FROM record_fields WHERE workspace_id=$1 AND kind||'.'||key=$2 AND removed_at IS NULL",workspace,self.list).fetch_one(write.db()).await?;
            needs.push(field.id);
            field.key
        };
        let ids = self.transfers.keys().copied().collect::<Vec<_>>();
        stop_writers(write, workspace, &ids).await?;
        let job=sqlx::query_scalar!("INSERT INTO jobs(workspace_id,operation_id,request,account_id,membership_id,source,agent,work,kind,needs,run,needs_admin,changes_options,fields,kinds,option_ids,removing)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,gen_random_uuid(),$11,true,ARRAY[$12]::text[],$13,$14,true) RETURNING id",
            workspace,operation.0,operation.1,actor.account,member,actor.source,actor.agent,json!(Work::Remove(self)),names.first(),&needs,admin,field,&names,&ids
        ).fetch_one(write.db()).await?;
        let mut total = 0;
        for (kind, records) in those {
            let size = kind.removal_size(&field);
            total += settle_options(write.db(), workspace, job, kind, records, total, size).await?;
        }
        sqlx::query!(
            "UPDATE jobs SET total=$3 WHERE workspace_id=$1 AND id=$2",
            workspace,
            job,
            total
        )
        .execute(write.db())
        .await?;
        Ok(Moved {
            job: Some(status(write, workspace, Some(job), actor.account).await?),
            ..Default::default()
        })
    }

    /// Recheck while holding the same locks as the original selection.
    /// If another save got in, extend the queue instead of doing an
    /// unbounded last save, or retiring a choice that is still in use.
    pub(super) async fn last(
        &self,
        write: &mut Write,
        part: &Part<'_>,
        job: Uuid,
        number: i64,
    ) -> Result<bool, Failure> {
        let workspace = part.actor.workspace;
        options::go(write, workspace, self.transfers.keys().copied().collect()).await?;
        let mut more = 0;
        let mut names = Vec::new();
        for (kind, mut ids) in
            options::moving::affected(write, part.kinds, workspace, &self.list, &self.transfers)
                .await?
        {
            if kind.name() == part.name {
                ids.retain(|id| !part.ids.contains(id));
            }
            if ids.is_empty() {
                continue;
            }
            names.push(kind.name().to_owned());
            more += settle_options(
                write.db(),
                workspace,
                job,
                kind,
                ids,
                number + 1 + more,
                kind.removal_size(&self.list),
            )
            .await?;
        }
        if more > 0 {
            sqlx::query!("UPDATE jobs SET total=total+$3,kinds=ARRAY(SELECT unnest(kinds) UNION SELECT unnest($4::text[]))
                WHERE workspace_id=$1 AND id=$2",workspace,job,more,&names).execute(write.db()).await?;
        }
        Ok(more == 0)
    }

    pub(super) async fn save(
        &self,
        write: &mut Write,
        part: &Part<'_>,
        last: bool,
    ) -> Result<ResultOfPart, Failure> {
        let actor = part.actor;
        let workspace = actor.workspace;
        let kind = find(part.kinds, part.name).ok_or(Failure::Unavailable)?;
        let those = [(kind, part.ids.to_vec())];
        let options = if last {
            let changes = self.finish(write, part.kinds, workspace).await?;
            Some(json!(changes))
        } else {
            None
        };
        let done = options::moving::move_part(
            write,
            part.kinds,
            actor,
            &self.list,
            &self.transfers,
            &those,
        )
        .await?;
        let changed = done
            .iter()
            .filter(|one| one.changes())
            .map(|one| one.record.id)
            .collect::<Vec<_>>();
        if last || !changed.is_empty() {
            let op = secret().map_err(|_| Failure::Unavailable)?;
            write_change(
                write,
                actor,
                &(&op, Vec::new()),
                &done,
                Beside {
                    job: part.run,
                    options,
                    ..Default::default()
                },
            )
            .await?;
        }
        Ok(ResultOfPart {
            changed,
            ..Default::default()
        })
    }

    async fn finish(
        &self,
        write: &mut Write,
        kinds: Kinds,
        workspace: Uuid,
    ) -> Result<Vec<ChangedOption>, Failure> {
        let plain = Plain::own(&self.list);
        let list: &dyn List = match options::list_of(kinds, &self.list) {
            Some(list) => list,
            None => &plain,
        };
        let all = options::options(write, workspace, &self.list).await?;
        let mut changes = Vec::new();
        for (&id, &to) in &self.transfers {
            let before = all
                .iter()
                .find(|row| row.option.id == id && !row.option.removed)
                .ok_or(Failure::OptionUnknown)?;
            let mut after = before.clone();
            after.option.removed = true;
            after.option.successor = to;
            let to = to
                .map(|id| {
                    all.iter()
                        .find(|row| row.option.id == id && row.option.offered())
                        .map(|row| (&row.option).into())
                        .ok_or(Failure::OptionUnknown)
                })
                .transpose()?;
            options::put(write, workspace, list, before, &after).await?;
            let mut change = options::told(list, OptionDid::Removed, before, &after, to);
            change.empty = self.clear.contains(&id);
            changes.push(change);
        }
        Ok(changes)
    }
}

async fn stop_writers(write: &mut Write, workspace: Uuid, ids: &[Uuid]) -> Result<(), Failure> {
    // A job that writes one of these cannot finish, even if this
    // removal itself later stops. Its completed parts keep their undo.
    sqlx::query!(
        "UPDATE jobs SET ended_at=clock_timestamp(),reason='option_removed',work=NULL
            WHERE workspace_id=$1 AND ended_at IS NULL AND needs && $2",
        workspace,
        ids
    )
    .execute(write.db())
    .await?;
    Ok(())
}

/// An undo of the undo removes the same choices. Reserve them just as
/// for the original request, including the records added since. Process
/// these additions after the earlier saves, before retiring the options.
pub(super) async fn undo_inputs(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    job: Uuid,
    target: Uuid,
) -> Result<i64, Failure> {
    let Some(row)=sqlx::query!(
        "SELECT option_ids,fields FROM jobs WHERE workspace_id=$1 AND id=$2 AND cardinality(option_ids)>0",
        workspace,job
    ).fetch_optional(write.db()).await? else{return Ok(0)};
    let mut needs = sqlx::query_scalar!(
        "SELECT id FROM record_fields WHERE workspace_id=$1 AND key=ANY($2)",
        workspace,
        &row.fields
    )
    .fetch_all(write.db())
    .await?;
    let restored = sqlx::query!(
        r#"SELECT c.revision, o AS "option!: sqlx::types::Json<ChangedOption>"
        FROM record_changes c CROSS JOIN LATERAL jsonb_array_elements(c.options) o
        WHERE c.workspace_id=$1 AND c.run=$2 AND o->>'what'='restored'
            AND (o->>'id')::uuid=ANY($3) AND in_force($1,c.revision)"#,
        workspace,
        target,
        &row.option_ids
    )
    .fetch_all(write.db())
    .await?;
    let Some(first) = restored.first() else {
        needs.extend(row.option_ids);
        sqlx::query!(
            "UPDATE jobs SET needs=$3 WHERE workspace_id=$1 AND id=$2",
            workspace,
            job,
            &needs
        )
        .execute(write.db())
        .await?;
        return Ok(0);
    };
    let list = &first.option.list;
    let revision = first.revision;
    let transfers = restored
        .iter()
        .map(|one| (one.option.id, one.option.to.as_ref().map(|to| to.id)))
        .collect::<BTreeMap<_, _>>();
    let clear = restored
        .iter()
        .filter(|o| o.option.empty)
        .map(|o| o.option.id)
        .collect::<BTreeSet<_>>();
    let ids = transfers.keys().copied().collect::<Vec<_>>();
    options::go(write, workspace, ids.iter().copied().collect()).await?;
    let removal = Removal::new(list, transfers, clear);
    removal.check_redo(write, kinds, workspace, target).await?;
    let transfers = &removal.transfers;
    needs.extend(transfers.values().flatten());
    stop_writers(write, workspace, &ids).await?;
    let (more, names) = additional(write, kinds, workspace, job, list, transfers).await?;
    if more > 0 {
        sqlx::query!(
            "UPDATE job_parts SET undo_revision=$3,part=$4
            WHERE workspace_id=$1 AND job_id=$2 AND part= -$3::bigint",
            workspace,
            job,
            revision,
            more
        )
        .execute(write.db())
        .await?;
    }
    let work = Work::Remove(removal);
    sqlx::query!(
        "UPDATE jobs SET work=$3,removing=true,option_ids=$4,needs=$5,
        kinds=ARRAY(SELECT unnest(kinds) UNION SELECT unnest($6::text[]))
        WHERE workspace_id=$1 AND id=$2",
        workspace,
        job,
        json!(work),
        &ids,
        &needs,
        &names
    )
    .execute(write.db())
    .await?;
    Ok(more)
}

async fn additional(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    job: Uuid,
    list: &str,
    transfers: &BTreeMap<Uuid, Option<Uuid>>,
) -> Result<(i64, Vec<String>), Failure> {
    let already = sqlx::query_scalar!(
        r#"SELECT unnest(ids) AS "id!" FROM job_parts WHERE workspace_id=$1 AND job_id=$2"#,
        workspace,
        job
    )
    .fetch_all(write.db())
    .await?
    .into_iter()
    .collect::<std::collections::HashSet<_>>();
    let mut more = 0;
    let mut names = Vec::new();
    for (kind, mut records) in
        options::moving::affected(write, kinds, workspace, list, transfers).await?
    {
        records.retain(|id| !already.contains(id));
        if records.is_empty() {
            continue;
        }
        names.push(kind.name().to_owned());
        more += settle_options(
            write.db(),
            workspace,
            job,
            kind,
            records,
            more,
            kind.removal_size(list),
        )
        .await?;
    }
    Ok((more, names))
}

impl Removal {
    // When the form added a new replacement, the first part of redo
    // restores that choice. Otherwise it must still be offered today.
    async fn check_redo(
        &self,
        write: &mut Write,
        kinds: Kinds,
        workspace: Uuid,
        target: Uuid,
    ) -> Result<(), Failure> {
        let Self {
            list,
            transfers,
            clear,
        } = self;
        let all = options::options(write, workspace, list).await?;
        for id in transfers.keys() {
            options::offered(&all, *id)?;
        }
        for (&id, &to) in transfers {
            if let Some(destination) = to {
                if options::offered(&all, destination).is_ok() {
                    continue;
                }
                let in_form = sqlx::query_scalar!(
                    r#"SELECT EXISTS(SELECT FROM record_changes c, jsonb_array_elements(c.options) o
                    WHERE c.workspace_id=$1 AND c.run=$2 AND (o->>'id')::uuid=$3
                    AND o->>'what'='removed' AND in_force($1,c.revision)) AS "inside!""#,
                    workspace,
                    target,
                    destination
                )
                .fetch_one(write.db())
                .await?;
                if !in_form {
                    return Err(Failure::OptionUnknown);
                }
            } else if !clear.contains(&id) {
                let plain = Plain::own(list);
                let of: &dyn List = match options::list_of(kinds, list) {
                    Some(of) => of,
                    None => &plain,
                };
                if let Some(used) =
                    options::moving::used(write, kinds, workspace, of, id, None).await?
                {
                    return Err(used);
                }
            }
        }
        Ok(())
    }
}
