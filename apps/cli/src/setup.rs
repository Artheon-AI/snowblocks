//! `setup`: makes this machine a server with Snowblocks.
//!
//! It looks first, asks how people will connect, says what it will do, and only then becomes an
//! administrator: it runs itself again with sudo and every answer as an option. The work is done
//! by the crate `snowblocks-setup`, which never talks to anybody.
use std::fs;
use std::net::Ipv4Addr;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::Command as Process;

use clap::{Arg, ArgAction, ArgMatches, Command, value_parser};
use serde_json::{Value, json};
use snowblocks_setup::{
    ADDRESS_SERVICE, Connect, DEFAULT_PORT, Done, Found, HTTPS, How, LINK_WORKS_FOR, Plan, Step,
    System, Version, ask_for_address, check_ports, install, is_public, look, suggested,
    tailscale_address,
};

use crate::administrator::Administrator;
use crate::app::{Call, quoted};
use crate::ask::{agrees, someone_answers};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::program::Program;
use crate::select::select;
use crate::text::Text;
use crate::update;

pub(crate) const NAME: &str = "setup";

const QUESTION: &str = "How will people connect to this Snowblocks?";
const DIRECT: &str = "Directly to this server";
const TAILSCALE: &str = "Through Tailscale";
const LOCAL: &str = "Only from this machine";
/// In the order in which they are asked.
const ANSWERS: [(How, &str); 3] = [
    (How::Direct, DIRECT),
    (How::Tailscale, TAILSCALE),
    (How::Local, LOCAL),
];
/// What setup says before, and a program at the end.
const AFTER_LOGIN: &str = "On a Mac, the Tailscale app starts only after somebody logs in. Until \
                           then, nobody reaches Snowblocks through it.";
/// What whoever has a proxy of their own reads.
const GUIDE: &str =
    "https://github.com/Artheon-AI/snowblocks/blob/main/docs/server.md#behind-your-own-proxy";

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Installs Snowblocks on this machine for you and others, or repairs it.")
        .after_help(format!(
            "It asks how people will connect, and changes nothing before you agree. Every answer \
             has an option, so that nothing asks where there is no terminal.\n\n\
             With --connect direct, a server that does not know its public address asks \
             {ADDRESS_SERVICE} for it, unless --ip names it. Let's Encrypt confirms the address.\n\n\
             With --connect tailscale, only devices in your Tailscale network reach it. Setup never \
             replaces what Tailscale serves already.\n\n\
             Run it again at any time: it goes on where it was stopped, repairs what is broken, \
             keeps all data and never updates. As long as nobody has an account, it gives a new \
             link for the first one."
        ))
        .args([
            Arg::new("connect")
                .long("connect")
                .value_name("HOW")
                .value_parser(["direct", "tailscale", "local"])
                .help(
                    "How people connect: direct is straight to this server over the internet, \
                     tailscale is from devices in your Tailscale network, and local is only from \
                     this machine",
                ),
            Arg::new("proxy")
                .long("proxy")
                .value_name("ADDRESS")
                .conflicts_with("connect")
                .help(
                    "People connect through a proxy of your own on this machine, which answers at \
                     this address, such as https://crm.example.com",
                ),
            Arg::new("ip")
                .long("ip")
                .value_name("IP")
                .value_parser(value_parser!(Ipv4Addr))
                .conflicts_with("proxy")
                .help("The public IPv4 address of this server, with --connect direct"),
            Arg::new("tailscale-port")
                .long("tailscale-port")
                .value_name("PORT")
                .value_parser(value_parser!(u16).range(1..))
                .conflicts_with_all(["proxy", "ip"])
                .help(format!(
                    "Where Tailscale answers, with --connect tailscale, if not at {HTTPS}"
                )),
            Arg::new("port")
                .long("port")
                .value_name("PORT")
                .value_parser(value_parser!(u16).range(1024..))
                .help(format!(
                    "Where Snowblocks listens on the machine itself, if not at {DEFAULT_PORT}"
                )),
            Arg::new("yes")
                .long("yes")
                .short('y')
                .action(ArgAction::SetTrue)
                .help("Do it without asking"),
        ])
}

