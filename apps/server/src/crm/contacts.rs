//! Contacts: the people that a company knows. `docs/adr/0021-fields-and-values.md` says what a
//! contact has.
use serde::Deserialize;
use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use url::Host;
use uuid::Uuid;

use crate::accounts::valid_email;
use crate::platform::{Database, Failure};
use crate::records::{Cursor, Field, Fields, Invalid, Kind, Listed, Loaded, Pending, Reader};

const FIRST_NAME: Field = Field::once("first_name");
const LAST_NAME: Field = Field::once("last_name");
/// The address to write to. It is always one of `EMAILS`.
const MAIN_EMAIL: Field = Field::once("main_email");
const EMAILS: &str = "emails";

const LONGEST_NAME: usize = 200;
const MOST_EMAILS: usize = 20;

pub(super) struct Contacts;

/// What `contact_row` in the migration says of a contact.
#[derive(Debug, Deserialize)]
struct Row {
    id: Uuid,
    version: i64,
    first_name: String,
    last_name: String,
    main_email: Option<String>,
    /// Each with the key that it is found by, and as somebody typed it.
    emails: Vec<(String, String)>,
}

impl From<Row> for Loaded {
    fn from(row: Row) -> Self {
        let mut fields = Fields::new();
        for (field, name) in [(FIRST_NAME, row.first_name), (LAST_NAME, row.last_name)] {
            if !name.is_empty() {
                fields.insert(field, name.into());
            }
        }
        for (key, written) in row.emails {
            if row.main_email.as_ref() == Some(&key) {
                fields.insert(MAIN_EMAIL, written.clone().into());
            }
            fields.insert(Field::one_of(EMAILS, key), written.into());
        }
        Self {
            id: row.id,
            version: row.version,
            fields,
        }
    }
}

/// How an email address is compared: without capital letters, and with its domain in the one
/// spelling that the network uses. Dots and what follows a `+` do count. None if it is no address.
fn email_key(written: &str) -> Option<String> {
    let (person, domain) = written.rsplit_once('@')?;
    let Host::Domain(domain) = Host::parse(domain).ok()? else {
        return None;
    };
    let key = format!("{person}@{domain}").to_ascii_lowercase();
    valid_email(&key).then_some(key)
}

/// A text as it is stored. None if it is empty.
fn text(value: &Value) -> Result<Option<&str>, Invalid> {
    let text = match value {
        Value::Null => return Ok(None),
        value => value.as_str().ok_or(Invalid)?.trim(),
    };
    if text.chars().any(char::is_control) {
        return Err(Invalid);
    }
    Ok(Some(text).filter(|text| !text.is_empty()))
}

fn said<'a>(fields: &'a Fields, field: &Field) -> &'a str {
    fields
        .get(field)
        .and_then(Value::as_str)
        .unwrap_or_default()
}

