//! The operations of the API that are no action, each with the reason. Every other one is in the
//! `operations` of an action, and the test below names those that are in neither.
//!
//! An action that only a terminal has says why itself, in its `run`.

pub const WITHOUT: &[(&str, &str)] = &[
    (
        "getHealth",
        "It says that a server answers. Whoever asks for anything else notices when none does.",
    ),
    (
        "getReadiness",
        "It says which instance this is and who is signed in. Every action reads it for itself.",
    ),
    (
        "getClientAuthorization",
        "Only the desktop app signs in this way.",
    ),
    ("approveClient", "Only the desktop app signs in this way."),
    (
        "exchangeClientCode",
        "Only the desktop app signs in this way.",
    ),
    (
        "signIn",
        "It takes a password. A terminal and an agent are let in from a browser instead.",
    ),
    (
        "startTerminalSignIn",
        "A terminal that signs in does it, with a secret of its own.",
    ),
    (
        "previewTerminalSignIn",
        "Only the page behind the link of a terminal does it, in a browser.",
    ),
    (
        "answerTerminalSignIn",
        "Only a browser may allow a terminal to sign in.",
    ),
    (
        "previewAgent",
        "Only the page that an agent opens does it, in a browser.",
    ),
    (
        "answerAgent",
        "Only a browser may let an agent work as someone.",
    ),
    (
        "collectTerminalSession",
        "A terminal that signs in does it, with a secret of its own.",
    ),
    (
        "openWorkspace",
        "It says of one workspace what `workspace list` says of all.",
    ),
    (
        "listRecordIds",
        "It has the IDs of a whole list and nothing else, for a program that shows it as someone \
         scrolls. `record list` goes through the same list.",
    ),
    (
        "listPipelineStage",
        "It has the IDs of a whole column of the board, for a program that shows it as someone \
         scrolls. `record list` with the stage as a condition has the same deals.",
    ),
    (
        "findInRecords",
        "It says where on a table a text stands, for whoever looks at one. `record list --search` \
         finds the records.",
    ),
    (
        "findSimilar",
        "`record add` asks it about what it added, and `record show` and others find a record by its \
         name with it, so nobody has to think of it.",
    ),
    (
        "findSubjects",
        "It has the names that the page with all notes offers to choose from. `record list` finds the \
         same records, and the notes about one of them.",
    ),
    (
        "readRun",
        "It has what is left of a run, record by record, for the window that shows it. `record history` \
         with the run has each change, and `record undo` takes back all of it or a part.",
    ),
    (
        "keepRun",
        "It says that a person looked at what their agent changed and is done with it. An agent that \
         could say so would take that look away, and in a terminal no line about it stands.",
    ),
    (
        "loadPicture",
        "An answer has no picture in it. `account show` and `workspace list` say whether there is one.",
    ),
    (
        "previewInvitation",
        "It shows where a link leads before someone decides. `invite accept` says it afterwards.",
    ),
    (
        "joinWithInvitation",
        "Joining as a new person stays in the browser and the app, where they choose a password. \
         The instance refuses it to a client with a session of its own.",
    ),
    (
        "claimInstance",
        "Creating the first account stays in the browser and the app, where its owner chooses a \
         password.",
    ),
    (
        "proveDomain",
        "`address use` asks for it at the domain, without a session.",
    ),
    (
        "allowCertificate",
        "Only the proxy on the machine of the instance does it.",
    ),
    (
        "dismissVersionNotice",
        "It hides a notice that only the app shows. `version show` says the same at any time.",
    ),
    (
        "previewReset",
        "Only the page that a link for a new password opens does it.",
    ),
    (
        "resetPassword",
        "Setting a password with a link stays in the browser and the app, for someone who cannot \
         sign in. The instance refuses it to a client with a session of its own.",
    ),
];

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use serde_json::Value;

    use super::*;
    use crate::action::GROUPS;
    use crate::operations::operations;

    /// What is wrong with the table for these operations, each with what to do.
    fn problems(operations: &[&str]) -> Vec<String> {
        // Several actions can do the same operation, such as changing a record and moving a deal.
        let in_actions = GROUPS.iter().flat_map(|group| group.actions);
        let in_actions = in_actions.flat_map(|action| action.operations).copied();
        let in_actions = in_actions.collect::<BTreeSet<_>>().into_iter();
        let reasons = WITHOUT.iter().map(|(id, _)| *id);
        let known: Vec<_> = in_actions.chain(reasons).collect();
        let mut problems = Vec::new();
        for id in operations {
            match known.iter().filter(|known| *known == id).count() {
                1 => {}
                0 => problems.push(format!(
                    "{id} is new and nothing says what it is for. Add an action for it to the file \
                     of its group in crates/actions/src, as docs/adr/0010-one-table-of-actions.md \
                     shows. If nobody should have one, add {id} with the reason to WITHOUT in \
                     crates/actions/src/without.rs."
                )),
                _ => problems.push(format!(
                    "{id} is in an action and in WITHOUT, or there twice. Keep it in one of them."
                )),
            }
        }
        let gone = known.iter().filter(|id| !operations.contains(id));
        problems.extend(gone.map(|id| {
            format!("{id} is no operation any more. Remove it from crates/actions/src.")
        }));
        problems
    }

    #[test]
    fn every_operation_has_an_action_or_a_reason() {
        let document = include_str!("../../../packages/api-client/openapi.json");
        let document: Value = serde_json::from_str(document).unwrap();
        let operations = operations(&document);
        let mut ids: Vec<_> = operations.iter().map(|one| one.id.as_str()).collect();
        let problems_now = problems(&ids);
        assert!(problems_now.is_empty(), "\n{}\n", problems_now.join("\n"));

        // One that is new, and one that is gone.
        ids.retain(|id| *id != "addBlock");
        ids.push("labelShelf");
        let [new, gone] = &problems(&ids)[..] else {
            panic!("{:?}", problems(&ids));
        };
        assert!(new.starts_with("labelShelf is new"), "{new}");
        assert!(gone.starts_with("addBlock is no operation"), "{gone}");
    }
}