pub(crate) async fn run(
    program: &dyn Program,
    typed: &ArgMatches,
    call: &Call,
) -> Result<Outcome, Problem> {
    let system = program.system()?;
    let system = &*system;
    let running = Version::parse(env!("CARGO_PKG_VERSION"));
    let running = running.map_err(|error| Problem::new("no_version", error.to_string(), ""))?;
    let found = look(system, &running).await.map_err(|problem| {
        let is_older = problem.error == "newer_version";
        let problem = Problem::from(problem);
        if is_older {
            return update::needed(problem, "run setup again");
        }
        problem
    })?;
    // Each version knows how to set up itself, and setup never updates.
    if found.version.is_some() {
        hand_over(system, &running)?;
    }
    let asks = someone_answers(call.json);
    let before = found.plan.as_ref();
    let port = typed.get_one::<u16>("port").copied();
    let port = port.or(before.map(|before| before.port));
    let port = port.unwrap_or(DEFAULT_PORT);
    let suggested = || suggested(system, &found, port);
    let connect = match how(typed, &found, asks, &call.here, suggested)? {
        Answer::Known(connect) => connect,
        Answer::How(How::Local) => Connect::Local,
        Answer::How(How::Direct) => direct(typed, &found).await?,
        Answer::How(How::Tailscale) => Connect::Tailscale {
            address: tailscale_address(system, tailscale_port(typed, before))?,
        },
    };
    let plan = Plan { connect, port };
    check_ports(system, &plan, before)?;

    let administrator = Administrator::find(system);
    let mut words = options(&plan);
    words.insert(0, NAME.to_owned());
    let why = "Setup installs services, which only an administrator of this machine can.";
    administrator.check(asks, why, &words)?;
    if !typed.get_flag("yes") {
        let waits = system.tailscale_is_an_app();
        let intends = intends(&found, &plan, &administrator, waits);
        agree(&intends, asks, &call.here, &plan)?;
    }
    administrator.take_over(&words, call.json)?;
    let said = Said { quiet: call.json };
    said.starts(&found, &plan);
    let mut step = |step| said.done(&step, &plan);
    let done = install(system, &plan, found.release.as_ref(), &mut step).await;
    said.ends();
    Ok(match done {
        Ok(done) => Outcome::Done(answer(&plan, &done, system.tailscale_is_an_app())),
        Err(problem) if problem.begun => Outcome::Wrong(problem.into()),
        Err(problem) => Outcome::NotRun(problem.into()),
    })
}

/// Let the program of the version that looks after this server do it, if this is another one.
/// Comes back only if this is the right one, or that one does not start.
pub(crate) fn hand_over(system: &dyn System, running: &Version) -> Result<(), Problem> {
    let (own, installed) = system.layout().looks_after();
    let Some(installed) = installed.filter(|installed| installed != running) else {
        return Ok(());
    };
    let whole = |path: std::io::Result<PathBuf>| path.and_then(fs::canonicalize).ok();
    let its = whole(Ok(own.clone()));
    // It would hand over to itself forever.
    if its.is_none() || its == whole(std::env::current_exe()) {
        return Ok(());
    }
    let error = Process::new(&own).args(std::env::args_os().skip(1)).exec();
    Err(Problem::new(
        "other_version",
        format!(
            "Snowblocks {installed} is set up here, and its own program does not start: {error}."
        ),
        format!("Run this with it: {}", own.display()),
    ))
}

/// How people connect.
enum Answer {
    /// With everything that belongs to it.
    Known(Connect),
    How(How),
}

