//! `server`: looks after the Snowblocks that `setup` installed on this machine. Everything here is
//! done on the machine itself, without a sign-in, by whoever may change its system. The work is
//! done by the crate `snowblocks-setup`, which never talks to anybody.
use std::io::{BufRead, BufReader};
use std::process::Stdio;

use clap::{Arg, ArgAction, ArgMatches, Command, value_parser};
use serde_json::{Value, json};
use snowblocks_actions::Risk;
use snowblocks_setup::{
    Administrator as Person, Connect, Part, Plan, State, Status, System, Trouble, UPDATER, Version,
    WayOut, Who, administrators, has_data, last_update, let_start, link, recover, set_up, start,
    starts_by_itself, status, stop, this_system, uninstall,
};

use crate::administrator::Administrator;
use crate::app::Call;
use crate::ask::{INPUT, Unseen, agrees, confirm, input, someone_answers};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::program::Program;
use crate::select::select;
use crate::setup;
use crate::text::{Row, Text};

mod update;

pub(crate) const NAME: &str = "server";

const ONLY_ADMINISTRATORS: &str = "Only an administrator of this machine can do this.";
/// For the services that a person can name. The first is Snowblocks itself.
const ALL: [Who; 3] = [Who::Server, Who::Database, Who::Web];

pub(crate) fn command(name: &str) -> Command {
    let verb = |verb, about, help| one(name, verb, about, help);
    Command::new(NAME)
        .about("Looks after the Snowblocks that setup installed on this machine.")
        .after_help(format!(
            "Run it on the machine where Snowblocks runs. Whatever changes something there needs \
             its administrator, and uses sudo.\n\n\
             {name} {NAME} COMMAND --help shows what one takes."
        ))
        .subcommand_required(true)
        .disable_help_subcommand(true)
        .subcommands([
            verb(
                "status",
                "Says whether Snowblocks and its services run, and what to do if not.",
                "It needs no administrator and changes nothing. The exit code is 1 if something \
                 is wrong.",
            ),
            verb(
                "start",
                "Starts what does not run, and waits until it answers.",
                "",
            ),
            verb(
                "stop",
                "Stops Snowblocks, its database and its web server.",
                "It starts again with the machine, unless NAME server autostart off was run.",
            ),
            verb(
                "restart",
                "Starts all of it anew, and waits until it answers.",
                "People who have it open are connected again by themselves.",
            ),
            verb(
                "logs",
                "Shows the last lines that one of the services wrote.",
                "Examples:\n  NAME server logs\n  NAME server logs database --lines 200\n  \
                 NAME server logs web --follow",
            )
            .args([
                Arg::new("service")
                    .value_name("SERVICE")
                    .value_parser(ALL.map(Who::name))
                    .default_value(Who::Server.name())
                    .help("Whose log"),
                Arg::new("lines")
                    .long("lines")
                    .short('n')
                    .value_name("NUMBER")
                    .value_parser(value_parser!(u32).range(1..=10_000))
                    .default_value("50")
                    .help("How many lines"),
                Arg::new("follow")
                    .long("follow")
                    .short('f')
                    .action(ArgAction::SetTrue)
                    .help("Go on with what it writes from now on. Ctrl-C ends it"),
            ]),
            verb(
                "autostart",
                "Says whether Snowblocks starts with this machine, or changes that.",
                "It does after setup. What runs now goes on, whatever you choose.",
            )
            .arg(
                Arg::new("wanted")
                    .value_name("WANTED")
                    .value_parser(["on", "off"])
                    .help("Leave it out to see how it is"),
            ),
            verb(
                "setup-code",
                "Gives a new link for the first account, as long as there is none.",
                "It works once, for 30 minutes. The link from before stops working.",
            ),
        ])
        .subcommand(update::command(name))
        .subcommands(final_ones(name))
        .subcommand(update::updater())
}

fn one(name: &str, verb: &'static str, about: &'static str, help: &str) -> Command {
    let command = Command::new(verb).about(about);
    command.after_help(help.replace("NAME", name))
}

