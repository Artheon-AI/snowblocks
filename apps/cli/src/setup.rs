//! `setup`: makes this machine a server with Snowblocks.
//!
//! It looks first, asks how people will connect, says what it will do, and only then becomes an
//! administrator: it runs itself again with sudo and every answer as an option. The work is done
//! by the crate `snowblocks-setup`, which never talks to anybody.
use std::fs;
use std::net::Ipv4Addr;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command as Process, Stdio};

use clap::{Arg, ArgAction, ArgMatches, Command, value_parser};
use serde_json::{Value, json};
use snowblocks_setup::{
    ADDRESS_SERVICE, Connect, DEFAULT_PORT, Done, Found, LINK_WORKS_FOR, Plan, Step, System,
    Version, ask_for_address, check_ports, install, is_public, look,
};

use crate::app::{Call, quoted};
use crate::ask::{agrees, someone_answers};
use crate::outcome::{Outcome, Problem};
use crate::output::{self, Here};
use crate::program::Program;
use crate::select::select;
use crate::text::Text;

pub(crate) const NAME: &str = "setup";

const QUESTION: &str = "How will people connect to this Snowblocks?";
const DIRECT: &str = "Directly to this server";
const LOCAL: &str = "Only from this machine";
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
             Run it again at any time: it goes on where it was stopped, repairs what is broken, \
             keeps all data and never updates. As long as nobody has an account, it gives a new \
             link for the first one."
        ))
        .args([
            Arg::new("connect")
                .long("connect")
                .value_name("HOW")
                .value_parser(["direct", "local"])
                .help(
                    "How people connect: direct is straight to this server over the internet, and \
                     local is only from this machine",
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

impl From<snowblocks_setup::Problem> for Problem {
    fn from(problem: snowblocks_setup::Problem) -> Self {
        Self::new(problem.error, problem.message, problem.next)
    }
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
    let found = look(system, &running).await?;
    // Each version knows how to set up itself, and setup never updates.
    let other = found.version.as_ref();
    if let Some(installed) = other.filter(|version| **version != running && !is_installed(system)) {
        return Err(use_installed(system, installed));
    }
    let asks = someone_answers(call.json);
    let connect = connect(typed, &found, asks, &call.here).await?;
    let before = found.plan.as_ref();
    let port = typed.get_one::<u16>("port").copied();
    let port = port.or(before.map(|before| before.port));
    let plan = Plan {
        connect,
        port: port.unwrap_or(DEFAULT_PORT),
    };
    check_ports(system, &plan, before)?;

    let administrator = Administrator::find();
    if matches!(administrator, Administrator::Nobody)
        || matches!(administrator, Administrator::WithPassword) && !asks
    {
        let next = "Run it as root, or with sudo as somebody who may use it.";
        let message = "Setup installs services, which only an administrator of this machine can.";
        // By its place, because sudo looks for programs elsewhere.
        let own = std::env::current_exe().unwrap_or_else(|_| "snowblocks".into());
        let options: Vec<_> = options(&plan).iter().map(|word| quoted(word)).collect();
        let own = quoted(&own.display().to_string());
        let command = format!("sudo {own} {NAME} {}", options.join(" "));
        return Err(
            Problem::new("needs_administrator", message, next).with("next_command", command.into())
        );
    }
    if !typed.get_flag("yes") {
        let intends = intends(&found, &plan, &administrator);
        agree(&intends, asks, &call.here, &plan)?;
    }
    if !matches!(administrator, Administrator::Already) {
        return Err(administrator.run(&plan, call.json));
    }
    let said = Said { quiet: call.json };
    said.starts(&found, &plan);
    let mut step = |step| said.done(&step, &plan);
    let done = install(system, &plan, found.release.as_ref(), &mut step).await;
    said.ends();
    Ok(match done {
        Ok(done) => Outcome::Done(answer(&plan, &done)),
        Err(problem) if problem.begun => Outcome::Wrong(problem.into()),
        Err(problem) => Outcome::NotRun(problem.into()),
    })
}

/// Whether this is the program of the installation, which would hand over to itself forever.
fn is_installed(system: &dyn System) -> bool {
    let whole = |path: std::io::Result<PathBuf>| path.and_then(fs::canonicalize).ok();
    let own = whole(Ok(system.layout().program("bin/snowblocks")));
    own.is_some() && own == whole(std::env::current_exe())
}

/// Only comes back if that program does not start.
fn use_installed(system: &dyn System, installed: &Version) -> Problem {
    let own = system.layout().program("bin/snowblocks");
    let error = Process::new(&own).args(std::env::args_os().skip(1)).exec();
    Problem::new(
        "other_version",
        format!(
            "Snowblocks {installed} is set up here, and its own program does not start: {error}."
        ),
        format!("Run setup with it: {}", own.display()),
    )
}

/// How people connect: what someone typed, or said before, or says now.
async fn connect(
    typed: &ArgMatches,
    found: &Found,
    asks: bool,
    here: &Here,
) -> Result<Connect, Problem> {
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
        return Ok(Connect::Proxy {
            address: address.to_owned(),
        });
    }
    let ip = typed.get_one::<Ipv4Addr>("ip").copied();
    let before = found.plan.as_ref().map(|plan| &plan.connect);
    let direct = match typed.get_one::<String>("connect").map(String::as_str) {
        Some(how) => how == "direct",
        None if ip.is_some() => true,
        None => match before {
            Some(Connect::Direct { .. }) => true,
            Some(before) => return Ok(before.clone()),
            None if asks => match select(QUESTION, &[DIRECT, LOCAL]) {
                Some(chosen) => chosen == 0,
                None => return Err(stopped()),
            },
            None => return Err(no_answer(here)),
        },
    };
    if !direct {
        return if ip.is_some() {
            Err(Problem::new(
                "usage",
                "Nobody else connects with --connect local, so --ip has no meaning.",
                "Leave out one of them.",
            ))
        } else {
            Ok(Connect::Local)
        };
    }
    let known = match before {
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

fn stopped() -> Problem {
    Problem::new(
        "not_confirmed",
        "Nothing was changed.",
        "Run it again when you are ready.",
    )
}

/// Nobody can be asked here.
fn no_answer(here: &Here) -> Problem {
    let example = here.elsewhere("setup --connect direct --yes");
    Problem::new(
        "missing_option",
        "Nothing was changed, because it is not clear how people will connect.",
        "Say it with one of these options.",
    )
    .with(
        "choices",
        json!([
            { "name": "--connect direct", "about": DIRECT },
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
fn intends(found: &Found, plan: &Plan, administrator: &Administrator) -> Text {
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
        Connect::Proxy { address } => vec!["--proxy".into(), address.clone()],
    };
    if plan.port != DEFAULT_PORT {
        words.extend(["--port".into(), plan.port.to_string()]);
    }
    words.push("--yes".into());
    words
}

/// How this program gets to change the system.
enum Administrator {
    Already,
    WithoutPassword,
    WithPassword,
    /// There is no sudo.
    Nobody,
}

impl Administrator {
    fn find() -> Self {
        if rustix::process::geteuid().is_root() {
            return Self::Already;
        }
        let mut asks = Process::new("sudo");
        asks.args(["-n", "true"]);
        asks.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        match asks.status() {
            Ok(status) if status.success() => Self::WithoutPassword,
            Ok(_) => Self::WithPassword,
            Err(_) => Self::Nobody,
        }
    }

    /// Become this program as an administrator. Only comes back if that does not work.
    fn run(&self, plan: &Plan, json: bool) -> Problem {
        let failed = |error: std::io::Error| {
            Problem::new(
                "needs_administrator",
                format!("Setup could not become an administrator: {error}."),
                "Run it as root.",
            )
        };
        let own = match std::env::current_exe() {
            Ok(own) => own,
            Err(error) => return failed(error),
        };
        let mut sudo = Process::new("sudo");
        if matches!(self, Self::WithoutPassword) {
            sudo.arg("-n");
        }
        sudo.arg("env");
        // sudo forgets them.
        for name in ["SNOWBLOCKS_RELEASES", "NO_COLOR"] {
            if let Ok(value) = std::env::var(name) {
                sudo.arg(format!("{name}={value}"));
            }
        }
        sudo.arg(own).arg(NAME).args(options(plan));
        if json {
            sudo.arg("--json");
        }
        failed(sudo.exec())
    }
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
            Step::Server | Step::Reachable(_) => "",
        }
    }
}

fn answer(plan: &Plan, done: &Done) -> Value {
    let mut answer = json!({
        "address": plan.address(),
        "connect": match plan.connect {
            Connect::Direct { .. } => "direct",
            Connect::Local => "local",
            Connect::Proxy { .. } => "proxy",
        },
        "version": done.version.to_string(),
        "reachable": done.reachable,
        "port": plan.port,
    });
    if let Connect::Proxy { .. } = plan.connect {
        answer["leads_to"] = plan.own_address().into();
        answer["guide"] = GUIDE.into();
    }
    if let Some(link) = &done.link {
        answer["link"] = link.as_str().into();
        answer["link_minutes"] = (LINK_WORKS_FOR.as_secs() / 60).into();
    }
    answer
}

pub(crate) fn is_set_up(answer: &Value, here: &Here) -> Text {
    let said = |field: &str| answer[field].as_str().unwrap_or_default();
    let (address, port) = (said("address"), &answer["port"]);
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
    let Some(link) = answer["link"].as_str() else {
        return text
            .line(&format!(
                "Snowblocks {} runs. It has its first account, so there is no link for one.",
                said("version")
            ))
            .next(&here.elsewhere(&format!("login {address}")));
    };
    text = text
        .line("Open this link to create the first account:")
        .address(link)
        .line(&format!(
            "It works once, for {} minutes.",
            answer["link_minutes"]
        ));
    if said("connect") == "local" {
        text = text
            .line("It opens only on this machine. If you came through SSH, run this on your own first, with the name of this one in place of SERVER:")
            .address(&format!("ssh -L {port}:127.0.0.1:{port} SERVER"));
    }
    text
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
            let text = intends(&found, &plan(Connect::Local), &administrator).words();
            assert!(!text.contains("web server"), "{text}");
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
        let direct = plan(Connect::Direct {
            address: Ipv4Addr::new(203, 0, 113, 24),
        });
        assert_eq!(
            line(&here, &direct),
            "snowblocks setup --connect direct --ip 203.0.113.24 --yes"
        );
    }
}