/// What someone typed, or said before, or says now.
fn how(
    typed: &ArgMatches,
    found: &Found,
    asks: bool,
    here: &Here,
    suggested: impl Fn() -> How,
) -> Result<Answer, Problem> {
    if let Some(address) = typed.get_one::<String>("proxy") {
        let address = address.trim_end_matches('/');
        // Its own error is about the settings of a server.
        let Ok(address) = snowblocks_local::public_origin(address) else {
            return Err(Problem::new(
                "invalid_address",
                format!("People cannot open Snowblocks at {address}."),
                "Give the address that your proxy answers at: https:// and a name in small \
                 letters, without a path, such as https://crm.example.com.",
            ));
        };
        return Ok(Answer::Known(Connect::Proxy {
            address: address.to_owned(),
        }));
    }
    let (ip, port) = (typed.contains_id("ip"), typed.contains_id("tailscale-port"));
    let how = match typed.get_one::<String>("connect").map(String::as_str) {
        Some("direct") => How::Direct,
        Some("tailscale") => How::Tailscale,
        Some(_) => How::Local,
        None if ip => How::Direct,
        None if port => How::Tailscale,
        None => match found.plan.as_ref().map(|plan| &plan.connect) {
            Some(Connect::Direct { .. }) => How::Direct,
            // Its name can be another one by now.
            Some(Connect::Tailscale { .. }) => How::Tailscale,
            Some(before) => return Ok(Answer::Known(before.clone())),
            None if asks => {
                let first = suggested();
                let first = ANSWERS.iter().position(|(how, _)| *how == first);
                let chosen = select(
                    QUESTION,
                    &ANSWERS.map(|(_, words)| words),
                    first.unwrap_or_default(),
                );
                ANSWERS[chosen.ok_or_else(stopped)?].0
            }
            None => {
                let port = typed.get_one::<u16>("port").copied();
                return Err(no_answer(here, suggested(), port));
            }
        },
    };
    let unused = [
        (ip && how != How::Direct, "--ip", "direct"),
        (
            port && how != How::Tailscale,
            "--tailscale-port",
            "tailscale",
        ),
    ];
    if let Some((_, option, only)) = unused.iter().find(|(unused, ..)| *unused) {
        return Err(Problem::new(
            "usage",
            format!("{option} has a meaning only with --connect {only}."),
            "Leave out one of them.",
        ));
    }
    Ok(Answer::How(how))
}

/// Where Tailscale answers: what someone typed, or where it was before.
fn tailscale_port(typed: &ArgMatches, before: Option<&Plan>) -> u16 {
    let before = before.and_then(Plan::tailscale_port);
    let typed = typed.get_one::<u16>("tailscale-port").copied();
    typed.or(before).unwrap_or(HTTPS)
}

async fn direct(typed: &ArgMatches, found: &Found) -> Result<Connect, Problem> {
    let ip = typed.get_one::<Ipv4Addr>("ip").copied();
    let known = match found.plan.as_ref().map(|plan| &plan.connect) {
        Some(Connect::Direct { address }) => Some(*address),
        _ => found.public_address,
    };
    let address = if let Some(address) = ip.or(known) {
        address
    } else {
        // Before it happens, and also where a program reads the answer.
        crate::note("\n");
        output::note_text(&Text::default().line(&format!(
            "Asking {ADDRESS_SERVICE} for the public address of this server…"
        )));
        ask_for_address().await?
    };
    if !is_public(address) {
        return Err(Problem::new(
            "no_public_address",
            format!("Others cannot reach {address} over the internet."),
            "Name the public address of this server, which your provider shows beside it.",
        ));
    }
    Ok(Connect::Direct { address })
}

pub(crate) fn stopped() -> Problem {
    Problem::new(
        "not_confirmed",
        "Nothing was changed.",
        "Run it again when you are ready.",
    )
}

/// Nobody can be asked here.
fn no_answer(here: &Here, suggested: How, port: Option<u16>) -> Problem {
    let connect = match suggested {
        How::Direct => "direct",
        How::Tailscale => "tailscale",
        How::Local => "local",
    };
    let port = port.map_or(String::new(), |port| format!(" --port {port}"));
    // Without --yes, so that it says what will happen before anybody can reach this machine.
    let example = here.elsewhere(&format!("{NAME} --connect {connect}{port}"));
    Problem::new(
        "missing_option",
        "Nothing was changed, because it is not clear how people will connect.",
        "Say it with one of these options.",
    )
    .with(
        "choices",
        json!([
            { "name": "--connect direct", "about": DIRECT },
            { "name": "--connect tailscale", "about": TAILSCALE },
            { "name": "--connect local", "about": LOCAL },
            { "name": "--proxy ADDRESS", "about": "Through a proxy of your own on this machine" },
        ]),
    )
    .with("next_command", example.into())
}

/// Say what will happen, and go on only with whoever agrees.
fn agree(intends: &Text, asks: bool, here: &Here, plan: &Plan) -> Result<(), Problem> {
    if asks {
        output::ask(intends);
        return match agrees("Continue?") {
            Some(true) => Ok(()),
            _ => Err(stopped()),
        };
    }
    let next = format!("{} To go ahead, add --yes.", intends.words());
    let command = line(here, plan);
    Err(Problem::new(
        "not_confirmed",
        "Nothing was changed, because nobody confirmed it.",
        next,
    )
    .with("next_command", command.into()))
}