/// Those that change more than what runs.
fn final_ones(name: &str) -> [Command; 2] {
    let verb = |verb, about, help| one(name, verb, about, help);
    [
        verb(
            "recover",
            "Sets a new password for an administrator who cannot sign in any more.",
            "It ends all of their sessions, and changes nobody else. Another administrator \
                 can also help, with NAME admin link.\n\n\
                 In a terminal it asks for the new password. Elsewhere, write the password to \
                 standard input and add a dash:\n  \
                 NAME server recover ines - < FILE\n\n\
                 The new password needs at least 15 characters.",
        )
        .args([
            Arg::new("person")
                .value_name("PERSON")
                .help("The username or email address of the administrator, if there are several"),
            Arg::new("password")
                .value_name("-")
                .help("Read the password from standard input"),
        ]),
        verb(
            "uninstall",
            "Removes Snowblocks from this machine and keeps its data.",
            "NAME setup uses the data again. The command NAME stays, because it also works \
                 with a Snowblocks elsewhere. The answer says how to remove it too.\n\n\
                 With --delete-data, a terminal asks for the address of this Snowblocks. \
                 Elsewhere, confirm it:\n  \
                 NAME server uninstall --delete-data --confirm crm.example.com",
        )
        .args([
            Arg::new("delete-data")
                .long("delete-data")
                .action(ArgAction::SetTrue)
                .help("Also delete every account, workspace and block. Nobody can undo that"),
            Arg::new("yes")
                .long("yes")
                .short('y')
                .action(ArgAction::SetTrue)
                .conflicts_with("delete-data")
                .help("Do it without asking"),
        ]),
    ]
}

/// What such a command works with.
struct Server<'a> {
    system: &'a dyn System,
    plan: Plan,
    typed: &'a ArgMatches,
    call: &'a Call,
    /// Whether there is somebody to ask.
    asks: bool,
}

pub(crate) async fn run(
    program: &dyn Program,
    (name, typed): (String, &ArgMatches),
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let verb = name.split_once(' ').map_or("", |(_, verb)| verb);
    // One that goes on prints each thing as it comes.
    call.lines = verb.starts_with(UPDATER) || verb == "logs" && typed.get_flag("follow");
    if verb == "recover" {
        // Before anything else, because the words of a command are read by others.
        check_password_argument(typed, call)?;
    }
    let system = program.system()?;
    let system = &*system;
    let asks = someone_answers(call.json);
    let Some(plan) = set_up(system)? else {
        if verb == "uninstall" && typed.get_flag("delete-data") && has_data(system) {
            return remove(system, None, typed, call, asks);
        }
        return Err(not_set_up(system, &call.here));
    };
    if let Some(what) = verb.strip_prefix(UPDATER) {
        return update::serve(system, &plan, what.trim_start()).await;
    }
    // The services and settings belong to a version, so its own program looks after them.
    if let Ok(running) = Version::parse(env!("CARGO_PKG_VERSION")) {
        setup::hand_over(system, &running)?;
    }
    let server = Server {
        system,
        plan,
        typed,
        call,
        asks,
    };
    match verb {
        "status" => Ok(server.shown(&status(system, &server.plan).await)),
        "start" | "restart" => server.start(verb).await,
        "stop" => server.stop(),
        "update" => server.update().await,
        "logs" => server.logs(),
        "autostart" => server.autostart(),
        "setup-code" => server.setup_code().await,
        "recover" => server.recover(),
        "uninstall" => remove(system, Some(&server.plan), typed, call, asks),
        _ => Err(Problem::new("usage", "This command does nothing.", "")),
    }
}

/// Whether the server at this address belongs to this machine and is being updated. Everybody may
/// read that, also while the server does not answer.
pub(crate) fn is_updating(origin: &str) -> bool {
    let known = this_system().ok().and_then(|system| {
        let plan = set_up(&*system).ok()??;
        let update = last_update(&*system).ok()??;
        Some(update.closed && plan.own_address() == origin)
    });
    known.unwrap_or_default()
}

