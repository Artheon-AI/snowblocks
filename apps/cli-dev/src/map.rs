//! Checks that the feature map in the skill `verify-snowblocks` and the commands still match.
//! It needs no instance. It cannot tell whether a page is good, only that nothing is missing.
use std::collections::BTreeSet;
use std::path::Path;

use clap::Command;
use snowblocks_cli::{Field, Operation, chosen, command_for, covers, operations, values};
use snowblocks_server::tool_for;

use crate::command;

const SKILL: &str = ".agents/skills/verify-snowblocks";
/// Where operations that need no page are listed, each with a reason.
const INDEX: &str = ".agents/skills/verify-snowblocks/features/README.md";
const EXCLUDED: &str = "## Operations without a page";
/// Where each page has the tool of an agent beside each command, or why there is none.
const BESIDE: &str = "## Commands and tools";

struct Page {
    /// From the root of the repository.
    file: String,
    text: String,
}

/// What the commands before one on the same page have settled for it.
#[derive(Default)]
struct Before {
    /// After a login, a command without --as acts as whoever signed in.
    signed_in: bool,
    /// After `workspace use`, one without --workspace is for the chosen workspace.
    workspace: bool,
}

/// The whole name of each command for people. Those of `api` are the operations, and `dev` is no
/// feature.
fn for_people(operations: &[Operation]) -> Vec<String> {
    let all = command(operations);
    let groups = all.get_subcommands().map(Command::get_name);
    let groups = groups.filter(|name| !["api", crate::DEV].contains(name));
    groups
        .flat_map(|group| {
            let verbs = all.find_subcommand(group).into_iter();
            let verbs = verbs.flat_map(Command::get_subcommands);
            // Some are only for programs.
            let verbs: Vec<_> = verbs.filter(|verb| !verb.is_hide_set()).collect();
            if verbs.is_empty() {
                return vec![group.to_owned()];
            }
            let whole = |verb: &&Command| format!("{group} {}", verb.get_name());
            verbs.iter().map(whole).collect()
        })
        .collect()
}

/// What is wrong with the map, each with its file and what to do. `for_people` are the commands
/// that need a page.
fn problems(operations: &[Operation], for_people: &[String], pages: &[Page]) -> Vec<String> {
    let mut problems = Vec::new();
    let mut shown = BTreeSet::new();
    for page in pages {
        let feature = page.file.contains("/features/") && page.file != INDEX;
        let mut before = Before::default();
        for (line, words) in commands(&page.text) {
            before.signed_in |= words[0] == "login";
            before.workspace |= words.starts_with(&["workspace".to_owned(), "use".to_owned()]);
            match used(operations, &words, &before) {
                Ok(name) if feature => shown.extend(name),
                Ok(_) => {}
                Err(problem) => problems.push(format!(
                    "{}:{line}: `snowblocks {}` does not work: {}. Correct the page.",
                    page.file,
                    words.join(" "),
                    problem.trim_end_matches('.'),
                )),
            }
        }
    }
    let mut excluded = BTreeSet::new();
    let index = pages.iter().find(|page| page.file == INDEX);
    for (id, reason) in index.map_or_else(Vec::new, |page| rows(&page.text, EXCLUDED)) {
        if reason.is_empty() {
            problems.push(format!("{INDEX}: Say why {id} needs no page."));
        }
        if !operations.iter().any(|operation| operation.id == id) || shown.contains(&id) {
            problems.push(format!(
                "{INDEX}: {id} is no operation any more, or a page uses it. Remove its line under \
                 \"{EXCLUDED}\"."
            ));
        }
        excluded.insert(id);
    }
    for command in for_people.iter().filter(|name| !shown.contains(*name)) {
        problems.push(format!(
            "{SKILL}/features: No page shows `just snowblocks {command}`. Add it to the page of its \
             feature."
        ));
    }
    for Operation { id, summary, .. } in operations {
        // One with a command is on a page once that is.
        if command_for(id).is_none() && !shown.contains(id) && !excluded.contains(id) {
            problems.push(format!(
                "{SKILL}/features: No page uses {id} ({summary}). Show `just snowblocks api {id}` on \
                 the page of its feature, or add {id} with a reason under \"{EXCLUDED}\" in {INDEX}."
            ));
        }
    }
    problems.extend(beside(for_people, pages));
    problems
}

