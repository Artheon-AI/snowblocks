//! The same statements for each kind with an About field. Only the table names differ.
//! SQLx checks these against each table, just as it checks a statement written once.
macro_rules! table {
    ($table:literal $(, $before:path)?) => {
        fn lock<'a>(
            &'a self,
            db: &'a mut PgConnection,
            workspace: Uuid,
            ids: &'a [Uuid],
        ) -> Pending<'a, ()> {
            Box::pin(async move {
                sqlx::query!(
                    "SELECT id FROM " + $table + " WHERE workspace_id = $1 AND id = ANY($2)
                    ORDER BY id FOR NO KEY UPDATE",
                    workspace, ids,
                ).fetch_all(db).await?;
                Ok(())
            })
        }

        fn erase<'a>(
            &'a self,
            db: &'a mut PgConnection,
            workspace: Uuid,
            ids: &'a [Uuid],
        ) -> Pending<'a, ()> {
            Box::pin(async move {
                $($before(db, workspace, ids).await?;)?
                sqlx::query!(
                    "DELETE FROM " + $table + " WHERE workspace_id = $1 AND id = ANY($2)",
                    workspace, ids,
                ).execute(db).await?;
                Ok(())
            })
        }

        fn due<'a>(
            &'a self,
            db: &'a mut PgConnection,
            except: &'a [Uuid],
            limit: i64,
        ) -> Pending<'a, Vec<(Uuid, Uuid, String)>> {
            Box::pin(async move {
                let rows = sqlx::query!(
                    r#"SELECT workspace_id, id, moment(trashed_at) AS "since!" FROM "# + $table +
                    " WHERE trashed_at < now() - interval '30 days' AND workspace_id <> ALL($1)
                    ORDER BY workspace_id, trashed_at LIMIT $2",
                    except, limit,
                ).fetch_all(db).await?;
                Ok(rows.into_iter().map(|one| (one.workspace_id, one.id, one.since)).collect())
            })
        }

        fn titled<'a>(
            &'a self,
            db: &'a mut PgConnection,
            workspace: Uuid,
            name: &'a str,
            limit: i64,
        ) -> Pending<'a, Vec<Uuid>> {
            Box::pin(async move {
                Ok(sqlx::query_scalar!(
                    "SELECT id FROM " + $table +
                    " WHERE workspace_id = $1 AND alike = plain($2) AND (alike <> '' OR name = $2)
                    ORDER BY trashed_at IS NOT NULL, lower(name) <> lower($2), id LIMIT $3",
                    workspace, name, limit,
                ).fetch_all(db).await?)
            })
        }

        fn close<'a>(
            &'a self,
            db: &'a mut PgConnection,
            workspace: Uuid,
            name: &'a str,
            limit: i64,
        ) -> Pending<'a, Vec<Uuid>> {
            Box::pin(async move {
                Ok(sqlx::query_scalar!(
                    "SELECT id FROM " + $table +
                    " WHERE workspace_id = $1 AND trashed_at IS NULL
                        AND similarity(fold(name), fold($2)) > 0.25
                    ORDER BY similarity(fold(name), fold($2)) DESC, name, id LIMIT $3",
                    workspace, name, limit,
                ).fetch_all(db).await?)
            })
        }

        // Two entries with one title are never evidence of a duplicate.
        fn alike<'a>(
            &'a self,
            _db: &'a mut PgConnection,
            _workspace: Uuid,
            _these: &'a [Loaded],
            _limit: i64,
        ) -> Pending<'a, Vec<(usize, Uuid)>> {
            Box::pin(async { Ok(Vec::new()) })
        }
    };
}

pub(super) use table;