impl Kind for Contacts {
    fn name(&self) -> &'static str {
        "contact"
    }

    fn identities(&self) -> &'static [(&'static str, &'static str)] {
        &[(EMAILS, "email")]
    }

    fn read(&self, field: &str, value: &Value) -> Result<(Field, Option<Value>), Invalid> {
        let text = text(value)?;
        let key = |text: Option<&str>| text.map(|text| email_key(text).ok_or(Invalid)).transpose();
        let field = match field {
            "first_name" => FIRST_NAME,
            "last_name" => LAST_NAME,
            "main_email" => {
                key(text)?;
                MAIN_EMAIL
            }
            // Without an address nobody can tell which one it is.
            EMAILS => Field::one_of(EMAILS, key(text)?.ok_or(Invalid)?),
            _ => return Err(Invalid),
        };
        Ok((field, text.map(Into::into)))
    }

    fn settle(&self, before: &Fields, after: &mut Fields) -> Vec<&'static str> {
        let mut wrong = Vec::new();
        if self.title(after).chars().count() > LONGEST_NAME {
            wrong.push("name");
        }
        let emails = || after.iter().filter(|(field, _)| field.name == EMAILS);
        if emails().count() > MOST_EMAILS {
            wrong.push(EMAILS);
        }
        // Another spelling of an address that it has means that one.
        let main = email_key(said(after, &MAIN_EMAIL));
        let main = main.and_then(|key| after.get(&Field::one_of(EMAILS, key)));
        let chosen = after.get(&MAIN_EMAIL);
        if main.is_none() && chosen.is_some() && chosen != before.get(&MAIN_EMAIL) {
            wrong.push(MAIN_EMAIL.name);
        }
        // Whoever removes the main one leaves it to us which is next.
        let main = main.or_else(|| emails().next().map(|(_, written)| written));
        match main.cloned() {
            Some(main) => after.insert(MAIN_EMAIL, main),
            None => after.remove(&MAIN_EMAIL),
        };
        wrong
    }

    fn title(&self, fields: &Fields) -> String {
        let names = [said(fields, &FIRST_NAME), said(fields, &LAST_NAME)];
        names.join(" ").trim().to_owned()
    }

    fn lock<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            sqlx::query!(
                "SELECT id FROM contacts WHERE workspace_id = $1 AND id = ANY($2)
                ORDER BY id FOR NO KEY UPDATE",
                workspace,
                ids,
            )
            .fetch_all(db)
            .await?;
            Ok(())
        })
    }

    fn load<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>> {
        Box::pin(async move {
            let rows = sqlx::query_scalar!(
                r#"SELECT contact_row(c) AS "row!: Json<Row>" FROM contacts c
                WHERE c.workspace_id = $1 AND c.id = ANY($2)"#,
                workspace,
                ids,
            )
            .fetch_all(db)
            .await?;
            Ok(rows.into_iter().map(|Json(row)| row.into()).collect())
        })
    }

    fn write<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        records: &'a [&'a Loaded],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            let (mut ids, mut versions) = (Vec::new(), Vec::new());
            let (mut first, mut last, mut main) = (Vec::new(), Vec::new(), Vec::new());
            for record in records {
                ids.push(record.id);
                versions.push(record.version);
                first.push(said(&record.fields, &FIRST_NAME).to_owned());
                last.push(said(&record.fields, &LAST_NAME).to_owned());
                main.push(email_key(said(&record.fields, &MAIN_EMAIL)));
            }
            // An ID that somebody took in the same moment fails here. The operation is repeated
            // then, and hears that it is taken.
            sqlx::query!(
                "WITH given AS (SELECT * FROM unnest($2::uuid[], $3::bigint[], $4::text[],
                        $5::text[], $6::text[]) AS g (id, version, first_name, last_name, main_email)),
                    changed AS (UPDATE contacts c SET version = g.version,
                        first_name = g.first_name, last_name = g.last_name,
                        main_email = g.main_email
                    FROM given g WHERE c.workspace_id = $1 AND c.id = g.id AND g.version > 1)
                INSERT INTO contacts (workspace_id, id, version, first_name, last_name, main_email)
                SELECT $1, g.* FROM given g WHERE g.version = 1 ORDER BY g.id",
                workspace,
                &ids,
                &versions,
                &first,
                &last,
                &main as &[Option<String>],
            )
            .execute(db)
            .await?;
            Ok(())
        })
    }

    fn list<'a>(
        &'a self,
        db: &'a Database,
        reader: &'a Reader<'a>,
        from: Option<&'a Cursor>,
        limit: i64,
    ) -> Pending<'a, (Listed<Loaded>, i64)> {
        Box::pin(async move {
            let (name, id) = start(from)?;
            let place = reader.workspace;
            let found = sqlx::query!(
                r#"SELECT r.workspace_id AS "workspace?", r.revision AS "revision!",
                    r.mark AS "mark?",
                    (SELECT count(*) FROM contacts c
                        WHERE c.workspace_id = r.workspace_id) AS "count!",
                    ARRAY(SELECT contact_row(c) FROM contacts c
                        WHERE c.workspace_id = r.workspace_id
                            AND (c.name = '', c.name, c.id) > ($8, $6, $7)
                        ORDER BY c.name = '', c.name, c.id LIMIT $9) AS "rows!: Vec<Json<Row>>"
                FROM record_reader($1,$2,$3,$4,$5) r"#,
                reader.token,
                place.actor.instance_id,
                place.actor.account_id,
                place.workspace_id,
                place.membership_id,
                name,
                id,
                from.is_some() && name.is_empty(),
                limit + 1,
            )
            .fetch_optional(db.pool()?)
            .await?
            .ok_or(Failure::Unauthorized)?;
            found.workspace.ok_or(Failure::Forbidden)?;
            let mut rows: Vec<Loaded> = found.rows.into_iter().map(|row| row.0.into()).collect();
            let more = fits(&mut rows, limit);
            let next = rows.last().filter(|_| more).map(|last| Cursor {
                values: vec![self.title(&last.fields).into()],
                id: last.id,
            });
            let listed = Listed {
                revision: found.revision,
                mark: found.mark.ok_or(Failure::Unavailable)?,
                rows,
                next,
            };
            Ok((listed, found.count))
        })
    }

    fn ids<'a>(
        &'a self,
        db: &'a Database,
        reader: &'a Reader<'a>,
        from: Option<&'a Cursor>,
        limit: i64,
    ) -> Pending<'a, Listed<Uuid>> {
        Box::pin(async move {
            let (name, id) = start(from)?;
            let place = reader.workspace;
            // Only the last name goes into the cursor, so the others stay in PostgreSQL.
            let found = sqlx::query!(
                r#"SELECT r.workspace_id AS "workspace?", r.revision AS "revision!",
                    r.mark AS "mark?", page.ids AS "ids!", page.last AS "last?"
                FROM record_reader($1,$2,$3,$4,$5) r
                CROSS JOIN LATERAL (SELECT coalesce(array_agg(one.id), '{}') AS ids,
                    (array_agg(one.name))[$9] AS last
                    FROM (SELECT c.id, c.name FROM contacts c
                        WHERE c.workspace_id = r.workspace_id
                            AND (c.name = '', c.name, c.id) > ($8, $6, $7)
                        ORDER BY c.name = '', c.name, c.id LIMIT $9 + 1) one) page"#,
                reader.token,
                place.actor.instance_id,
                place.actor.account_id,
                place.workspace_id,
                place.membership_id,
                name,
                id,
                from.is_some() && name.is_empty(),
                i32::try_from(limit).map_err(|_| Failure::InvalidRequest)?,
            )
            .fetch_optional(db.pool()?)
            .await?
            .ok_or(Failure::Unauthorized)?;
            found.workspace.ok_or(Failure::Forbidden)?;
            let mut rows = found.ids;
            let more = fits(&mut rows, limit);
            let next = rows.last().zip(found.last).filter(|_| more);
            Ok(Listed {
                revision: found.revision,
                mark: found.mark.ok_or(Failure::Unavailable)?,
                next: next.map(|(id, name)| Cursor {
                    values: vec![name.into()],
                    id: *id,
                }),
                rows,
            })
        })
    }
}

