//! Which instance and which workspace a command is for, and why. `Steps::choose` is the one place
//! with the order, and both follow it: the option, the environment, the setting of the folder, the
//! default, and the only one there is. Our program puts the instance of its checkout before what
//! is saved. Whatever is left is unclear, and then the command stops and lists them.
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::{Value, json};
use snowblocks_local::InstanceAddress;

use crate::app::App;
use crate::lookup::choices;
use crate::outcome::Problem;
use crate::program::Program;
use crate::store::Saved;

/// The instance in the environment, as `--on` takes it.
const ON: &str = "SNOWBLOCKS_ON";
pub(crate) const WORKSPACE: &str = "SNOWBLOCKS_WORKSPACE";
/// The setting of a folder and everything in it. It can come with a cloned repository, so it only
/// chooses between instances that the person has signed in to.
const FILE: &str = ".snowblocks.json";

pub(crate) const UNCLEAR_INSTANCE: &str = "unclear_instance";
pub(crate) const NO_ADDRESS: &str = "no_address";
pub(crate) const NO_WORKSPACE: &str = "no_workspace";

/// What chose it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Because {
    Option,
    Environment,
    /// This is the instance of the checkout that our program runs in.
    Checkout,
    /// This file.
    Folder(PathBuf),
    Default,
    Only,
}

impl Because {
    /// As an answer says that it is the default.
    pub(crate) const DEFAULT: &str = "default";
    pub(crate) const ENVIRONMENT: &str = "environment";

    /// Add it to an answer. `variable` is its name in the environment.
    pub(crate) fn describe(&self, variable: &str, chosen: &mut Value) {
        chosen["because"] = match self {
            Self::Option => "option",
            Self::Environment => {
                chosen["variable"] = variable.into();
                Self::ENVIRONMENT
            }
            Self::Checkout => "checkout",
            Self::Folder(file) => {
                chosen["file"] = file.display().to_string().into();
                "folder"
            }
            Self::Default => Self::DEFAULT,
            Self::Only => "only",
        }
        .into();
    }

    /// Where the name of a workspace stands that was chosen by it, unless someone just typed it.
    pub(crate) fn source(&self) -> Option<String> {
        match self {
            Self::Environment => Some(WORKSPACE.to_owned()),
            Self::Folder(file) => Some(file.display().to_string()),
            _ => None,
        }
    }
}

/// An address, or the name or ID of a workspace.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Choice {
    pub(crate) what: String,
    pub(crate) because: Because,
}

impl Choice {
    /// Someone named it in this command.
    pub(crate) fn named(what: &str) -> Self {
        Self {
            what: what.to_owned(),
            because: Because::Option,
        }
    }

    /// As an answer shows the instance.
    pub(crate) fn instance(address: &str, because: &Because) -> Value {
        let mut chosen = json!({ "address": address });
        because.describe(ON, &mut chosen);
        chosen
    }

    /// The workspace in an answer, without why it was chosen.
    pub(crate) fn named_only(workspace: &Value) -> Value {
        json!({ "workspace_id": workspace["workspace_id"], "name": workspace["name"] })
    }

    /// As an answer shows the workspace.
    pub(crate) fn workspace(workspace: &Value, because: &Because) -> Value {
        let mut chosen = Self::named_only(workspace);
        because.describe(WORKSPACE, &mut chosen);
        chosen
    }
}

/// What each step of the order says. A step that fails only matters if the ones before it say
/// nothing.
struct Steps<'a> {
    option: Option<&'a str>,
    environment: Option<String>,
    checkout: Result<Option<String>, Problem>,
    folder: Result<Option<(String, PathBuf)>, Problem>,
    default: Result<Option<String>, Problem>,
    all: Vec<String>,
}

impl Steps<'_> {
    /// None if that leaves several, or none at all. Nobody takes the first of several.
    fn choose(mut self) -> Result<Option<Choice>, Problem> {
        let (what, because) = if let Some(named) = self.option {
            (named.to_owned(), Because::Option)
        } else if let Some(named) = self.environment {
            (named, Because::Environment)
        } else if let Some(own) = self.checkout? {
            (own, Because::Checkout)
        } else if let Some((named, file)) = self.folder? {
            (named, Because::Folder(file))
        } else if let Some(default) = self.default? {
            (default, Because::Default)
        } else if self.all.len() == 1 {
            (self.all.remove(0), Because::Only)
        } else {
            return Ok(None);
        };
        Ok(Some(Choice { what, because }))
    }
}

