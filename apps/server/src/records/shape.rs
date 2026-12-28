//! What the records of one workspace can say.
use std::collections::HashMap;

use sqlx::PgConnection;
use uuid::Uuid;

use super::field::{Choice, Description, Type};
use super::kind::{Kind, Kinds};
use crate::platform::Failure;

/// The fields of every kind, with the options that this workspace has for them.
pub(crate) struct Shape(HashMap<&'static str, Vec<Description>>);

impl Shape {
    pub(super) async fn read(
        db: &mut PgConnection,
        kinds: Kinds,
        workspace: Uuid,
    ) -> Result<Self, Failure> {
        let rows = sqlx::query!(
            "SELECT id, list, name, colour, means FROM record_options
            WHERE workspace_id = $1 ORDER BY list, place, id",
            workspace,
        )
        .fetch_all(db)
        .await?;
        let mut options: HashMap<String, Vec<Choice>> = HashMap::new();
        for row in rows {
            options.entry(row.list).or_default().push(Choice {
                id: row.id,
                name: row.name,
                colour: row.colour,
                means: row.means,
            });
        }
        let all = kinds.iter().map(|kind| {
            let mut fields = kind.fields().to_vec();
            for field in &mut fields {
                if let Type::Choice { list, options: all } = &mut field.is {
                    *all = options.get(&**list).cloned().unwrap_or_default();
                }
            }
            (kind.name(), fields)
        });
        Ok(Self(all.collect()))
    }

    /// The fields of this kind, in the order in which people read them.
    pub(super) fn of(&self, kind: &dyn Kind) -> &[Description] {
        self.0.get(kind.name()).map_or(&[], Vec::as_slice)
    }
}