/// The name and the ID that the rows come after. Before the first one there is no name that is
/// smaller than any other, except the empty one.
fn start(from: Option<&Cursor>) -> Result<(&str, Uuid), Failure> {
    match from {
        None => Ok(("", Uuid::nil())),
        Some(Cursor { values, id }) => match &values[..] {
            [Value::String(name)] => Ok((name, *id)),
            _ => Err(Failure::InvalidRequest),
        },
    }
}

/// Drop the row that was only asked for to see whether there are more.
fn fits<T>(rows: &mut Vec<T>, limit: i64) -> bool {
    let limit = usize::try_from(limit).unwrap_or_default();
    let more = rows.len() > limit;
    rows.truncate(limit);
    more
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn read(field: &str, value: &str) -> Option<(String, Option<Value>)> {
        let read = Contacts.read(field, &value.into()).ok()?;
        Some((read.0.key, read.1))
    }

    /// A contact with these addresses.
    fn has(emails: &[&str], main: Option<&str>) -> Fields {
        let mut fields = Fields::new();
        for email in emails {
            let (field, value) = Contacts.read(EMAILS, &(*email).into()).unwrap();
            fields.insert(field, value.unwrap());
        }
        fields.extend(main.map(|main| (MAIN_EMAIL, main.into())));
        fields
    }

    #[test]
    fn an_address_is_the_same_however_it_is_written() {
        for (written, key) in [
            ("Nora@Lind.Example", "nora@lind.example"),
            (" nora@lind.example ", "nora@lind.example"),
            ("info@PŘÍKLAD.example", "info@xn--pklad-zsa96e.example"),
            (
                "info@xn--pklad-zsa96e.example",
                "info@xn--pklad-zsa96e.example",
            ),
            // These can be two people.
            ("no.ra+crm@lind.example", "no.ra+crm@lind.example"),
        ] {
            let read = read(EMAILS, written).unwrap();
            assert_eq!(read, (key.to_owned(), Some(written.trim().into())));
        }
        for wrong in [
            "",
            "nora",
            "nora@",
            "@lind.example",
            "a b@lind.example",
            "nora@127.0.0.1",
        ] {
            assert_eq!(read(EMAILS, wrong), None, "{wrong}");
        }
    }

    #[test]
    fn a_text_is_kept_without_the_space_around_it() {
        assert_eq!(
            read("first_name", " Nora "),
            Some((String::new(), Some("Nora".into())))
        );
        assert_eq!(read("last_name", "  "), Some((String::new(), None)));
        assert_eq!(read("last_name", "Li\nnd"), None);
        assert_eq!(read("shoe_size", "38"), None);
        assert_eq!(Contacts.read("first_name", &json!(38)), Err(Invalid));
    }

    #[test]
    fn a_contact_with_addresses_always_has_a_main_one() {
        for (before, after, expected) in [
            // The first one becomes it.
            (
                has(&[], None),
                has(&["a@x.example"], None),
                Some("a@x.example"),
            ),
            // It stays while others come and go.
            (
                has(&["b@x.example"], Some("b@x.example")),
                has(&["a@x.example", "b@x.example"], Some("b@x.example")),
                Some("b@x.example"),
            ),
            // It was removed, and the next one takes its place.
            (
                has(&["b@x.example", "c@x.example"], Some("b@x.example")),
                has(&["c@x.example"], Some("b@x.example")),
                Some("c@x.example"),
            ),
            (
                has(&["b@x.example"], Some("b@x.example")),
                has(&[], Some("b@x.example")),
                None,
            ),
            // It is shown as somebody typed it.
            (
                has(&[], None),
                has(&["B@x.example"], Some("b@X.example")),
                Some("B@x.example"),
            ),
        ] {
            let mut settled = after.clone();
            assert!(
                Contacts.settle(&before, &mut settled).is_empty(),
                "{after:?}"
            );
            let main = settled.get(&MAIN_EMAIL).and_then(Value::as_str);
            assert_eq!(main, expected, "{after:?}");
        }
        let mut stranger = has(&["a@x.example"], Some("z@x.example"));
        assert_eq!(
            Contacts.settle(&has(&[], None), &mut stranger),
            ["main_email"]
        );
    }

    #[test]
    fn a_name_and_the_addresses_have_a_limit() {
        let many: Vec<_> = (0..21).map(|at| format!("{at}@x.example")).collect();
        let many: Vec<_> = many.iter().map(String::as_str).collect();
        let mut fields = has(&many, None);
        fields.insert(FIRST_NAME, "n".repeat(100).into());
        fields.insert(LAST_NAME, "l".repeat(100).into());
        assert_eq!(
            Contacts.settle(&Fields::new(), &mut fields),
            ["name", EMAILS]
        );
        let mut fields = has(&many[..20], None);
        fields.insert(FIRST_NAME, "n".repeat(200).into());
        assert_eq!(Contacts.settle(&Fields::new(), &mut fields), [""; 0]);
    }
}