fn not_set_up(system: &dyn System, here: &Here) -> Problem {
    let mut next = "If you mean another machine, run this there. snowblocks setup installs \
                    Snowblocks on this one."
        .to_owned();
    if has_data(system) {
        next = format!(
            "The data of an earlier one is still in {}. snowblocks setup uses it again, and \
             snowblocks server uninstall --delete-data deletes it.",
            system.layout().data.display()
        );
    }
    Problem::new(
        "not_set_up",
        "Snowblocks is not set up on this machine.",
        next,
    )
    .with("next_command", here.elsewhere(setup::NAME).into())
}

fn words(words: &[&str]) -> Vec<String> {
    let all = std::iter::once(&NAME).chain(words);
    all.map(|word| (*word).to_owned()).collect()
}

const fn state(state: State) -> &'static str {
    match state {
        State::Runs => "runs",
        State::Starts => "starting",
        State::Stopped => "stopped",
        State::Fails => "failing",
        State::Missing => "missing",
    }
}

impl Server<'_> {
    /// Go on as an administrator with this command, which comes back as another process if it has
    /// to become one.
    fn rule(&self, command: &[&str]) -> Result<(), Problem> {
        let words = words(command);
        let administrator = Administrator::find(self.system);
        administrator.check(self.asks, ONLY_ADMINISTRATORS, &words)?;
        administrator.take_over(&words, self.call.json)
    }

    /// What is wrong, with the command that helps.
    fn wrong(&self, trouble: &Trouble) -> Problem {
        let problem = &trouble.problem;
        let problem = Problem::new(problem.error, &problem.message, &problem.next);
        let command = match trouble.way_out {
            // No command of ours starts another program.
            WayOut::Tailscale => return problem,
            WayOut::Start => "server start".to_owned(),
            WayOut::Setup => setup::NAME.to_owned(),
            WayOut::Update => "server update".to_owned(),
            WayOut::Wait => "server status".to_owned(),
            WayOut::Log(Who::Server) => "server logs".to_owned(),
            WayOut::Log(who) => format!("server logs {}", who.name()),
        };
        problem.with("next_command", self.call.here.elsewhere(&command).into())
    }

    fn shown(&self, status: &Status) -> Outcome {
        let service = |part: &Part| {
            json!({
                "name": part.who.name(),
                "state": state(part.state),
                "starts_with_machine": part.starts_by_itself,
            })
        };
        let services: Vec<_> = status.parts.iter().map(service).collect();
        let answer = json!({
            "address": self.plan.address(),
            "connect": setup::connects(&self.plan),
            "version": status.version.as_ref().map(ToString::to_string),
            "reachable": status.reachable,
            "has_account": status.has_account,
            "starts_with_machine": starts_by_itself(self.system, &self.plan),
            "services": services,
        });
        let Some(trouble) = &status.trouble else {
            let mut answer = answer;
            if status.has_account == Some(false) {
                answer["next"] = "Nobody has an account yet. This gives the link for the first \
                                  one."
                    .into();
                answer["next_command"] = self.call.here.elsewhere("server setup-code").into();
            }
            return Outcome::Done(answer);
        };
        let mut problem = self.wrong(trouble);
        for (name, value) in answer.as_object().into_iter().flatten() {
            problem = problem.with(name, value.clone());
        }
        Outcome::Wrong(problem)
    }

    async fn start(&self, verb: &str) -> Result<Outcome, Problem> {
        self.rule(&[verb])?;
        if !self.call.json {
            output::going_on("Starting Snowblocks");
        }
        let started = start(self.system, &self.plan, verb == "restart").await;
        if !self.call.json {
            output::went_on();
        }
        Ok(started.map_or_else(
            |problem| Outcome::Wrong(problem.into()),
            |status| self.shown(&status),
        ))
    }

    fn stop(&self) -> Result<Outcome, Problem> {
        self.rule(&["stop"])?;
        Ok(match stop(self.system, &self.plan) {
            Ok(()) => Outcome::Done(json!({
                "stopped": true,
                "starts_with_machine": starts_by_itself(self.system, &self.plan),
            })),
            Err(problem) => Outcome::Wrong(problem.into()),
        })
    }

    fn logs(&self) -> Result<Outcome, Problem> {
        let name = self.typed.get_one::<String>("service");
        let name = name.map_or(Who::Server.name(), String::as_str);
        let who = ALL.into_iter().find(|who| who.name() == name);
        let who = who.unwrap_or(Who::Server);
        if who == Who::Web && !matches!(self.plan.connect, Connect::Direct { .. }) {
            return Err(Problem::new(
                "no_such_service",
                "Snowblocks has no web server of its own on this machine.",
                "People connect in another way here. If that is through a proxy, look at its log.",
            ));
        }
        let lines = self.typed.get_one::<u32>("lines").copied().unwrap_or(50);
        let follow = self.typed.get_flag("follow");
        let count = lines.to_string();
        let mut command = vec!["logs", name, "--lines", &count];
        command.extend(follow.then_some("--follow"));
        self.rule(&command)?;

        let failed = |why: String| {
            Problem::new(
                "no_log",
                format!("The log cannot be read: {why}."),
                "Look at it with the tools of the system.",
            )
        };
        let mut log = self.system.log(who, lines, follow);
        if !follow {
            let output = log.output().map_err(|error| failed(error.to_string()))?;
            if !output.status.success() {
                return Err(failed(output.status.to_string()));
            }
            let text = String::from_utf8_lossy(&output.stdout);
            let lines: Vec<_> = text.lines().collect();
            return Ok(Outcome::Done(json!({ "service": name, "lines": lines })));
        }
        log.stdin(Stdio::null()).stdout(Stdio::piped());
        let mut log = log.spawn().map_err(|error| failed(error.to_string()))?;
        let mut count = 0;
        for line in log
            .stdout
            .take()
            .into_iter()
            .flat_map(|log| BufReader::new(log).split(b'\n'))
        {
            let Ok(line) = line else { break };
            // Whoever read this has gone.
            if output::log_line(&String::from_utf8_lossy(&line), self.call).is_err() {
                break;
            }
            count += 1;
        }
        let _ = log.kill();
        let _ = log.wait();
        Ok(Outcome::Done(
            json!({ "service": name, "ended": true, "count": count }),
        ))
    }

    fn autostart(&self) -> Result<Outcome, Problem> {
        let runs = |who| self.system.state(who) == State::Runs;
        if let Some(wanted) = self.typed.get_one::<String>("wanted") {
            self.rule(&["autostart", wanted])?;
            if let Err(problem) = let_start(self.system, &self.plan, wanted == "on") {
                return Ok(Outcome::Wrong(problem.into()));
            }
        }
        Ok(Outcome::Done(json!({
            "starts_with_machine": starts_by_itself(self.system, &self.plan),
            "runs": runs(Who::Server) && runs(Who::Database),
        })))
    }

    async fn setup_code(&self) -> Result<Outcome, Problem> {
        self.rule(&["setup-code"])?;
        let status = status(self.system, &self.plan).await;
        if status.has_account == Some(true) {
            return Err(closed(&self.call.here));
        }
        if let (None, Some(trouble)) = (status.has_account, &status.trouble) {
            return Err(self.wrong(trouble));
        }
        // Somebody can create the account in this moment.
        let link = link(self.system, &self.plan).await?;
        let link = link.ok_or_else(|| closed(&self.call.here))?;
        let mut answer = json!({
            "address": self.plan.address(),
            "connect": setup::connects(&self.plan),
            "port": self.plan.port,
        });
        setup::give_link(&mut answer, &link);
        Ok(Outcome::Done(answer))
    }

    fn recover(&self) -> Result<Outcome, Problem> {
        let (person, reads) = whom(self.typed);
        if !reads && !self.asks {
            return Err(no_password(person, self.call));
        }
        let mut command = vec!["recover"];
        command.extend(person);
        command.extend(reads.then_some(INPUT));
        self.rule(&command)?;
        if self.system.state(Who::Database) != State::Runs {
            return Err(Problem::new(
                "stopped",
                "The database of Snowblocks does not run, so nobody can be let in again.",
                "Start it, then run this again.",
            )
            .with(
                "next_command",
                self.call.here.elsewhere("server start").into(),
            ));
        }
        let all = administrators(self.system, &self.plan)?;
        let person = self.choose(person, &all)?;
        let password = if reads {
            let text = input().map_err(|message| {
                Problem::new("no_input", message, "Write it to standard input as text.")
            })?;
            if text.trim().is_empty() || text.contains('\n') {
                return Err(Problem::new(
                    "no_input",
                    "Standard input is not one password, so nothing was changed.",
                    "Write the new password to it, on one line.",
                ));
            }
            text
        } else {
            new_password(person)?
        };
        recover(self.system, &self.plan, person, &password)?;
        Ok(Outcome::Done(json!({
            "username": person.username,
            "changed": "password",
            "sessions": "ended",
            "address": self.plan.address(),
            "next": "Every place where they were signed in has to sign in again, also this \
                     terminal if it was theirs.",
            "next_command": self.call.here.elsewhere(&format!("login {}", self.plan.address())),
        })))
    }

    /// The administrator who is meant. One name is enough if there is only one.
    fn choose<'a>(&self, typed: Option<&str>, all: &'a [Person]) -> Result<&'a Person, Problem> {
        let names: Vec<_> = all.iter().map(|one| one.username.as_str()).collect();
        let choices: Vec<_> = names.iter().map(|name| json!({ "name": name })).collect();
        if let Some(typed) = typed {
            return all.iter().find(|one| one.is(typed)).ok_or_else(|| {
                Problem::new(
                    "not_an_administrator",
                    format!("No administrator of this Snowblocks is called {typed}."),
                    "Choose one of these. They can help everybody else, with snowblocks admin link.",
                )
                .with("choices", choices.into())
            });
        }
        match all {
            [] => Err(Problem::new(
                "no_account_yet",
                "Nobody has an account at this Snowblocks yet.",
                "Get a link for the first one.",
            )
            .with(
                "next_command",
                self.call.here.elsewhere("server setup-code").into(),
            )),
            [one] => Ok(one),
            _ if self.asks => {
                let chosen = select("Who cannot sign in any more?", &names, 0);
                let chosen = chosen.and_then(|at| all.get(at));
                chosen.ok_or_else(setup::stopped)
            }
            _ => Err(Problem::new(
                "unclear_person",
                "This Snowblocks has several administrators, so nothing was changed.",
                "Say which one, by the username.",
            )
            .with("choices", choices.into())),
        }
    }
}

