//! Looks after a server that `steps` installed: how it is, starting and stopping it, letting an
//! administrator in again, and removing it.
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use std::{fs, mem};

use serde::Deserialize;
use snowblocks_release::Version;
use tokio::time::{Instant, sleep};

use crate::copies::{tidy_failed, with_data};
use crate::files::{inside, remove};
use crate::plan::{Connect, Plan};
use crate::progress::Update;
use crate::reach::{Readiness, has_certificate, readiness, readiness_at};
use crate::steps::{
    PAUSE, STARTING, as_server, finish, log, needs_attention, not_reachable, only_one,
};
use crate::system::{State, System, Who};
use crate::update::{check_finished, last_update, put_back};
use crate::{Problem, tailscale};

/// For something that is mostly there at once, such as the end of a service that cannot start.
const MOMENT: Duration = Duration::from_secs(10);

/// One of the services.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part {
    pub who: Who,
    pub state: State,
    pub starts_by_itself: bool,
}

/// What helps against a problem.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WayOut {
    Start,
    Setup,
    /// Its log says more.
    Log(Who),
    /// Look again.
    Wait,
    /// Tailscale has to run and be signed in. The problem says how.
    Tailscale,
    /// Finish the update, or go back.
    Update,
}

#[derive(Debug)]
pub struct Trouble {
    pub problem: Problem,
    pub way_out: WayOut,
}

/// How the server is.
#[derive(Debug)]
pub struct Status {
    pub version: Option<Version>,
    /// In the order in which they start.
    pub parts: Vec<Part>,
    /// Whether somebody has the first account. None if nobody can tell.
    pub has_account: Option<bool>,
    /// A file problem does not prevent the rest of the instance from working.
    pub files: Option<String>,
    /// Whether the address of the plan answers when this machine opens it.
    pub reachable: bool,
    /// The first thing that is wrong.
    pub trouble: Option<Trouble>,
}

/// What this machine has a server for. None if it has none.
///
/// # Errors
/// Fails if somebody changed the settings, or another version wrote them.
pub fn set_up(system: &dyn System) -> Result<Option<Plan>, Problem> {
    Plan::read(&system.layout().record())
}

/// Whether data of a server is here, also when the server is gone.
pub fn has_data(system: &dyn System) -> bool {
    let layout = system.layout();
    layout.database().exists() || layout.files().exists() || layout.web().exists()
}

fn services(plan: &Plan) -> Vec<Who> {
    let direct = matches!(plan.connect, Connect::Direct { .. });
    let all = Who::ALL.into_iter();
    all.filter(|who| direct || *who != Who::Web).collect()
}

/// Look at everything, and change nothing. Anybody may.
pub async fn status(system: &dyn System, plan: &Plan) -> Status {
    let part = |who| Part {
        who,
        state: system.state(who),
        starts_by_itself: system.starts_by_itself(who),
    };
    let parts: Vec<_> = services(plan).into_iter().map(part).collect();
    let answer = readiness(&plan.own_address()).await;
    let has_account = answer.as_ref().and_then(Readiness::has_account);
    let files = answer.as_ref().and_then(|a| a.files.clone());
    let answer = answer.map(|answer| answer.status);
    let mut trouble = updating(system).or_else(|| trouble(system, &parts, answer.as_deref()));
    let mut reachable = trouble.is_none();
    if reachable {
        match &plan.connect {
            Connect::Local => {}
            Connect::Direct { address } => {
                reachable = has_certificate(*address);
                trouble = (!reachable).then(|| Trouble {
                    problem: not_reachable(*address),
                    way_out: WayOut::Setup,
                });
            }
            Connect::Tailscale { address } => {
                match tailscale::look(system, address, &plan.own_address()) {
                    Ok(node) => reachable = readiness_at(address, node.ip).await.is_some(),
                    Err((problem, setup_helps)) => {
                        reachable = false;
                        let way_out = if setup_helps {
                            WayOut::Setup
                        } else {
                            WayOut::Tailscale
                        };
                        trouble = Some(Trouble { problem, way_out });
                    }
                }
            }
            // Not every machine reaches its own public address, so this proves nothing.
            Connect::Proxy { address } => reachable = readiness(address).await.is_some(),
        }
    }
    Status {
        version: system.layout().version(),
        parts,
        has_account,
        files,
        reachable,
        trouble,
    }
}