/// What will be done, in the words of the plan.
fn intends(
    found: &Found,
    plan: &Plan,
    administrator: &Administrator,
    tailscale_waits: bool,
) -> Text {
    let machine = match plan.connect {
        Connect::Direct { .. } => "server",
        _ => "machine",
    };
    let mut text = Text::default();
    let said = match (&found.version, &found.plan) {
        (Some(_), Some(before)) => {
            let at = before.address();
            let moves = if before == plan {
                String::new()
            } else {
                format!(" People will connect at {} from then on.", plan.address())
            };
            format!(
                "Snowblocks is set up on this {machine} already, at {at}. This checks it and \
                 repairs what is broken.{moves} All data stays."
            )
        }
        (_, before) => {
            if before.is_some() {
                text = text.line("Setup was started here before and did not finish. This goes on.");
            }
            if found.has_data {
                text =
                    text.line("There is a Snowblocks database here already. It is kept and used.");
            }
            let what = match plan.connect {
                Connect::Direct { .. } => "Snowblocks, its database and its web server",
                _ => "Snowblocks and its database",
            };
            format!(
                "This installs {what} as system services. They start by themselves when this \
                 {machine} starts."
            )
        }
    };
    text = text.line(&said);
    if matches!(administrator, Administrator::WithPassword) {
        text = text.and("Your password is needed once.");
    }
    if let Connect::Tailscale { address } = &plan.connect {
        text = text.line(&format!(
            "Tailscale will lead {address} to it. Only devices in your Tailscale network can open \
             that."
        ));
        if tailscale_waits {
            text = text.line(AFTER_LOGIN);
        }
    }
    text
}

/// The command that does this without a question.
fn line(here: &Here, plan: &Plan) -> String {
    let options: Vec<_> = options(plan).iter().map(|word| quoted(word)).collect();
    here.elsewhere(&format!("{NAME} {}", options.join(" ")))
}

fn options(plan: &Plan) -> Vec<String> {
    let mut words = match &plan.connect {
        Connect::Direct { address } => {
            vec![
                "--connect".into(),
                "direct".into(),
                "--ip".into(),
                address.to_string(),
            ]
        }
        Connect::Local => vec!["--connect".into(), "local".into()],
        Connect::Tailscale { .. } => {
            let mut words = vec!["--connect".into(), "tailscale".into()];
            if let Some(port) = plan.tailscale_port() {
                words.extend(["--tailscale-port".into(), port.to_string()]);
            }
            words
        }
        Connect::Proxy { address } => vec!["--proxy".into(), address.clone()],
    };
    // Setup takes what is left out from the server that is here, also when the plan is the usual.
    words.extend(["--port".into(), plan.port.to_string(), "--yes".into()]);
    words
}

/// Says each step to whoever watches. A program only gets the answer at the end.
struct Said {
    quiet: bool,
}

impl Said {
    fn starts(&self, found: &Found, plan: &Plan) {
        if self.quiet {
            return;
        }
        crate::note("\n");
        self.goes_on(if found.release.is_some() {
            "Downloading"
        } else {
            Self::after(&Step::Programs, plan)
        });
    }

    fn goes_on(&self, what: &str) {
        if !self.quiet && !what.is_empty() {
            output::going_on(what);
        }
    }

    fn ends(&self) {
        if !self.quiet {
            output::went_on();
        }
    }

    fn done(&self, step: &Step, plan: &Plan) {
        if self.quiet {
            return;
        }
        self.ends();
        let words = match step {
            Step::Programs => "Downloaded and checked",
            Step::Database => "Database ready",
            Step::Server => "Snowblocks is running",
            Step::Reachable(address) => &format!("Reachable at {address}"),
        };
        output::note_text(&Text::done(words));
        self.goes_on(Self::after(step, plan));
    }