fn closed(here: &Here) -> Problem {
    Problem::new(
        "already_claimed",
        "This Snowblocks has its first account, so there is no link for one.",
        "Sign in with it. If the password is lost, set a new one.",
    )
    .with("next_command", here.elsewhere("server recover").into())
}

/// Who was named, and whether the password comes from standard input.
fn whom(typed: &ArgMatches) -> (Option<&str>, bool) {
    let text = |name| typed.get_one::<String>(name).map(String::as_str);
    match (text("person"), text("password")) {
        (Some(INPUT), None) => (None, true),
        (person, password) => (person, password.is_some()),
    }
}

fn check_password_argument(typed: &ArgMatches, call: &Call) -> Result<(), Problem> {
    let (person, _) = whom(typed);
    match typed.get_one::<String>("password").map(String::as_str) {
        None | Some(INPUT) => Ok(()),
        Some(_) => {
            let mut problem = no_password(person, call);
            "The password does not belong in the command, which others can read."
                .clone_into(&mut problem.message);
            Err(problem)
        }
    }
}

fn no_password(person: Option<&str>, call: &Call) -> Problem {
    let person = person.map(|person| format!("{} ", crate::app::quoted(person)));
    let example = format!("server recover {}- < FILE", person.unwrap_or_default());
    Problem::new(
        "no_input",
        "The new password is missing, and nobody can be asked for it here.",
        "Write it to standard input and add a dash.",
    )
    .with("next_command", call.here.elsewhere(&example).into())
}

