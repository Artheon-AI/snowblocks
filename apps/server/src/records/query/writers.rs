//! Who added the records of a kind, and how many there are, whatever a list leaves out.
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::condition::{Fits, Test};
use super::statement::Statement;
use super::{kept, listed};
use crate::platform::Failure;
use crate::records::field::Description;
use crate::records::kind::Kind;

/// Somebody who adds records: a person by themselves, or an agent for them.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
#[schema(as = RecordWriter)]
pub(crate) struct Writer {
    /// The ID of their account.
    #[schema(value_type = String)]
    pub(crate) person: Uuid,
    /// The name of the agent. None if they did it themselves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    agent: Option<String>,
}

/// The whole kind outside of the trash, from the same moment as the list beside it.
#[derive(Debug, Serialize, ToSchema)]
#[schema(as = AllRecords)]
pub(crate) struct Overall {
    count: i64,
    /// Everybody who added one of them.
    pub(crate) writers: Vec<Writer>,
}

impl Writer {
    /// What a record says that is from them. Only a kind that says who added it can be asked.
    pub(super) fn fits<'a>(
        &self,
        kind: &dyn Kind,
        all: &'a [Description],
    ) -> Result<[Fits<'a>; 2], Failure> {
        let says = kind.on_timeline().ok_or(Failure::InvalidRequest)?;
        let agent = says.agent.ok_or(Failure::InvalidRequest)?;
        let fits = |key, test| {
            let field = listed(all, key).ok_or(Failure::InvalidRequest)?;
            Ok::<_, Failure>(Fits {
                path: None,
                field,
                is: kept(all, field),
                test,
                or_empty: false,
            })
        };
        let with = self.agent.clone().map_or(Test::Empty, Test::Says);
        Ok([
            fits(says.by, Test::Is(vec![self.person]))?,
            fits(agent, with)?,
        ])
    }
}

pub(in crate::records) async fn overall(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn Kind,
) -> Result<Overall, Failure> {
    let says = kind.on_timeline().ok_or(Failure::InvalidRequest)?;
    let agent = says.agent.ok_or(Failure::InvalidRequest)?;
    let mut all = Statement::new(workspace);
    all.sql("SELECT coalesce(sum(n), 0)::bigint, coalesce(json_agg(json_build_object('person', person, 'agent', agent)), '[]') FROM (SELECT ");
    all.sql(says.by).sql(" AS person, ").sql(agent);
    all.sql(" AS agent, count(*) AS n FROM ")
        .sql(kind.table().name);
    all.sql(" WHERE workspace_id = $1 AND trashed_at IS NULL GROUP BY 1, 2) w");
    let (count, Json(writers)) = all.build_query_as().persistent(false).fetch_one(db).await?;
    Ok(Overall { count, writers })
}