/// Nothing else that is wrong matters before an update is over.
fn updating(system: &dyn System) -> Option<Trouble> {
    let update = match last_update(system) {
        Ok(update) => update.filter(Update::is_unfinished)?,
        Err(problem) => {
            let way_out = WayOut::Wait;
            return Some(Trouble { problem, way_out });
        }
    };
    if !update.closed {
        return None;
    }
    if let (true, Some(reason)) = (update.is_over(), update.problem) {
        return Some(Trouble {
            problem: Problem::new("not_returned", reason.message, reason.next),
            way_out: WayOut::Update,
        });
    }
    let to = update.to.map_or_else(String::new, |to| format!(" to {to}"));
    let problem = Problem::new(
        "updating",
        format!("Snowblocks is being updated{to}, and nobody can use it until that is done."),
        "It is mostly less than a minute. If it stays like this for longer than some minutes, \
         snowblocks server update finishes it or goes back.",
    );
    let way_out = WayOut::Wait;
    Some(Trouble { problem, way_out })
}

/// As the subject of a sentence.
const fn called(who: Who) -> &'static str {
    match who {
        Who::Database => "The database of Snowblocks",
        Who::Server => "Snowblocks itself",
        Who::Web => "The web server of Snowblocks",
    }
}

/// What setup made and somebody removed.
fn lacks(system: &dyn System, services: &[Who]) -> Option<Problem> {
    let next = "snowblocks setup puts it back and keeps all data.";
    if !system.layout().has_programs() {
        let message = "Programs of Snowblocks are missing on this machine.";
        return Some(Problem::new("programs_missing", message, next));
    }
    let mut services = services.iter();
    let missing = services.find(|who| system.state(**who) == State::Missing)?;
    let message = format!(
        "{} is no service of this machine any more.",
        called(*missing)
    );
    Some(Problem::new("service_missing", message, next))
}

/// The first thing that is wrong on the machine itself.
fn trouble(system: &dyn System, parts: &[Part], answer: Option<&str>) -> Option<Trouble> {
    const START: &str = "Start it with snowblocks server start.";
    let trouble = |error, message: String, next: String, way_out| {
        Some(Trouble {
            problem: Problem::new(error, message, next),
            way_out,
        })
    };
    let find = |state| parts.iter().find(|part| part.state == state);
    let services: Vec<_> = parts.iter().map(|part| part.who).collect();
    if let Some(problem) = lacks(system, &services) {
        return Some(Trouble {
            problem,
            way_out: WayOut::Setup,
        });
    }
    if parts.iter().all(|part| part.state == State::Stopped) {
        let message = "Snowblocks is stopped.".to_owned();
        return trouble("stopped", message, START.into(), WayOut::Start);
    }
    for Part { who, state, .. } in parts {
        let name = called(*who);
        match state {
            State::Stopped => {
                let message = format!("{name} is stopped.");
                return trouble("stopped", message, START.into(), WayOut::Start);
            }
            State::Fails => {
                let next = format!(
                    "Its log says why: {}. If somebody changed its files, snowblocks setup writes \
                     them again and keeps all data.",
                    log(*who)
                );
                let message = format!("{name} ends each time it is started.");
                return trouble("service_fails", message, next, WayOut::Log(*who));
            }
            State::Runs | State::Starts | State::Missing => {}
        }
    }
    let starts = |message: String, who| {
        let next = format!(
            "Look again in a moment. If it stays like this, the log says why: {}.",
            log(who)
        );
        trouble("starting", message, next, WayOut::Wait)
    };
    if let Some(Part { who, .. }) = find(State::Starts) {
        return starts(format!("{} is starting.", called(*who)), *who);
    }
    match answer {
        Some("starting") => starts(
            "Snowblocks runs and waits for its database.".to_owned(),
            Who::Server,
        ),
        Some("needs_attention") => Some(Trouble {
            problem: needs_attention(),
            way_out: WayOut::Log(Who::Server),
        }),
        Some(_) => None,
        None => trouble(
            "no_answer",
            "Snowblocks runs and does not answer.".to_owned(),
            format!("Its log says why: {}.", log(Who::Server)),
            WayOut::Log(Who::Server),
        ),
    }
}

/// Something went wrong while looking after it, not while setting it up.
fn about(error: &'static str, next: &'static str) -> impl Fn(Problem) -> Problem {
    move |problem| match problem.error {
        "setup_failed" => Problem {
            error,
            next: next.to_owned(),
            ..problem
        },
        _ => problem,
    }
}

const FAILED: &str = "server_failed";
const CORRECT: &str =
    "Correct what it names, then run this again. snowblocks setup repairs what it made.";

fn alone(system: &dyn System) -> Result<fs::File, Problem> {
    let alone = only_one(&system.layout().setting("lock"))?;
    check_finished(system.layout())?;
    Ok(alone)
}