/// What is wrong with the tools beside the commands.
fn beside(for_people: &[String], pages: &[Page]) -> Vec<String> {
    let mut problems = Vec::new();
    let mut named = BTreeSet::new();
    for page in pages.iter().filter(|page| page.file != INDEX) {
        for (command, tool) in rows(&page.text, BESIDE) {
            let file = &page.file;
            if !for_people.contains(&command) {
                problems.push(format!(
                    "{file}: {command} is no command any more. Remove its line under \"{BESIDE}\"."
                ));
            } else if named.contains(&command) {
                problems.push(format!(
                    "{file}: {command} is under \"{BESIDE}\" twice. Keep it on the page of its \
                     feature."
                ));
            } else if !is_tool(&command, &tool) {
                let row = row(&command);
                problems.push(format!("{file}: The line of {command} has to be: {row}"));
            }
            named.insert(command);
        }
    }
    for command in for_people.iter().filter(|name| !named.contains(*name)) {
        problems.push(format!(
            "{SKILL}/features: No page says which tool an agent has for {command}. Add this to the \
             page of its feature, under \"{BESIDE}\": {}",
            row(command)
        ));
    }
    problems
}

/// Whether a page says of this command what the code does.
fn is_tool(command: &str, said: &str) -> bool {
    match tool_for(command) {
        Some(Ok(tool)) => said == format!("`{tool}`"),
        Some(Err(why)) => said == format!("None. {why}"),
        // Only the page can say why, because an agent never hears of such a command.
        None => said.starts_with("None. ") && said.ends_with('.') && said.len() > 20,
    }
}

/// The line that belongs on a page for this command.
fn row(command: &str) -> String {
    let tool = match tool_for(command) {
        Some(Ok(tool)) => format!("`{tool}`"),
        Some(Err(why)) => format!("None. {why}"),
        None => "None. WHY NO AGENT HAS IT.".to_owned(),
    };
    format!("| `{command}` | {tool} |")
}

/// The command for people that these words show, or else the operation. None for help and for what
/// only development has. A page may run an operation by its name, but that does not show its
/// command.
fn used(
    operations: &[Operation],
    words: &[String],
    before: &Before,
) -> Result<Option<String>, String> {
    let line = std::iter::once("snowblocks").chain(words.iter().map(String::as_str));
    let typed = match command(operations).try_get_matches_from(line) {
        Ok(typed) => typed,
        Err(help) if help.exit_code() == 0 => return Ok(None),
        Err(error) => {
            let message = error.to_string();
            let message = message.split("\n\nUsage:").next().unwrap_or_default();
            let message = message.trim_start_matches("error: ");
            return Err(message.split_whitespace().collect::<Vec<_>>().join(" "));
        }
    };
    let (name, typed) = chosen(&typed);
    let done = covers(&name);
    if !done.is_empty() {
        // Some are about no workspace, such as the list of them.
        let about_one = done.iter().any(|id| {
            let operation = operations.iter().find(|operation| operation.id == **id);
            operation.is_none_or(in_workspace)
        });
        return if about_one && !before.workspace && !typed.contains_id("workspace") {
            Err("--workspace is missing".to_owned())
        } else if !before.signed_in && !typed.contains_id("as") {
            Err("--as is missing".to_owned())
        } else {
            Ok(Some(name))
        };
    }
    let Some(id) = name.strip_prefix("api ") else {
        // Others, such as `login`, need nobody yet.
        let by_someone = ["status", "workspace use"].contains(&name.as_str());
        if by_someone && !before.signed_in && !typed.contains_id("as") {
            return Err("--as is missing".to_owned());
        }
        return Ok(Some(name));
    };
    let Some(operation) = operations.iter().find(|operation| operation.id == id) else {
        return Ok(None);
    };
    // As what the shell would fill in.
    let input = |count| Ok(vec!["1".to_owned(); count]);
    let given = values("snowblocks", operation, typed, input).map_err(|problem| problem.message)?;
    // The command itself looks these up, and clap does not know that it cannot without a name.
    if in_workspace(operation)
        && !before.workspace
        && !given.contains_key("workspace")
        && !given.contains_key("workspace_id")
    {
        return Err("--workspace is missing".to_owned());
    }
    if by_someone(operation) && !before.signed_in && !typed.contains_id("as") {
        return Err("--as is missing".to_owned());
    }
    Ok(Some(id.to_owned()))
}

fn in_workspace(operation: &Operation) -> bool {
    operation.has("workspace_id")
}

/// Whether the instance refuses it without a session. An invitation can be read by anyone.
fn by_someone(operation: &Operation) -> bool {
    let acts = |field: &Field| field.required && ["actor", "account_id"].contains(&&*field.name);
    in_workspace(operation) || operation.fields.iter().any(acts)
}

