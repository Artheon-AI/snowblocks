//! `server`: looks after the Snowblocks that `setup` installed on this machine. Everything here is
//! done on the machine itself, without a sign-in, by whoever may change its system. The work is
//! done by the crate `snowblocks-setup`, which never talks to anybody.
use std::io::{BufRead, BufReader};
use std::process::Stdio;

use clap::{Arg, ArgAction, ArgMatches, Command, value_parser};
use serde_json::{Value, json};
use snowblocks_setup::{
    Connect, Part, Plan, State, Status, System, Trouble, UPDATER, Version, WayOut, Who, has_data,
    last_update, let_start, link, set_up, start, starts_by_itself, status, stop, this_system,
};

use crate::administrator::Administrator;
use crate::app::Call;
use crate::ask::someone_answers;
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::program::Program;
use crate::setup;
use crate::text::{Row, Text};

mod recover;
mod uninstall;
mod update;

use self::recover::{check_password_argument, recovered};
use self::uninstall::{remove, removed};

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
                "go-on-without-files",
                "Uses a replacement folder after the files of this instance were lost.",
                "Check the mount and backups first. It says how many files are missing, then asks. \
                 In a script confirm with NAME server go-on-without-files --confirm go-on.",
            ),
            verb(
                "setup-code",
                "Gives a new link for the first account, as long as there is none.",
                "It works once, for 30 minutes. The link from before stops working.",
            ),
        ])
        .subcommand(update::command(name))
        .subcommand(recover::command(name))
        .subcommand(uninstall::command(name))
        .subcommand(update::updater())
}

fn one(name: &str, verb: &'static str, about: &'static str, help: &str) -> Command {
    let command = Command::new(verb).about(about);
    command.after_help(help.replace("NAME", name))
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
        "go-on-without-files" => {
            let confirmation = typed.get_one::<String>("confirm");
            if confirmation.is_some_and(|word| word != "go-on") {
                return Err(Problem::new(
                    "not_confirmed",
                    "Nothing was changed.",
                    "Use --confirm go-on to accept this folder.",
                ));
            }
            let mut args = vec![verb];
            if confirmation.is_some() {
                args.extend(["--confirm", "go-on"]);
            }
            server.rule(&args)?;
            let message = snowblocks_setup::go_on_without_files(
                system,
                &server.plan,
                asks,
                confirmation.is_some(),
            )?;
            Ok(Outcome::Done(json!({"message":message})))
        }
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
            if let Some(why) = &status.files {
                answer["files"] = why.as_str().into();
                let advice = match why.as_str() {
                    "full" => "This server has no room for more files. Free space on the disk.",
                    "read_only" => {
                        "The folder of files is read only. Give Snowblocks write access."
                    }
                    "missing" => {
                        "The folder of files is missing or inaccessible. Check the mount and permissions."
                    }
                    "foreign" => {
                        "The folder of files belongs to another instance. Restore the right folder."
                    }
                    "empty" => {
                        "The folder of files is empty. Check the mount or restore the folder."
                    }
                    _ => "The folder of files has no readable mark. Restore the right folder.",
                };
                let path = self.system.layout().files();
                let mut warning = format!("{advice} Check {}.", path.display());
                if !matches!(why.as_str(), "full" | "read_only") {
                    warning.push_str(
                        " If the files are lost, see snowblocks server go-on-without-files --help.",
                    );
                }
                answer["file_warning"] = warning.into();
            }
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
}

fn closed(here: &Here) -> Problem {
    Problem::new(
        "already_claimed",
        "This Snowblocks has its first account, so there is no link for one.",
        "Sign in with it. If the password is lost, set a new one.",
    )
    .with("next_command", here.elsewhere("server recover").into())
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
        "go-on-without-files" => |answer, _| Text::done(said(answer, "message")),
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
    if let Some(warning) = answer["file_warning"].as_str() {
        text = text.line(warning);
    }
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
    fn stopping_says_what_the_next_start_of_the_machine_does() {
        let text = |starts: bool| shown("server stop", &json!({ "starts_with_machine": starts }));
        assert!(text(true).contains("It starts again with this machine."));
        assert!(text(false).contains("It stays so when this machine starts again."));
    }
}