/// Start what does not run, or all of it anew, and wait until it answers or is known not to.
///
/// # Errors
/// Says what the system refused. What does not run afterwards is in the status.
pub async fn start(system: &dyn System, plan: &Plan, anew: bool) -> Result<Status, Problem> {
    let _alone = alone(system).map_err(about(FAILED, CORRECT))?;
    let services = services(plan);
    if lacks(system, &services).is_some() {
        return Ok(status(system, plan).await);
    }
    // One that ends at once can be a refusal too. The status says more about it then.
    let mut refused = None;
    for who in services {
        if let Err(problem) = system.start(who, anew) {
            refused.get_or_insert(problem);
        }
    }
    let began = Instant::now();
    loop {
        let status = status(system, plan).await;
        let Some(trouble) = &status.trouble else {
            return Ok(status);
        };
        let patience = match trouble.problem.error {
            "stopped" if refused.is_some() => Duration::ZERO,
            "starting" | "no_answer" => STARTING,
            _ => MOMENT,
        };
        if began.elapsed() >= patience {
            return match refused {
                Some(problem) if trouble.problem.error == "stopped" => {
                    Err(about(FAILED, CORRECT)(problem))
                }
                _ => Ok(status),
            };
        }
        sleep(PAUSE).await;
    }
}

/// Stop all of it, first what people reach and last the database.
///
/// # Errors
/// Says what the system refused.
pub fn stop(system: &dyn System, plan: &Plan) -> Result<(), Problem> {
    let stop = || {
        let _alone = alone(system)?;
        let mut services = services(plan).into_iter().rev();
        services.try_for_each(|who| system.stop(who))
    };
    stop().map_err(about(FAILED, CORRECT))
}

/// Whether it starts with the machine. None if only some of it does.
pub fn starts_by_itself(system: &dyn System, plan: &Plan) -> Option<bool> {
    let services = services(plan);
    let count = services.iter().filter(|who| system.starts_by_itself(**who));
    match count.count() {
        0 => Some(false),
        some if some == services.len() => Some(true),
        _ => None,
    }
}

/// Let all of it start with the machine from now on, or none.
///
/// # Errors
/// Says what the system refused, or that a service is missing.
pub fn let_start(system: &dyn System, plan: &Plan, by_itself: bool) -> Result<(), Problem> {
    let change = || {
        let _alone = alone(system)?;
        let services = services(plan);
        if let Some(problem) = lacks(system, &services) {
            return Err(problem);
        }
        let mut services = services.into_iter();
        services.try_for_each(|who| system.let_start(who, by_itself))
    };
    change().map_err(about(FAILED, CORRECT))
}

/// Somebody who looks after the instance.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Administrator {
    pub username: String,
    pub email: String,
}

impl Administrator {
    /// Whether somebody means this one, by either of the names that they sign in with.
    pub fn is(&self, name: &str) -> bool {
        let same = |known: &str| known.eq_ignore_ascii_case(name.trim());
        same(&self.username) || same(&self.email)
    }
}

/// Everybody who can be let in again. Only the database has to run for it.
///
/// # Errors
/// Says why the server program could not tell.
pub fn administrators(system: &dyn System, plan: &Plan) -> Result<Vec<Administrator>, Problem> {
    let ask = || {
        check_finished(system.layout())?;
        let what = "Looking for the administrators";
        let said = finish(
            what,
            as_server(system, plan).arg("--administrators").output(),
        )?;
        serde_json::from_str(&said).map_err(|error| Problem::failed(what, error))
    };
    ask().map_err(about(FAILED, CORRECT))
}

/// Give an administrator this password, and end all of their sessions.
///
/// # Errors
/// Says why the server program refused. Nothing was changed then.
pub fn recover(
    system: &dyn System,
    plan: &Plan,
    administrator: &Administrator,
    password: &str,
) -> Result<(), Problem> {
    let failed = |why: String| {
        Problem::new(
            "not_recovered",
            format!("Nothing was changed. {why}"),
            "Correct it, then run this again.",
        )
    };
    let mut command = as_server(system, plan);
    command
        .args(["--recover-admin", &administrator.username])
        // Not as an argument, which everybody on the machine could read.
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut work = || -> io::Result<_> {
        let mut child = command.spawn()?;
        if let Some(mut input) = child.stdin.take() {
            // It can refuse before it reads this. Then it says why.
            let _ = writeln!(input, "{password}");
        }
        child.wait_with_output()
    };
    let output = work().map_err(|error| failed(format!("{error}.")))?;
    if output.status.success() {
        return Ok(());
    }
    let said = String::from_utf8_lossy(&output.stderr);
    let why = said.lines().next().unwrap_or_default();
    let why = why.trim_start_matches("Error: ").trim_end_matches('.');
    Err(failed(format!("{why}.")))
}

/// What is left after the server was removed.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Left {
    /// The database, files and certificates are still here.
    pub data: bool,
    /// Files that others put beside ours, which nobody touched.
    pub others: Vec<PathBuf>,
    /// The command that removes our route from Tailscale, if that did not answer.
    pub route: Option<String>,
}