fn new_password(person: &Person) -> Result<String, Problem> {
    let unseen = Unseen::start().map_err(|error| {
        Problem::new(
            "no_input",
            format!("This terminal cannot hide what you type: {error}."),
            "Write the password to standard input and add a dash.",
        )
    })?;
    let first = format!(
        "This gives {} a new password and signs them out everywhere.",
        person.username
    );
    output::ask(&Text::default().line(&first));
    let new = unseen.ask("new password", " of at least 15 characters")?;
    if unseen.ask("new password", " once more")? == new {
        return Ok(new);
    }
    Err(Problem::new(
        "passwords_differ",
        "The new password was not the same both times, so nothing was changed.",
        "Run it again.",
    ))
}

/// `uninstall`, also for the data of a server that is gone already.
fn remove(
    system: &dyn System,
    plan: Option<&Plan>,
    typed: &ArgMatches,
    call: &Call,
    asks: bool,
) -> Result<Outcome, Problem> {
    let here = &call.here;
    let folder = system.layout().data.display().to_string();
    let deletes = typed.get_flag("delete-data");
    let command = if deletes {
        &["uninstall", "--delete-data"][..]
    } else {
        &["uninstall"]
    };
    let mut command = words(command);
    let administrator = Administrator::find(system);
    // As it was typed, so that whoever repeats it with sudo is asked the same.
    let mut repeated = command.clone();
    let confirmed = typed.get_one::<String>("confirm");
    if let Some(name) = confirmed {
        repeated.extend(["--confirm".to_owned(), name.clone()]);
    }
    if typed.get_flag("yes") {
        repeated.push("--yes".to_owned());
    }
    administrator.check(asks, ONLY_ADMINISTRATORS, &repeated)?;
    if deletes {
        // The address says which one it is, to whoever is on the wrong machine.
        let name = plan.map_or_else(
            || folder.clone(),
            |plan| {
                let address = plan.address();
                let name = address.split_once("://").map(|(_, name)| name.to_owned());
                name.unwrap_or(address)
            },
        );
        let happens = plan.map_or_else(
            || {
                format!(
                    "This deletes the data of an earlier Snowblocks in {folder}, with every \
                     account, workspace and block. Nobody can undo it."
                )
            },
            |plan| {
                format!(
                    "This removes the Snowblocks at {} from this machine and deletes its data, \
                     with every account, workspace and block. Nobody can undo it.",
                    plan.address()
                )
            },
        );
        let risk = Risk {
            happens,
            name: &name,
            command: &command.join(" "),
            what: &[],
        };
        let given = confirmed.map(String::as_str);
        confirm(&risk, given, asks, None, |command| here.elsewhere(command))?;
        command.extend(["--confirm".to_owned(), name]);
    } else {
        if !typed.get_flag("yes") {
            let mut intends = Text::default().line(&format!(
                "This stops Snowblocks and removes its programs, services and settings from this \
                 machine. Its data stays in {folder}, where snowblocks setup finds it again. To \
                 delete it too, use --delete-data."
            ));
            if matches!(administrator, Administrator::WithPassword) {
                intends = intends.and("Your password is needed once.");
            }
            agree(&intends, asks, here)?;
        }
        command.push("--yes".to_owned());
    }
    administrator.take_over(&command, call.json)?;
    let removes_it = crate::update::removes_it();
    // What this process stands in can be among what goes.
    let _ = std::env::set_current_dir("/");
    let left = match uninstall(system, deletes) {
        Ok(left) => left,
        Err(problem) if problem.begun => return Ok(Outcome::Wrong(problem.into())),
        Err(problem) => return Err(problem.into()),
    };
    let others: Vec<_> = left
        .others
        .iter()
        .map(|path| path.display().to_string())
        .collect();
    let mut answer = json!({
        "removed": true,
        "data": if left.data { "kept" } else { "none" },
        "folder": folder,
        "left": others,
        "left_route": left.route,
    });
    if let Some(command) = removes_it {
        answer["next"] = format!(
            "The command snowblocks is still here, because it also works with a Snowblocks \
             elsewhere. If you are signed in at another one, end that first with snowblocks \
             logout ADDRESS. To remove the command too, run {command}"
        )
        .into();
    }
    Ok(Outcome::Done(answer))
}