/// The instance that a command is for. `option` is the address that someone typed.
pub(crate) fn instance(program: &dyn Program, option: Option<&str>) -> Result<Choice, Problem> {
    let saved = saved(program)?;
    let name = program.words().name;
    let signed_in = |address: &str| saved.sign_ins.iter().any(|one| one.address == address);
    let folder = Folder::here().and_then(|folder| match folder {
        Some(Folder { instance, file, .. }) if !signed_in(&instance) => Err(Problem::new(
            "unknown_instance",
            format!(
                "{} names the instance {instance}, where you are not signed in, so nothing was \
                 sent.",
                file.display()
            ),
            format!(
                "If you trust this address, sign in with {name} login {instance}. Otherwise name \
                 another instance with --on."
            ),
        )
        .with("choices", saved.choices())),
        folder => Ok(folder.map(|folder| (folder.instance, folder.file))),
    });
    let steps = Steps {
        option,
        environment: set(ON),
        checkout: program.own_address(),
        folder,
        default: Ok(saved.default.clone()),
        all: saved.addresses(),
    };
    steps.choose()?.ok_or_else(|| {
        if saved.sign_ins.is_empty() {
            return Problem::new(
                NO_ADDRESS,
                "Nobody is signed in here, and no instance is named.",
                format!("Sign in with {name} login ADDRESS, or name one with --on or {ON}."),
            );
        }
        Problem::new(
            UNCLEAR_INSTANCE,
            "It is not clear which instance you mean, because you are signed in at several.",
            format!(
                "Name one of them with --on, or choose one for every command with {name} instance \
                 use ADDRESS."
            ),
        )
        .with("choices", saved.choices())
    })
}

/// Whether the setting of this folder can be read, before someone chooses a default that would
/// not count here.
pub(crate) fn check_folder() -> Result<(), Problem> {
    Folder::here().map(drop)
}

/// What is saved, which is nothing where there is no place for it.
pub(crate) fn saved(program: &dyn Program) -> Result<Saved, Problem> {
    program
        .store()
        .map_or_else(|_| Ok(Saved::default()), |store| store.saved())
}

/// The workspace that a command is for, by its name or ID. `option` is what someone typed, `who`
/// the ID of the instance and the name of the person, and `mine` their workspaces.
pub(crate) fn workspace(
    app: &App<'_>,
    option: Option<&str>,
    who: Option<(&str, &str)>,
    mine: &[Value],
) -> Result<Choice, Problem> {
    let choose = app.here().command("workspace use NAME");
    let all: Vec<_> = mine.iter().collect();
    let listed = || choices(&all, "workspace_id", "name");
    let id = |one: &Value| one["workspace_id"].as_str().unwrap_or_default().to_owned();
    // Beside another instance in the environment it means one there.
    let elsewhere = set(ON).is_some_and(|address| origin(&address) != app.origin());
    let default = || {
        let Some((instance_id, username)) = who else {
            return Ok(None);
        };
        let chosen = app.store().map_or(Ok(None), |s| {
            s.workspace(app.origin(), instance_id, username)
        })?;
        let Some(chosen) = chosen else {
            return Ok(None);
        };
        if mine.iter().any(|one| id(one) == chosen.workspace_id) {
            return Ok(Some(chosen.workspace_id));
        }
        Err(Problem::new(
            "chosen_workspace_gone",
            format!(
                "The workspace {} that you chose was deleted, or you do not belong to it any \
                 more. No other one was used in its place.",
                chosen.name
            ),
            format!("Choose another with {choose}, or name one with -w."),
        )
        .with("choices", listed()))
    };
    let steps = Steps {
        option,
        environment: set(WORKSPACE).filter(|_| !elsewhere),
        checkout: Ok(None),
        folder: Folder::here().map(|folder| {
            // What it says about another instance means nothing here.
            let folder = folder.filter(|folder| folder.instance == app.origin())?;
            Some((folder.workspace?, folder.file))
        }),
        default: default(),
        all: mine.iter().map(id).collect(),
    };
    steps.choose()?.ok_or_else(|| {
        if mine.is_empty() {
            return Problem::new(
                NO_WORKSPACE,
                "You belong to no workspace yet.",
                format!(
                    "Ask someone to invite you, or create one with {} if you administer the \
                     instance.",
                    app.here().command("workspace create NAME")
                ),
            );
        }
        Problem::new(
            "unclear_workspace",
            "It is not clear which workspace you mean, because you have several.",
            format!("Name one of them with -w, or choose one for every command with {choose}."),
        )
        .with("choices", listed())
    })
}

