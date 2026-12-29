//! The records of a change that can have thousands, read before it locks anything. Reading them takes
//! as long as all the rest, and nobody has to wait for that. What somebody changed until the lock is
//! read again.
use std::collections::{HashMap, HashSet};

use uuid::Uuid;

use crate::platform::{Failure, Write};
use crate::records::kind::{Kind, Loaded};

pub(super) type OfKinds = [(&'static dyn Kind, Vec<Uuid>)];

#[derive(Default)]
pub(super) struct Ahead {
    /// Each change since this one can have changed some of them.
    revision: i64,
    records: HashMap<Uuid, Loaded>,
}

impl Ahead {
    pub(super) async fn read(
        write: &mut Write,
        workspace: Uuid,
        all: &OfKinds,
    ) -> Result<Self, Failure> {
        // First this and then the records, so a change in between is one that came later.
        let revision = sqlx::query_scalar!(
            "SELECT revision FROM record_revisions WHERE workspace_id = $1",
            workspace,
        )
        .fetch_optional(write.db())
        .await?;
        let mut ahead = Self {
            revision: revision.unwrap_or_default(),
            records: HashMap::new(),
        };
        for (kind, ids) in all {
            ahead.fill(write, workspace, *kind, ids).await?;
        }
        Ok(ahead)
    }

    /// These records as they are now.
    pub(super) async fn now(
        &mut self,
        write: &mut Write,
        workspace: Uuid,
        kind: &'static dyn Kind,
        ids: &[Uuid],
    ) -> Result<impl Iterator<Item = &Loaded>, Failure> {
        self.leave_out(write, workspace).await?;
        self.fill(write, workspace, kind, ids).await?;
        Ok(ids.iter().filter_map(|id| self.records.get(id)))
    }

    /// Lock these records, each kind before the next one, and give them as they are from now on.
    pub(super) async fn hold(
        mut self,
        write: &mut Write,
        workspace: Uuid,
        all: &OfKinds,
    ) -> Result<HashMap<Uuid, Loaded>, Failure> {
        for (kind, ids) in all {
            kind.lock(write.db(), workspace, ids).await?;
        }
        self.leave_out(write, workspace).await?;
        for (kind, ids) in all {
            self.fill(write, workspace, *kind, ids).await?;
        }
        let these: HashSet<_> = all.iter().flat_map(|(_, ids)| ids).collect();
        self.records.retain(|id, _| these.contains(id));
        Ok(self.records)
    }

    /// Forget those that somebody changed since.
    async fn leave_out(&mut self, write: &mut Write, workspace: Uuid) -> Result<(), Failure> {
        let since = sqlx::query!(
            r#"SELECT revision, record_id, what = 'erased' AS "erased!" FROM changed_records
            WHERE workspace_id = $1 AND revision > $2"#,
            workspace,
            self.revision,
        )
        .fetch_all(write.db())
        .await?;
        for one in since {
            self.revision = self.revision.max(one.revision);
            self.records.remove(&one.record_id);
            // Whoever is erased goes out of others too, and their history does not say it of each.
            if one.erased {
                self.records.clear();
            }
        }
        Ok(())
    }

    async fn fill(
        &mut self,
        write: &mut Write,
        workspace: Uuid,
        kind: &'static dyn Kind,
        ids: &[Uuid],
    ) -> Result<(), Failure> {
        let missing = ids.iter().filter(|id| !self.records.contains_key(id));
        let missing: Vec<_> = missing.copied().collect();
        if !missing.is_empty() {
            let all = kind.load(write.db(), workspace, &missing).await?;
            self.records
                .extend(all.into_iter().map(|one| (one.id, one)));
        }
        Ok(())
    }
}