/// The lines of the table under this heading: what stands between the first backticks, and the rest.
fn rows(page: &str, heading: &str) -> Vec<(String, String)> {
    let table = page.split_once(heading).map_or("", |(_, rest)| rest);
    let table = table.split("\n## ").next().unwrap_or_default();
    let rows = table.lines().filter_map(|line| {
        let (name, rest) = line.strip_prefix("| `")?.split_once("` |")?;
        Some((name.to_owned(), rest.trim_matches([' ', '|']).to_owned()))
    });
    rows.collect()
}

/// Every use of `snowblocks` in a page, in a block of code or between backticks, with its line.
fn commands(text: &str) -> Vec<(usize, Vec<String>)> {
    let mut found = Vec::new();
    let mut in_block = false;
    let mut lines = text.lines().enumerate();
    while let Some((number, line)) = lines.next() {
        let mut here = Vec::new();
        if line.trim_start().starts_with("```") {
            in_block = !in_block;
        } else if in_block {
            let mut whole = line.to_owned();
            while whole.ends_with('\\') {
                whole.pop();
                whole.push_str(lines.next().map_or("", |(_, next)| next));
            }
            read(&mut whole.chars(), &mut here);
        } else {
            for code in line.split('`').skip(1).step_by(2) {
                read(&mut code.chars(), &mut here);
            }
        }
        found.extend(here.into_iter().map(|words| (number + 1, words)));
    }
    found
}

/// Read shell up to a closing bracket, or to the end. Whatever the shell would fill in is 1,
/// which is a text, a number and JSON.
fn read(line: &mut std::str::Chars<'_>, found: &mut Vec<Vec<String>>) {
    let mut words: Vec<String> = Vec::new();
    let mut word: Option<String> = None;
    let mut quote = None;
    while let Some(char) = line.next() {
        let next = line.clone().next();
        match char {
            '\'' | '"' if quote.is_none() => {
                quote = Some(char);
                word.get_or_insert_default();
            }
            _ if quote == Some(char) => quote = None,
            '$' if quote != Some('\'') => {
                if next == Some('(') {
                    line.next();
                    read(line, found);
                } else {
                    let name = |c: char| c.is_alphanumeric() || "_{}".contains(c);
                    while line.clone().next().is_some_and(name) {
                        line.next();
                    }
                }
                word.get_or_insert_default().push('1');
            }
            '\\' if quote != Some('\'') => word.get_or_insert_default().extend(line.next()),
            _ if quote.is_some() => word.get_or_insert_default().push(char),
            '#' if word.is_none() => break,
            '|' | '&' | ';' | '<' | '>' | '(' | ')' => {
                // As in 2>, which is no value.
                if "<>".contains(char) {
                    word = word.filter(|word| !word.chars().all(|c| c.is_ascii_digit()));
                }
                words.extend(word.take());
                keep(&mut words, found);
                match char {
                    '(' => read(line, found),
                    ')' => return,
                    _ => {}
                }
            }
            _ if char.is_whitespace() => words.extend(word.take()),
            _ => word.get_or_insert_default().push(char),
        }
    }
    words.extend(word);
    keep(&mut words, found);
}

/// Just the name, as in a sentence about it, is no command.
fn keep(words: &mut Vec<String>, found: &mut Vec<Vec<String>>) {
    let words = std::mem::take(words);
    // Otherwise it is the name of something, as in `cd snowblocks`.
    let at = words
        .iter()
        .position(|word| word == "just")
        .map_or(0, |at| at + 1);
    if words.get(at).is_none_or(|word| word != "snowblocks") {
        return;
    }
    let given = &words[at + 1..];
    if !given.is_empty() {
        found.push(given.to_vec());
    }
}

mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn the_feature_map_matches_the_commands() {
        // Asked while it runs, because just worktree copies the program into other checkouts.
        let root = Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("../..");
        let mut pages = Vec::new();
        for folder in [SKILL.to_owned(), format!("{SKILL}/features")] {
            for entry in std::fs::read_dir(root.join(&folder)).unwrap() {
                let name = entry.unwrap().file_name().into_string().unwrap();
                if Path::new(&name).extension().is_some_and(|end| end == "md") {
                    let file = format!("{folder}/{name}");
                    let text = std::fs::read_to_string(root.join(&file)).unwrap();
                    pages.push(Page { file, text });
                }
            }
        }
        let document = serde_json::to_value(snowblocks_server::openapi_document()).unwrap();
        let operations = operations(&document);
        let problems = problems(&operations, &for_people(&operations), &pages);
        assert!(problems.is_empty(), "\n{}\n", problems.join("\n"));
    }

    #[test]
    fn a_map_that_fell_behind_says_where_and_what_to_do() {
        let label = json!({ "content": { "application/json": { "schema": {
            "type": "object", "required": ["label"],
            "properties": { "label": { "type": "string" }, "size": { "type": "object" } }
        } } } });
        let operation = |id| json!({ "post": { "operationId": id, "requestBody": label } });
        let document = json!({ "paths": {
            "/a": operation("labelShelf"), "/b": operation("clearShelf"),
            "/c": operation("sellShelf"), "/d": operation("getHealth"),
            "/e": operation("addBlock"), "/f": operation("editBlock"),
            "/g": operation("listWorkspaces"),
            "/workspaces/{workspace_id}/shelves": { "post": {
                "operationId": "moveShelf",
                "parameters": [{ "name": "workspace_id", "in": "path", "required": true }],
            } },
        } });
        let page = |file: &str, text: &str| Page {
            file: format!("{SKILL}/{file}"),
            text: text.to_owned(),
        };
        let shelves = r#"Run `just snowblocks api labelShelf --label new`, or `just snowblocks --help`.
```sh
ID=$(just snowblocks api clearShelf --label "$NAME" --size '{"wide": 1}' 2>/dev/null | jq -r '.id')
printf secret | just snowblocks api clearShelf --label - # just snowblocks api nothing
just snowblocks api paintShelf --label new
just snowblocks api labelShelf \
  --colour red
echo "$(just snowblocks api labelShelf --label a --size wide)"
just snowblocks api moveShelf --as nora --workspace Tidewell
just snowblocks api moveShelf --as nora
just snowblocks api moveShelf --workspace Tidewell
just snowblocks block add Notion notion.so -w Tidewell --as adam
just snowblocks block list --as adam
just snowblocks api editBlock --label new
just snowblocks login
just snowblocks api moveShelf --workspace Tidewell
just snowblocks workspace list --as adam
just snowblocks workspace use Tidewell
just snowblocks api moveShelf
just snowblocks block list
```

## Commands and tools

| Command | Tool |
| --- | --- |
| `block add` | `block_add` |
| `block edit` | `block_change` |
| `block watch` | None. It is only for people. |
| `instance use` | None. |
| `block paint` | `block_paint` |
"#;
        let index = format!(
            "{EXCLUDED}\n\n| Operation | Why |\n| --- | --- |\n| `getHealth` | |\n\
             | `oldShelf` | It is old. |\n"
        );
        let pages = [
            page("features/shelves.md", shelves),
            page(
                "features/rooms.md",
                "`just snowblocks workspace use A`, `just snowblocks status`",
            ),
            page("features/README.md", &index),
            page("SKILL.md", "`just snowblocks api sellShelf --label new`"),
        ];
        let operations = operations(&document);
        let all = for_people(&operations);
        let known = [
            "block add",
            "block edit",
            "block watch",
            "instance use",
            "open",
        ];
        assert!(known.iter().all(|one| all.contains(&(*one).to_owned())));
        let found = problems(&operations, &known.map(str::to_owned), &pages);
        let expected = [
            "features/shelves.md:5: `snowblocks api paintShelf --label new` does not work: ",
            "features/shelves.md:6: `snowblocks api labelShelf --colour red` does not work: ",
            "features/shelves.md:8: `snowblocks api labelShelf --label a --size wide` does not work: --size has to be JSON. Correct",
            "features/shelves.md:10: `snowblocks api moveShelf --as nora` does not work: --workspace is missing. Correct",
            "features/shelves.md:11: `snowblocks api moveShelf --workspace Tidewell` does not work: --as is missing. Correct",
            "features/shelves.md:13: `snowblocks block list --as adam` does not work: --workspace is missing",
            "features/rooms.md:1: `snowblocks workspace use A` does not work: --as is missing",
            "features/rooms.md:1: `snowblocks status` does not work: --as is missing",
            "features/README.md: Say why getHealth needs no page.",
            "features/README.md: oldShelf is no operation any more",
            // The page only runs what it does, by the name of the operation.
            "features: No page shows `just snowblocks block edit`",
            "features: No page shows `just snowblocks block watch`",
            "features: No page shows `just snowblocks instance use`",
            "features: No page shows `just snowblocks open`",
            "features: No page uses sellShelf",
            "features/shelves.md: The line of block edit has to be: | `block edit` | `block_edit` |",
            "features/shelves.md: The line of block watch has to be: | `block watch` | None. It goes on for as long as",
            "features/shelves.md: The line of instance use has to be: | `instance use` | None. WHY",
            "features/shelves.md: block paint is no command any more",
            "features: No page says which tool an agent has for open. Add this to the page of its feature, under \"## Commands and tools\": | `open` | None. WHY",
        ];
        assert_eq!(found.len(), expected.len(), "{found:#?}");
        for (found, expected) in found.iter().zip(expected) {
            assert!(found.contains(expected), "{found}\n{expected}");
        }
    }
}
