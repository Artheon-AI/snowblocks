//! Tasks, notes and files take their place among the changes of the records they name.
use std::fmt::Write;

use serde::Deserialize;
use serde_json::{Value, json};
use snowblocks_cli::Outcome;

use super::{Book, Does, Event, Past, Writer, change, edited, id, record, said, who, wrong};
use crate::seed::agents;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Task {
    title: String,
    by: String,
    about: Vec<String>,
    /// Days from today, negative for one that is overdue.
    due: Option<i32>,
    /// Days ago.
    done: Option<i32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Note {
    title: Option<String>,
    by: String,
    days: i32,
    at: String,
    text: String,
    about: Vec<String>,
    earlier: Option<Draft>,
    deleted: Option<i32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Draft {
    by: String,
    days: i32,
    at: String,
    text: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct File {
    name: String,
    by: String,
    days: i32,
    at: String,
    about: Vec<String>,
}

impl Writer {
    fn links(&self, names: &[String]) -> Result<Vec<Value>, Outcome> {
        names
            .iter()
            .map(|name| {
                let target = self.target(name)?;
                Ok(json!({"kind":target.kind, "id":target.id}))
            })
            .collect()
    }

    pub(super) fn entries(
        &self,
        book: &Book,
        past: &Past,
        events: &mut Vec<Event>,
    ) -> Result<(), Outcome> {
        for (index, task) in book.tasks.iter().enumerate() {
            self.task(task, index, past, events)?;
        }
        for note in &book.notes {
            self.note(note, events)?;
        }
        for file in &book.files {
            events.push(Event {
                days: file.days,
                at: file.at.clone(),
                person: author(&file.by)?,
                does: Does::Upload(
                    file.name.clone(),
                    self.links(&file.about)?,
                    file.by == "agent",
                ),
            });
        }
        Ok(())
    }

    fn task(
        &self,
        task: &Task,
        index: usize,
        past: &Past,
        events: &mut Vec<Event>,
    ) -> Result<(), Outcome> {
        let person = who(&task.by)?;
        let its_id = id()?;
        // Written nine days ahead, or yesterday for something further off. Keep the order
        // of the book even for tasks written in the same minute and due on the same day.
        let days = (9 - task.due.unwrap_or_default()).max(1);
        let mut about = self.links(&task.about)?;
        let mut linked = days + 1;
        for name in &task.about {
            linked = linked.min(self.target(name)?.days);
        }
        // A few tasks were written before the company or deal was in the CRM.
        if linked <= days {
            let links = about
                .drain(..)
                .map(|link| change("about", None, Some(link)))
                .collect();
            events.push(Event {
                days: linked,
                at: "17:00".to_owned(),
                person,
                does: Does::Save(vec![edited("task", &its_id, links)]),
            });
        }
        let fields = said(json!({
            "title":task.title, "about":about, "owner":self.owners.get(person),
            "due":task.due.map(|due|past.day(-due)).transpose()?,
        }));
        events.push(Event {
            days,
            at: format!("09:00:00.{index:03}"),
            person,
            does: Does::Save(vec![record("task", Some(&its_id), &fields)]),
        });
        if let Some(done) = task.done {
            let mut finish = record("task", Some(&its_id), &Value::Null);
            finish.finish = Some(true);
            events.push(Event {
                days: done,
                at: "16:20".to_owned(),
                person,
                does: Does::Save(vec![finish]),
            });
        }
        Ok(())
    }

    // Names in the book become mentions only of records and members of this workspace.
    fn text(&self, text: &str) -> Result<String, Outcome> {
        let mut result = String::new();
        let mut rest = text;
        while let Some((before, mention)) = rest.split_once("@[") {
            let (name, after) = mention
                .split_once(']')
                .ok_or_else(|| wrong("Unclosed mention."))?;
            let (kind, id) = if let Some(id) = self.owners.get(name) {
                ("member", id)
            } else {
                let target = self.target(name)?;
                (target.kind, &target.id)
            };
            result.push_str(before);
            let _ = write!(result, "@[{kind}:{id}]");
            rest = after;
        }
        result.push_str(rest);
        Ok(result)
    }

    fn note(&self, note: &Note, events: &mut Vec<Event>) -> Result<(), Outcome> {
        let its_id = id()?;
        let person = author(&note.by)?;
        let text = self.text(&note.text)?;
        let add = |text: &str| -> Result<_, Outcome> {
            let fields =
                said(json!({"title":note.title, "text":text, "about":self.links(&note.about)?}));
            Ok(record("note", Some(&its_id), &fields))
        };
        let does = if let Some(first) = &note.earlier {
            let before = self.text(&first.text)?;
            events.push(Event {
                days: first.days,
                at: first.at.clone(),
                person: who(&first.by)?,
                does: Does::Save(vec![add(&before)?]),
            });
            let edit = change("text", Some(before.into()), Some(text.into()));
            Does::Save(vec![edited("note", &its_id, vec![edit])])
        } else if note.by == "agent" {
            Does::Research(json!({"kind":"note", "records":[{
                "title":note.title, "text":text, "about":note.about,
            }]}))
        } else {
            Does::Save(vec![add(&text)?])
        };
        events.push(Event {
            days: note.days,
            at: note.at.clone(),
            person,
            does,
        });
        if let Some(days) = note.deleted {
            let mut remove = record("note", Some(&its_id), &Value::Null);
            remove.trash = Some(true);
            events.push(Event {
                days,
                at: "09:20".to_owned(),
                person,
                does: Does::Save(vec![remove]),
            });
        }
        Ok(())
    }
}

fn author(name: &str) -> Result<&'static str, Outcome> {
    if name == "agent" {
        Ok(agents::PERSON)
    } else {
        who(name)
    }
}