fn agree(intends: &Text, asks: bool, here: &Here) -> Result<(), Problem> {
    if asks {
        output::ask(intends);
        return match agrees("Continue?") {
            Some(true) => Ok(()),
            _ => Err(setup::stopped()),
        };
    }
    let next = format!("{} To go ahead, add --yes.", intends.words());
    let command = here.elsewhere("server uninstall --yes");
    Err(Problem::new(
        "not_confirmed",
        "Nothing was changed, because nobody confirmed it.",
        next,
    )
    .with("next_command", command.into()))
}

/// How the answer of one of these commands looks.
pub(crate) fn text(command: &str) -> Option<fn(&Value, &Here) -> Text> {
    let (NAME, verb) = command.split_once(' ')? else {
        return None;
    };
    Some(match verb {
        "status" | "start" | "restart" => runs,
        "stop" => stopped,
        "update" => update::text,
        "logs" => logged,
        "autostart" => autostarts,
        "setup-code" => |answer, _| {
            let link = answer["link"].as_str().unwrap_or_default();
            setup::open_link(Text::default(), link, answer)
        },
        "recover" => recovered,
        "uninstall" => removed,
        _ => return None,
    })
}

/// Each service and how it is, also in a failure.
pub(crate) fn rows(services: &[Value]) -> Vec<Row> {
    let said = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    let row = |one: &Value| Row::new(&said(&one["name"]), &said(&one["state"]));
    services.iter().map(row).collect()
}