/// Where a command acted, from its answer, as in `North (your default) at blocks.example.com`.
pub(crate) fn said(place: &Value) -> Option<String> {
    let why = |chosen: &Value| {
        let text = |field: &str| chosen[field].as_str().unwrap_or_default();
        match text("because") {
            "environment" => format!(" (from {})", text("variable")),
            "folder" => format!(" (from {})", text("file")),
            "checkout" => " (this checkout)".to_owned(),
            "default" => " (your default)".to_owned(),
            "only" => " (the only one)".to_owned(),
            _ => String::new(),
        }
    };
    let instance = &place["instance"];
    let address = instance["address"].as_str()?;
    // Short, and still what --on takes.
    let host = address.split_once("://").map_or(address, |(_, host)| host);
    let at = format!("{host}{}", why(instance));
    let workspace = &place["workspace"];
    if let (Some(name), Some(file)) = (workspace["name"].as_str(), workspace["file"].as_str())
        && workspace["file"] == instance["file"]
    {
        return Some(format!("{name} at {host} (both from {file})"));
    }
    Some(match workspace["name"].as_str() {
        Some(name) => format!("{name}{} at {at}", why(workspace)),
        None => at,
    })
}

/// Whether something chose the place that is not in the command and that has alternatives.
pub(crate) fn is_chosen_elsewhere(place: &Value) -> bool {
    ["instance", "workspace"].into_iter().any(|part| {
        let because = place[part]["because"].as_str().unwrap_or_default();
        ["environment", "folder", "default"].contains(&because)
    })
}

/// Whether it was chosen for this command, shell or folder, so that it can be another one in the next.
/// `chosen` is one part of a place.
pub(crate) fn is_only_here(chosen: &Value) -> bool {
    let because = chosen["because"].as_str().unwrap_or_default();
    ["option", "environment", "folder"].contains(&because)
}

/// An empty setting is none.
fn set(name: &str) -> Option<String> {
    snowblocks_local::env(name).filter(|value| !value.is_empty())
}

/// The same for every way to write an address.
fn origin(address: &str) -> String {
    InstanceAddress::parse(address).map_or_else(|_| address.to_owned(), |place| place.origin)
}

/// What the file of a folder says.
struct Folder {
    file: PathBuf,
    instance: String,
    workspace: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Settings {
    instance: String,
    workspace: Option<String>,
}

impl Folder {
    /// Of the folder where this runs, or of the nearest one around it.
    fn here() -> Result<Option<Self>, Problem> {
        let Ok(here) = std::env::current_dir() else {
            return Ok(None);
        };
        for folder in here.ancestors() {
            let file = folder.join(FILE);
            match fs::read_to_string(&file) {
                Ok(text) => return Self::read(&file, &text).map(Some),
                Err(error)
                    if [ErrorKind::NotFound, ErrorKind::NotADirectory].contains(&error.kind()) => {}
                Err(error) => return Err(unreadable(&file, &format!("{error}"))),
            }
        }
        Ok(None)
    }

