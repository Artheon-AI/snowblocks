//! The people of a workspace, by the name that somebody gives.
use serde_json::Value;

use super::Names;
use crate::lookup::{FEW, choices, one};
use crate::outcome::Outcome;
use crate::text;
use crate::work::Work;

/// What a field takes that is for somebody who has to do something.
pub(in crate::record) const WHO_CAN_EDIT: &str =
    "A username of somebody who can edit, so no Viewer. {member list} has them";

impl Names<'_> {
    pub(super) async fn person(
        &mut self,
        work: &mut Work<'_>,
        field: &Value,
        given: &Value,
    ) -> Result<Value, Outcome> {
        if given.as_str().is_some_and(|s| s.eq_ignore_ascii_case("me")) {
            return Ok(self.place.context["actor"]["account_id"].clone());
        }
        if self.members.is_none() {
            let mut team = work.find("listMembers", self.place).await?;
            let team = team.as_array_mut().map_or_default(std::mem::take);
            for member in &team {
                let id = text(&member["account_id"]).to_owned();
                self.people.entry(id).or_insert_with(|| member.clone());
            }
            self.members = Some(team);
        }
        // An answer has both names, and somebody can give back what they read.
        let wanted = given.as_str().or(given["username"].as_str());
        let team = self.members.as_deref().unwrap_or_default();
        let wanted = wanted.unwrap_or_default().trim();
        let named = |team: &[Value]| one("member", wanted, team, "account_id", "username");
        let mut found = named(team);
        // The instance refuses a Viewer there, so a wrong name gets nobody to choose who is one.
        if found.is_err() && !self.only_asks && field["edits"] == true {
            found = named(&editors(team).cloned().collect::<Vec<_>>());
        }
        Ok(found?["account_id"].take())
    }

    /// Who can be given what is there to be done, if they are few enough to choose from.
    pub(in crate::record) fn who_can_edit(&self) -> Option<Value> {
        let team: Vec<_> = editors(self.members.as_deref()?).collect();
        (team.len() <= FEW).then(|| choices(&team, "account_id", "username"))
    }
}

fn editors(team: &[Value]) -> impl Iterator<Item = &Value> {
    team.iter().filter(|one| one["role"] != "viewer")
}