    /// What goes on after this step.
    const fn after(step: &Step, plan: &Plan) -> &'static str {
        match step {
            Step::Programs => "Preparing the database",
            Step::Database => "Starting Snowblocks",
            Step::Server if matches!(plan.connect, Connect::Direct { .. }) => {
                "Waiting for Let's Encrypt to confirm the address, for up to 90 seconds"
            }
            Step::Server if matches!(plan.connect, Connect::Tailscale { .. }) => {
                "Waiting for Tailscale to answer"
            }
            Step::Server | Step::Reachable(_) => "",
        }
    }
}

fn answer(plan: &Plan, done: &Done, tailscale_waits: bool) -> Value {
    let mut answer = json!({
        "address": plan.address(),
        "connect": connects(plan),
        "version": done.version.to_string(),
        "reachable": done.reachable,
        "port": plan.port,
    });
    if let Connect::Proxy { .. } = plan.connect {
        answer["leads_to"] = plan.own_address().into();
        answer["guide"] = GUIDE.into();
    }
    if let Connect::Tailscale { .. } = plan.connect {
        answer["tailscale_starts_after_login"] = tailscale_waits.into();
    }
    if let Some(link) = &done.link {
        give_link(&mut answer, link);
    }
    answer
}

pub(crate) const fn connects(plan: &Plan) -> &'static str {
    match plan.connect {
        Connect::Direct { .. } => "direct",
        Connect::Local => "local",
        Connect::Tailscale { .. } => "tailscale",
        Connect::Proxy { .. } => "proxy",
    }
}

pub(crate) fn give_link(answer: &mut Value, link: &str) {
    answer["link"] = link.into();
    answer["link_minutes"] = (LINK_WORKS_FOR.as_secs() / 60).into();
    let first = if answer["connect"] == "proxy" {
        "First let the proxy lead the address to Snowblocks. "
    } else {
        ""
    };
    let place = match answer["connect"].as_str() {
        Some("local") => " It opens only on this machine.",
        Some("tailscale") => " It opens only on devices in your Tailscale network.",
        _ => "",
    };
    answer["next"] = format!(
        "{first}Give the link to the person who looks after this Snowblocks. They open it in a \
         browser and create the first account.{place} After that, snowblocks login {} signs this \
         terminal in.",
        answer["address"].as_str().unwrap_or_default(),
    )
    .into();
}

pub(crate) fn is_set_up(answer: &Value, here: &Here) -> Text {
    let said = |field: &str| answer[field].as_str().unwrap_or_default();
    let address = said("address");
    let mut text = Text::default();
    if said("connect") == "proxy" {
        text = text
            .line(&format!(
                "Your proxy has to lead {address} to this address on the same machine:"
            ))
            .address(said("leads_to"))
            .line(
                "It keeps the header Host, names the visitor in X-Forwarded-For, and waits at \
                 least 15 seconds for an answer. Examples for Caddy and nginx:",
            )
            .address(said("guide"));
    }
    if said("connect") == "tailscale" && answer["reachable"] == false {
        text = text.line(&format!(
            "This machine cannot open {address} itself yet. The first time can take a minute, and \
             some machines never reach their own name. Try it from another device in your Tailscale \
             network."
        ));
    }
    let Some(link) = answer["link"].as_str() else {
        return text
            .line(&format!(
                "Snowblocks {} runs. It has its first account, so there is no link for one.",
                said("version")
            ))
            .next(&here.elsewhere(&format!("login {address}")));
    };
    open_link(text, link, answer)
}

