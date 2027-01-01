//! Records by how the words of their name begin, as somebody types a name that they know.
use super::statement::{Statement, beginning};
use crate::platform::Failure;
use crate::records::field::{Description, Type};
use crate::records::kind::Kind;

/// Whether the name itself begins with the first word, which counts before every other order.
pub(super) static BEGINS: Description = Description::new("begins", "Begins", Type::Count);

/// The beginnings of words that a name has to have, as `fold` makes them. There is at least one.
pub(super) struct Named {
    kind: &'static dyn Kind,
    words: Vec<String>,
}

impl Named {
    pub(super) fn read(kind: &'static dyn Kind, text: &str) -> Option<Self> {
        let words: Vec<_> = text.split_whitespace().map(str::to_owned).collect();
        (!words.is_empty()).then_some(Self { kind, words })
    }

    fn name(&self, all: &mut Statement) {
        all.sql("fold(").sql(self.kind.goes_by()).sql(")");
    }

    /// The condition for each word. PostgreSQL finds even one letter by the index, because each is
    /// the first of a word.
    pub(super) fn write(&self, all: &mut Statement) {
        for word in &self.words {
            all.sql(" AND (");
            self.name(all);
            all.sql(" LIKE ").bind(beginning("", word)).sql(" OR ");
            self.name(all);
            all.sql(" LIKE ").bind(beginning("% ", word)).sql(")");
        }
    }

    /// The key of `BEGINS`: 0 where the name begins with the first word, and else 1.
    pub(super) fn key(&self, all: &mut Statement) -> Result<(), Failure> {
        let first = self.words.first().ok_or(Failure::Unavailable)?;
        all.sql("CASE WHEN ");
        self.name(all);
        all.sql(" LIKE ").bind(beginning("", first));
        all.sql(" THEN 0 ELSE 1 END");
        Ok(())
    }
}