fn said<'a>(answer: &'a Value, field: &str) -> &'a str {
    answer[field].as_str().unwrap_or_default()
}

fn starts(answer: &Value) -> &'static str {
    match answer["starts_with_machine"].as_bool() {
        Some(true) => "It starts with this machine.",
        Some(false) => "It does not start with this machine.",
        None => "Only a part of it starts with this machine.",
    }
}

fn runs(answer: &Value, here: &Here) -> Text {
    let address = said(answer, "address");
    let version = said(answer, "version");
    let services = answer["services"].as_array();
    let mut text = Text::done(&format!("Snowblocks {version} runs at {address}"))
        .rows(&rows(services.map_or(&[], Vec::as_slice)))
        .line(starts(answer));
    if answer["reachable"] == false {
        let through = if answer["connect"] == "tailscale" {
            "Tailscale"
        } else {
            "your proxy"
        };
        text = text.line(&format!(
            "This machine cannot open {address} itself. If others can, all is well. Otherwise \
             look at {through}."
        ));
    }
    if answer["has_account"] == false {
        return text
            .line("Nobody has an account yet.")
            .next(&here.elsewhere("server setup-code"));
    }
    if answer["starts_with_machine"] != true {
        return text.next(&here.elsewhere("server autostart on"));
    }
    text
}

fn stopped(answer: &Value, here: &Here) -> Text {
    let text = Text::done("Snowblocks is stopped. Its data stays as it is.");
    let text = match answer["starts_with_machine"].as_bool() {
        Some(false) => text.line("It stays so when this machine starts again."),
        _ => text.line("It starts again with this machine."),
    };
    text.next(&here.elsewhere("server start"))
}

fn logged(answer: &Value, _: &Here) -> Text {
    if answer["ended"] == true {
        return Text::default();
    }
    let lines = answer["lines"].as_array().into_iter().flatten();
    let mut lines = lines.filter_map(Value::as_str).peekable();
    if lines.peek().is_none() {
        return Text::default().line("Nothing is in this log.");
    }
    Text::default().lines(lines)
}