    fn read(file: &Path, text: &str) -> Result<Self, Problem> {
        // What serde says about it can repeat a part of the file.
        let Settings {
            instance,
            workspace,
        } = serde_json::from_str(text).map_err(|_| unreadable(file, "it holds something else"))?;
        let address = InstanceAddress::parse(&instance)
            .map_err(|_| unreadable(file, "its instance is no address that works"))?;
        Ok(Self {
            file: file.to_owned(),
            instance: address.origin,
            workspace: workspace.filter(|name| !name.is_empty()),
        })
    }
}

fn unreadable(file: &Path, why: &str) -> Problem {
    Problem::new(
        "folder_setting_unreadable",
        format!(
            "The setting of this folder in {} cannot be used: {why}. Nothing was sent.",
            file.display()
        ),
        r#"It takes {"instance": "https://blocks.example.com", "workspace": "North"} and nothing else. The workspace can be left out. Or name both with --on and -w."#,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn steps() -> Steps<'static> {
        Steps {
            option: Some("option"),
            environment: Some("environment".to_owned()),
            checkout: Ok(Some("checkout".to_owned())),
            folder: Ok(Some((
                "folder".to_owned(),
                PathBuf::from("/work/.snowblocks.json"),
            ))),
            default: Ok(Some("default".to_owned())),
            all: vec!["only".to_owned()],
        }
    }

    #[test]
    fn each_step_counts_only_if_those_before_it_say_nothing() {
        let chosen = |steps: Steps<'_>| steps.choose().unwrap().unwrap().what;
        let mut left: Vec<fn(&mut Steps<'_>)> = vec![
            |steps| steps.option = None,
            |steps| steps.environment = None,
            |steps| steps.checkout = Ok(None),
            |steps| steps.folder = Ok(None),
            |steps| steps.default = Ok(None),
        ];
        let order = [
            "only",
            "default",
            "folder",
            "checkout",
            "environment",
            "option",
        ];
        for expected in order {
            let mut steps = steps();
            for leave_out in &left {
                leave_out(&mut steps);
            }
            assert_eq!(chosen(steps), expected);
            left.pop();
        }
        for all in [vec![], vec!["one".to_owned(), "two".to_owned()]] {
            let nothing = Steps {
                option: None,
                environment: None,
                checkout: Ok(None),
                folder: Ok(None),
                default: Ok(None),
                all,
            };
            assert_eq!(nothing.choose().unwrap(), None);
        }
    }

    #[test]
    fn a_step_that_fails_stops_the_command_instead_of_the_next_one_counting() {
        let broken = || Err(unreadable(Path::new("x"), "it is broken"));
        let mut steps_ = steps();
        steps_.folder = broken();
        assert_eq!(steps_.choose().unwrap().unwrap().what, "option");
        let mut steps_ = steps();
        (steps_.option, steps_.environment) = (None, None);
        steps_.checkout = Ok(None);
        steps_.folder = broken();
        let problem = steps_.choose().unwrap_err();
        assert_eq!(problem.error, "folder_setting_unreadable");
    }

    #[test]
    fn a_folder_can_name_an_instance_and_a_workspace_and_nothing_else() {
        let read = |text: &str| Folder::read(Path::new(FILE), text);
        let both = read(r#"{ "instance": "Blocks.example.com", "workspace": "North" }"#).unwrap();
        assert_eq!(both.instance, "https://blocks.example.com");
        assert_eq!(both.workspace.as_deref(), Some("North"));
        let one = read(r#"{ "instance": "http://127.0.0.1:3001" }"#).unwrap();
        assert_eq!(one.workspace, None);
        for wrong in [
            r#"{ "workspace": "North" }"#,
            r#"{ "instance": "https://blocks.example.com", "token": "synthetic" }"#,
            r#"{ "instance": "http://blocks.example.com" }"#,
            "https://blocks.example.com",
        ] {
            let problem = read(wrong).err().unwrap();
            assert_eq!(problem.error, "folder_setting_unreadable");
            assert!(!problem.message.contains("synthetic"));
        }
    }

    #[test]
    fn it_says_where_and_why() {
        let north = json!({ "workspace_id": "1", "name": "North", "role": "owner" });
        let instance = |because| Choice::instance("https://blocks.example.com", &because);
        let workspace = |because| Choice::workspace(&north, &because);
        let file = || Because::Folder(PathBuf::from("/work/.snowblocks.json"));
        for (place, expected) in [
            (
                json!({ "instance": instance(Because::Only) }),
                "blocks.example.com (the only one)",
            ),
            (
                json!({
                    "instance": instance(Because::Option), "workspace": workspace(Because::Option),
                }),
                "North at blocks.example.com",
            ),
            (
                json!({ "instance": instance(file()), "workspace": workspace(Because::Default) }),
                "North (your default) at blocks.example.com (from /work/.snowblocks.json)",
            ),
            // A path is long, so it is there once.
            (
                json!({ "instance": instance(file()), "workspace": workspace(file()) }),
                "North at blocks.example.com (both from /work/.snowblocks.json)",
            ),
            (
                json!({
                    "instance": instance(Because::Environment),
                    "workspace": workspace(Because::Environment),
                }),
                "North (from SNOWBLOCKS_WORKSPACE) at blocks.example.com (from SNOWBLOCKS_ON)",
            ),
        ] {
            assert_eq!(said(&place).unwrap(), expected);
        }
        assert_eq!(said(&Value::Null), None);
    }
}