/// Remove the services, the accounts, the programs and the settings, and with `data` also that.
/// Whatever somebody else put beside them stays. It can be repeated until all of it is done.
///
/// # Errors
/// Says what the system refused.
pub fn uninstall(system: &dyn System, data: bool) -> Result<Left, Problem> {
    let layout = system.layout();
    let is_set_up = layout.record().exists();
    // Without a server there is no place for the lock, and nothing to protect with it.
    let lock = layout.setting("lock");
    let _alone = is_set_up.then(|| only_one(&lock)).transpose()?;
    let work = || {
        system.end_updates()?;
        // Data that stays has to be the one that people saw last.
        if !data && let Some(update) = last_update(system)?.filter(Update::is_unfinished) {
            put_back(system, &update)?;
        }
        // First what others reach. Tailscale may be off, and that keeps nobody from removing this.
        let route = tailscale::leave(system)
            .err()
            .and_then(|_| tailscale::left(system));
        // What they read goes only once they have ended.
        for who in Who::ALL.into_iter().rev() {
            system.end(who)?;
        }
        let removing = |what: &'static str| move |error| Problem::failed(what, error);
        let failed = removing("Removing the data");
        tidy_failed(layout).map_err(&failed)?;
        for (name, path) in inside(&layout.data).map_err(&failed)? {
            if name.starts_with("postgres.new-") {
                remove(&path).map_err(&failed)?;
            }
        }
        if data {
            for folder in with_data(layout) {
                // Somebody may have moved it to another disk and left a link here.
                if let Ok(real) = folder.canonicalize() {
                    remove(&real).map_err(&failed)?;
                }
                remove(&folder).map_err(&failed)?;
            }
        }
        system.forget()?;
        for folder in layout.requests() {
            remove(&folder).map_err(&failed)?;
        }

        let failed = removing("Removing the programs");
        for link in ["current", ".current", "updater", ".updater"] {
            remove(&layout.programs.join(link)).map_err(&failed)?;
        }
        for (name, path) in inside(&layout.versions()).map_err(&failed)? {
            if is_a_version(&name) {
                remove(&path).map_err(&failed)?;
            }
        }
        // Last of all what says that this machine has a server. So whoever stops this can repeat it.
        let mut others = system.additions();
        for folder in [&layout.versions(), &layout.programs, &layout.data] {
            others.extend(rest(folder).map_err(&failed)?);
        }
        let failed = removing("Removing the settings");
        for name in crate::files::OURS.iter().chain(&["lock"]) {
            remove(&layout.setting(&format!("{name}.new"))).map_err(&failed)?;
            remove(&layout.setting(name)).map_err(&failed)?;
        }
        remove(&layout.setting("setup.json.new")).map_err(&failed)?;
        remove(&layout.record()).map_err(&failed)?;
        others.extend(rest(&layout.settings).map_err(&failed)?);
        if let Some(whole) = &layout.whole {
            others.extend(rest(whole).map_err(&failed)?);
        }
        let mut ours = with_data(layout);
        ours.extend([
            layout.versions(),
            layout.programs.clone(),
            layout.data.clone(),
            layout.settings.clone(),
        ]);
        others.retain(|path| !ours.contains(path));
        others.sort();
        Ok(Left {
            data: has_data(system),
            others: mem::take(&mut others),
            route,
        })
    };
    let next = "Correct what it names, then run this again. It goes on from here.";
    work()
        .map_err(about("not_removed", next))
        .map_err(|p| Problem { begun: true, ..p })
}

/// What `snowblocks-release` makes in the folder of the versions, also when it was stopped.
pub(crate) fn is_a_version(name: &str) -> bool {
    let name = name.strip_prefix('.').map_or(name, |hidden| {
        let ends = [".download", ".new", ".old"];
        let mut ends = ends.iter().filter_map(|end| hidden.strip_suffix(end));
        ends.next().unwrap_or_default()
    });
    Version::parse(name).is_ok()
}

/// Remove this folder of ours if nothing is in it any more. Otherwise say what is.
fn rest(folder: &Path) -> io::Result<Vec<PathBuf>> {
    let left: Vec<_> = inside(folder)?.into_iter().map(|(_, path)| path).collect();
    if left.is_empty() && folder.symlink_metadata().is_ok() {
        // It can be a disk of its own, which stays.
        let _ = fs::remove_dir(folder);
    }
    Ok(left)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_versions_count_as_ours() {
        for ours in [
            "0.1.0",
            "12.0.3",
            ".0.1.0.download",
            ".0.1.0.new",
            ".0.1.0.old",
        ] {
            assert!(is_a_version(ours), "{ours}");
        }
        for other in ["notes.txt", ".hidden", "0.1.0.txt", ".new", "", ".0.1.0"] {
            assert!(!is_a_version(other), "{other}");
        }
    }
}