fn autostarts(answer: &Value, here: &Here) -> Text {
    let text = Text::done(starts(answer));
    match (&answer["starts_with_machine"], &answer["runs"]) {
        (Value::Bool(true), Value::Bool(false)) => text
            .line("It does not run now.")
            .next(&here.elsewhere("server start")),
        (Value::Bool(false), Value::Bool(true)) => text.line("It runs until then."),
        _ => text,
    }
}

fn recovered(answer: &Value, here: &Here) -> Text {
    let name = said(answer, "username");
    Text::done(&format!("{name} has a new password."))
        .line("All of their sessions ended. Nobody else was changed.")
        .next(&here.elsewhere(&format!("login {}", said(answer, "address"))))
}

fn removed(answer: &Value, here: &Here) -> Text {
    let kept = answer["data"] == "kept";
    let mut text = Text::done(if kept {
        "Snowblocks is removed from this machine."
    } else {
        "Snowblocks and its data are removed from this machine."
    });
    let left = answer["left"].as_array().into_iter().flatten();
    let left: Vec<_> = left
        .filter_map(Value::as_str)
        .map(|one| Row::new(one, ""))
        .collect();
    if !left.is_empty() {
        text = text
            .line("These are not from Snowblocks, so they are still here:")
            .rows(&left);
    }
    if let Some(command) = answer["left_route"].as_str() {
        text = text
            .line("Tailscale did not answer, so it still leads here. Once it runs, this ends that:")
            .command(command);
    }
    if kept {
        let folder = said(answer, "folder");
        text = text
            .line(&format!("Its data is in {folder}. This uses it again:"))
            .command(&here.elsewhere(setup::NAME));
    }
    match answer["next"].as_str() {
        Some(next) => text.line(next),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown(command: &str, answer: &Value) -> String {
        let text = text(command).expect("a text");
        text(answer, &Here::named("snowblocks")).render(false)
    }

    #[test]
    fn it_says_when_something_is_different_from_what_setup_made() {
        let mut answer = json!({
            "address": "http://127.0.0.1:3001", "connect": "local", "version": "1.0.0",
            "reachable": true, "has_account": true, "starts_with_machine": false,
            "services": [
                { "name": "database", "state": "runs" },
                { "name": "snowblocks", "state": "runs" },
            ],
        });
        assert_eq!(
            shown("server status", &answer),
            "
  ✓ Snowblocks 1.0.0 runs at http://127.0.0.1:3001

  database    runs
  snowblocks  runs

  It does not start with this machine.

  Next: snowblocks server autostart on

"
        );
        answer["has_account"] = false.into();
        let text = shown("server status", &answer);
        assert!(text.contains("Nobody has an account yet."), "{text}");
        assert!(
            text.ends_with("  Next: snowblocks server setup-code\n\n"),
            "{text}"
        );
    }

    #[test]
    fn it_says_what_is_left_after_removing() {
        let folder = "/var/lib/snowblocks";
        let kept = json!({ "removed": true, "data": "kept", "folder": folder, "left": [] });
        assert_eq!(
            shown("server uninstall", &kept),
            "
  ✓ Snowblocks is removed from this machine.

  Its data is in /var/lib/snowblocks. This uses it again:

  snowblocks setup

"
        );
        let left = ["/opt/snowblocks/notes"];
        let all = json!({ "removed": true, "data": "none", "folder": folder, "left": left });
        assert_eq!(
            shown("server uninstall", &all),
            "
  ✓ Snowblocks and its data are removed from this machine.

  These are not from Snowblocks, so they are still here:

  /opt/snowblocks/notes

"
        );
    }

    #[test]
    fn stopping_says_what_the_next_start_of_the_machine_does() {
        let text = |starts: bool| shown("server stop", &json!({ "starts_with_machine": starts }));
        assert!(text(true).contains("It starts again with this machine."));
        assert!(text(false).contains("It stays so when this machine starts again."));
    }
}