/// What to do with a link for the first account.
pub(crate) fn open_link(text: Text, link: &str, answer: &Value) -> Text {
    let text = text
        .line("Open this link to create the first account:")
        .address(link)
        .line(&format!(
            "It works once, for {} minutes.",
            answer["link_minutes"]
        ));
    if answer["connect"] == "tailscale" {
        return text.line("It opens only on devices in your Tailscale network.");
    }
    if answer["connect"] != "local" {
        return text;
    }
    let port = &answer["port"];
    text.line("It opens only on this machine. If you came through SSH, run this on your own first, with the name of this one in place of SERVER:")
        .address(&format!("ssh -L {port}:127.0.0.1:{port} SERVER"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const LINK: &str = "https://203.0.113.24/setup#0198f3a2-0000-7000-8000-000000000001.0123456789abcdef0123456789abcdef";

    fn plan(connect: Connect) -> Plan {
        Plan {
            connect,
            port: DEFAULT_PORT,
        }
    }

    fn found(plan: Option<Plan>, version: Option<&str>, has_data: bool) -> Found {
        Found {
            plan,
            version: version.map(|version| version.parse().unwrap()),
            has_data,
            public_address: None,
            release: None,
        }
    }

    #[test]
    fn it_says_what_it_will_do_before_the_password() {
        let direct = plan(Connect::Direct {
            address: Ipv4Addr::new(203, 0, 113, 24),
        });
        let text = intends(
            &found(None, None, false),
            &direct,
            &Administrator::WithPassword,
            false,
        );
        assert_eq!(
            text.render(false),
            "
  This installs Snowblocks, its database and its web server as system services.
  They start by themselves when this server starts.
  Your password is needed once.

"
        );
        let text = |found, administrator| {
            let text = intends(&found, &plan(Connect::Local), &administrator, true).words();
            assert!(!text.contains("web server"), "{text}");
            assert!(!text.contains("Tailscale"), "{text}");
            text
        };
        assert!(!text(found(None, None, false), Administrator::Already).contains("password"));
        // A database that is there is never a surprise.
        let kept = text(found(None, None, true), Administrator::Already);
        assert!(kept.contains("It is kept and used."), "{kept}");
        let again = text(
            found(Some(direct), Some("1.0.0"), true),
            Administrator::Already,
        );
        assert!(
            again.contains("already, at https://203.0.113.24."),
            "{again}"
        );
        assert!(
            again.contains("People will connect at http://127.0.0.1:3001"),
            "{again}"
        );
    }

    fn tailscale(port: &str) -> Plan {
        plan(Connect::Tailscale {
            address: format!("https://mini.fern-otter.ts.net{port}"),
        })
    }

    #[test]
    fn it_says_who_can_open_it_through_tailscale() {
        let text = |waits| {
            let found = found(None, None, false);
            intends(&found, &tailscale(""), &Administrator::WithPassword, waits).render(false)
        };
        assert_eq!(
            text(true),
            "
  This installs Snowblocks and its database as system services. They start by
  themselves when this machine starts.
  Your password is needed once.

  Tailscale will lead https://mini.fern-otter.ts.net to it. Only devices in your
  Tailscale network can open that.

  On a Mac, the Tailscale app starts only after somebody logs in. Until then,
  nobody reaches Snowblocks through it.

"
        );
        assert!(!text(false).contains("Mac"));
    }

    #[test]
    fn it_ends_with_the_link() {
        let answer = json!({
            "address": "https://203.0.113.24", "connect": "direct", "version": "1.0.0",
            "reachable": true, "port": 3001, "link": LINK, "link_minutes": 30,
        });
        assert_eq!(
            is_set_up(&answer, &Here::named("snowblocks")).render(false),
            format!(
                "
  Open this link to create the first account:

  {LINK}

  It works once, for 30 minutes.

"
            )
        );
    }

    #[test]
    fn whoever_is_asked_how_people_connect_keeps_their_port() {
        let here = Here::named("snowblocks");
        for (port, line) in [
            (None, "snowblocks setup --connect local"),
            (Some(3080), "snowblocks setup --connect local --port 3080"),
        ] {
            let answer = format!("{:?}", no_answer(&here, How::Local, port));
            assert!(answer.contains(&format!("\"{line}\"")), "{answer}");
        }
    }

    #[test]
    fn a_command_repeats_every_answer() {
        let here = Here::named("snowblocks");
        let proxy = Plan {
            connect: Connect::Proxy {
                address: "https://crm.example.com".to_owned(),
            },
            port: 3080,
        };
        assert_eq!(
            line(&here, &proxy),
            "snowblocks setup --proxy https://crm.example.com --port 3080 --yes"
        );
        // Also the usual ports, because setup takes one that is left out from the server that is here.
        for (port, option) in [("", "443"), (":8443", "8443")] {
            assert_eq!(
                line(&here, &tailscale(port)),
                format!(
                    "snowblocks setup --connect tailscale --tailscale-port {option} --port 3001 --yes"
                )
            );
        }
        let direct = plan(Connect::Direct {
            address: Ipv4Addr::new(203, 0, 113, 24),
        });
        assert_eq!(
            line(&here, &direct),
            "snowblocks setup --connect direct --ip 203.0.113.24 --port 3001 --yes"
        );
    }
}
