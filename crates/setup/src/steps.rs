//! What setup does, in this order. Each step looks whether it is done already.
use std::fs;
use std::io::{self, Write};
use std::net::Ipv4Addr;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt, symlink};
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::time::Duration;

use rustix::fs::FlockOperation;
use snowblocks_release::{Part, Release, Releases, Version};
use tokio::time::{Instant, sleep};

use crate::files::{
    CADDY, MAP, RULES, UPDATE, caddyfile, made_by, remove, sign_in_map, sign_in_rules, sync_folder,
    write,
};
use crate::look::refused;
use crate::plan::{Connect, Plan};
use crate::reach::{has_certificate, readiness, readiness_at};
use crate::system::{SERVER, Service, State, System, Who};
use crate::{Problem, tailscale, update};

/// How long the link for the first account works. The server decides it.
pub const LINK_WORKS_FOR: Duration = Duration::from_mins(30);

/// How long a program may take until it answers.
pub(crate) const STARTING: Duration = Duration::from_secs(120);
/// How long the database may change for a new version. The server ends that a little earlier.
const CHANGING: Duration = Duration::from_mins(11);
/// How long it may end again and again before that counts as not starting.
const FAILING: Duration = Duration::from_secs(10);
/// How long the first certificate may take. It is mostly there within seconds.
const CERTIFYING: Duration = Duration::from_secs(90);
pub(crate) const PAUSE: Duration = Duration::from_millis(250);

/// What just got done, for whoever watches.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    /// The programs were downloaded, checked and unpacked. Not said if they were here.
    Programs,
    Database,
    Server,
    /// People can open this address.
    Reachable(String),
}

/// A server that runs.
#[derive(Debug)]
pub struct Done {
    pub version: Version,
    /// The link that makes the first account. None once there is one.
    pub link: Option<String>,
    /// Whether the address answers. Nobody waits for a proxy of their own.
    pub reachable: bool,
}

/// Install what the plan says, or go on with it, or repair it. `release` is what `look` found to
/// download.
///
/// # Errors
/// Says what did not work. What is done by then stays, and the next run goes on from there.
pub async fn install(
    system: &dyn System,
    plan: &Plan,
    release: Option<&Release>,
    said: &mut dyn FnMut(Step),
) -> Result<Done, Problem> {
    // What is made here is for the accounts that get it, whatever the shell of the person says.
    rustix::process::umask(rustix::fs::Mode::from_raw_mode(0o022));
    let work = async {
        let layout = system.layout();
        fs::create_dir_all(&layout.settings).map_err(|e| Problem::failed("Making a folder", e))?;
        let _alone = only_one(&layout.setting("lock"))?;
        // It would take a database that is just being put back for one that is missing.
        update::check_finished(layout)?;
        // First of all, so that whoever runs setup again is not asked again.
        save(&layout.record(), &plan.record())?;
        system.prepare()?;
        let new = programs(system, release).await?;
        if new {
            said(Step::Programs);
        }
        database(system, new).await?;
        said(Step::Database);
        server(system, plan, new).await?;
        said(Step::Server);
        update::keep(layout)?;
        update::let_update(system, false)?;
        let reachable = web(system, plan, new).await?;
        if reachable && let Some(address) = plan.public_address() {
            said(Step::Reachable(address));
        }
        Ok(Done {
            version: layout
                .version()
                .ok_or_else(|| Problem::failed("Reading the version", "release.json is missing"))?,
            link: link(system, plan).await?,
            reachable,
        })
    };
    work.await.map_err(|problem: Problem| Problem {
        begun: true,
        ..problem
    })
}

/// Two at once would undo each other. The system ends this with the program, however that ends.
pub(crate) fn only_one(file: &Path) -> Result<fs::File, Problem> {
    let lock = private(file).map_err(|error| Problem::failed("Making a file", error))?;
    match rustix::fs::flock(&lock, FlockOperation::NonBlockingLockExclusive) {
        Ok(()) => Ok(lock),
        Err(rustix::io::Errno::WOULDBLOCK) => Err(Problem::new(
            "setup_runs",
            "Setup or another command changes the server on this machine right now.",
            "Wait until it is done, then run this again.",
        )),
        Err(error) => Err(Problem::failed("Waiting for another setup", error)),
    }
}

/// Open a file that nobody else can, because whoever opens it can keep it locked.
fn private(file: &Path) -> io::Result<fs::File> {
    let mut options = fs::File::options();
    options.write(true).create(true).truncate(false).mode(0o600);
    let file = options.open(file)?;
    // An earlier version let others read it.
    file.set_permissions(fs::Permissions::from_mode(0o600))?;
    Ok(file)
}

fn save(file: &Path, text: &str) -> Result<bool, Problem> {
    let what = format!("Writing {}", file.display());
    write(file, text).map_err(|error| Problem::failed(&what, error))
}

/// Download, check and unpack the programs, unless they are here. Says whether they are new.
async fn programs(system: &dyn System, release: Option<&Release>) -> Result<bool, Problem> {
    let layout = system.layout();
    if layout.has_programs() {
        return Ok(false);
    }
    let missing = || Problem::failed("Installing the programs", "nobody said which ones");
    let release = release.ok_or_else(missing)?;
    let releases = Releases::known().map_err(refused)?;
    let versions = layout.versions();
    let folder = releases.unpack(release, Part::Server, &versions);
    let folder = folder.await.map_err(refused)?;
    // From here on it counts as installed, also after the power was cut.
    rustix::fs::sync();
    lead(&layout.current(), &folder)?;
    Ok(true)
}

/// Let this link in the folder of the programs lead to that version, in one step.
pub(crate) fn lead(link: &Path, version: &Path) -> Result<(), Problem> {
    let to = Path::new("versions").join(version.file_name().unwrap_or_default());
    let name = link.file_name().unwrap_or_default().to_string_lossy();
    let new = link.with_file_name(format!(".{name}"));
    let lead = || {
        if !fs::read_link(link).is_ok_and(|before| before == to) {
            remove(&new)?;
            symlink(&to, &new)?;
            fs::rename(&new, link)?;
        }
        // Also if it leads there already, because the run before may have stopped here.
        link.parent().map_or(Ok(()), sync_folder)
    };
    lead().map_err(|error| Problem::failed("Installing the programs", error))
}

/// PostgreSQL, with an empty database if there is none yet.
pub(crate) async fn database(system: &dyn System, new: bool) -> Result<(), Problem> {
    let layout = system.layout();
    let data = layout.database();
    if data.exists() {
        fits(system, &data)?;
    } else {
        create(system, &data)?;
    }
    let [rules, map] = [RULES, MAP].map(|name| layout.setting(name));
    let changed = [
        save(&rules, &sign_in_rules())?,
        save(&map, &sign_in_map(system))?,
    ];
    let set = |name: &str, value: &str| ["-c".to_owned(), format!("{name}={value}")];
    let service = Service {
        who: Who::Database,
        program: layout.program("postgres/bin/postgres"),
        arguments: [
            ["-D".to_owned(), data.display().to_string()],
            // Here and not in the data, so that they hold for every copy of the data too.
            set("listen_addresses", ""),
            set(
                "unix_socket_directories",
                &layout.socket.display().to_string(),
            ),
            set("unix_socket_permissions", "0770"),
            set("hba_file", &rules.display().to_string()),
            set("ident_file", &map.display().to_string()),
            // Without the details of an error, which name what people wrote.
            set("log_error_verbosity", "terse"),
        ]
        .concat(),
        environment: Vec::new(),
        reads: vec![rules, map],
    };
    system.serve(&service, new || changed.contains(&true))?;
    let mut patience = Patience::new(system, Who::Database);
    loop {
        let mut asks = Command::new(layout.program("postgres/bin/pg_isready"));
        asks.arg("--quiet").arg("--host").arg(&layout.socket);
        if asks.status().is_ok_and(|status| status.success()) {
            return Ok(());
        }
        if patience.is_over(STARTING) {
            return Err(does_not_answer(Who::Database, "The database"));
        }
        sleep(PAUSE).await;
    }
}

/// Waits for a program that was just started, but not for one that ends each time.
struct Patience<'a> {
    system: &'a dyn System,
    who: Who,
    began: Instant,
    /// Since when it only fails.
    fails: Option<Instant>,
}

impl<'a> Patience<'a> {
    fn new(system: &'a dyn System, who: Who) -> Self {
        Self {
            system,
            who,
            began: Instant::now(),
            fails: None,
        }
    }

    fn is_over(&mut self, limit: Duration) -> bool {
        self.fails = match self.system.state(self.who) {
            State::Fails => self.fails.or_else(|| Some(Instant::now())),
            _ => None,
        };
        self.began.elapsed() > limit || self.fails.is_some_and(|since| since.elapsed() > FAILING)
    }
}

/// A database is only read by the major version of PostgreSQL that made it.
fn fits(system: &dyn System, data: &Path) -> Result<(), Problem> {
    let made_by = made_by(data);
    let made_by = made_by.map_err(|error| Problem::failed("Reading the database", error))?;
    let ours = system.layout().installed();
    let major = ours.map(|installed| installed.major().to_owned());
    let major = major.unwrap_or_default();
    if made_by == major {
        return Ok(());
    }
    Err(Problem::new(
        "other_database",
        format!(
            "The database in {} is from PostgreSQL {}, and this version of Snowblocks has {major}.",
            data.display(),
            made_by
        ),
        "Nothing in it was changed. If you do not need it, move the folder away. Otherwise install \
         the version of Snowblocks that made it.",
    ))
}

/// Make a database beside its place, and move it there once all of it is done. So whatever is at
/// its place is whole, and is never made again.
fn create(system: &dyn System, data: &Path) -> Result<(), Problem> {
    let layout = system.layout();
    let what = "Making the database";
    let failed = |error: io::Error| Problem::failed(what, error);
    // A name of its own, because what a stopped run started can still be at work.
    let name = format!("postgres.new-{}", std::process::id());
    for old in fs::read_dir(&layout.data).map_err(failed)?.flatten() {
        if old
            .file_name()
            .to_string_lossy()
            .starts_with("postgres.new-")
        {
            let _ = fs::remove_dir_all(old.path());
        }
    }
    let new = layout.data.join(name);
    fs::create_dir(&new).map_err(failed)?;
    system.hand_over(&new, Who::Database).map_err(failed)?;

    let mut initdb = system.run_as(Who::Database, &layout.program("postgres/bin/initdb"));
    initdb.arg("-D").arg(&new).args([
        "--username=postgres",
        "--encoding=UTF8",
        "--locale=C",
        "--auth-local=peer",
        "--auth-host=reject",
    ]);
    finish(what, initdb.output())?;
    // Before anybody can connect. Snowblocks owns its database and is no superuser.
    let mut alone = system.run_as(Who::Database, &layout.program("postgres/bin/postgres"));
    alone
        .args(["--single", "-c", "exit_on_error=on", "-D"])
        .arg(&new)
        .arg("postgres")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut alone = alone.spawn().map_err(failed)?;
    if let Some(mut input) = alone.stdin.take() {
        input
            .write_all(
                b"CREATE ROLE snowblocks LOGIN\nCREATE DATABASE snowblocks OWNER snowblocks\n",
            )
            .map_err(failed)?;
    }
    finish(what, alone.wait_with_output())?;
    fs::rename(&new, data).map_err(failed)?;
    fs::File::open(&layout.data)
        .and_then(|folder| folder.sync_all())
        .map_err(failed)
}

/// The end of what a program said, if it failed.
pub(crate) fn finish(what: &str, output: io::Result<Output>) -> Result<String, Problem> {
    let output = output.map_err(|error| Problem::failed(what, error))?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned());
    }
    let said = String::from_utf8_lossy(&output.stderr);
    let last: Vec<_> = said
        .lines()
        .rev()
        .filter(|line| !line.trim().is_empty())
        .take(3)
        .collect();
    let last: Vec<_> = last.into_iter().rev().map(str::trim).collect();
    if last.is_empty() {
        return Err(Problem::failed(what, output.status));
    }
    Err(Problem::failed(what, last.join(" ")))
}

fn environment(system: &dyn System, plan: &Plan) -> Vec<(&'static str, String)> {
    let layout = system.layout();
    let path = |path: &Path| path.display().to_string();
    let mut all = vec![
        ("SNOWBLOCKS_DATABASE_SOCKET", path(&layout.socket)),
        ("SNOWBLOCKS_FILES", path(&layout.files())),
        ("SNOWBLOCKS_WEB_DIR", path(&layout.program("web"))),
        ("SNOWBLOCKS_PORT", plan.port.to_string()),
        ("SNOWBLOCKS_UPDATE", path(&layout.setting(UPDATE))),
        // The folder that belongs to the server. The other one is for administrators.
        ("SNOWBLOCKS_ASK_FOR_UPDATE", path(&layout.requests()[0])),
    ];
    // It looks for newer versions where the service that updates gets them.
    if let Ok(releases) = std::env::var("SNOWBLOCKS_RELEASES") {
        all.push(("SNOWBLOCKS_RELEASES", releases));
    }
    if let Some(address) = plan.public_address() {
        all.push(("SNOWBLOCKS_PUBLIC_ORIGIN", address));
    }
    all
}

pub(crate) async fn server(system: &dyn System, plan: &Plan, new: bool) -> Result<(), Problem> {
    let service = Service {
        who: Who::Server,
        program: system.layout().program(SERVER),
        arguments: Vec::new(),
        environment: environment(system, plan),
        reads: Vec::new(),
    };
    system.serve(&service, new)?;
    let mut patience = Patience::new(system, Who::Server);
    loop {
        let limit = match readiness(&plan.own_address()).await {
            Some(answer) if answer.needs_attention() => return Err(needs_attention()),
            Some(answer) if !answer.is_starting() => return Ok(()),
            Some(answer) if answer.is_updating() => CHANGING,
            _ => STARTING,
        };
        if patience.is_over(limit) {
            return Err(does_not_answer(Who::Server, "Snowblocks"));
        }
        sleep(PAUSE).await;
    }
}

/// Tailscale gets the first certificate for a name while the first visitor waits.
const VISITS: u32 = 3;

/// Let Tailscale lead people here. Says whether this machine reaches itself that way, which proves
/// that others do. If not, that proves nothing: some machines cannot.
async fn through_tailscale(
    system: &dyn System,
    plan: &Plan,
    address: &str,
) -> Result<bool, Problem> {
    let node = tailscale::serve(system, address, &plan.own_address())?;
    for _ in 0..VISITS {
        let answer = readiness_at(address, node.ip).await;
        if answer.is_some_and(|answer| !answer.is_starting()) {
            return Ok(true);
        }
        sleep(PAUSE).await;
    }
    Ok(false)
}

/// Caddy, if people come straight to this machine, or Tailscale. Says whether they can.
async fn web(system: &dyn System, plan: &Plan, new: bool) -> Result<bool, Problem> {
    if let Connect::Tailscale { address } = &plan.connect {
        system.end(Who::Web)?;
        return through_tailscale(system, plan, address).await;
    }
    // If Tailscale does not run now, the route stays written down for the next time.
    let _ = tailscale::leave(system);
    let Connect::Direct { address } = plan.connect else {
        system.end(Who::Web)?;
        return Ok(match plan.public_address() {
            Some(address) => readiness(&address)
                .await
                .is_some_and(|answer| !answer.is_starting()),
            None => true,
        });
    };
    let ran = system.runs(Who::Web);
    let anew = caddy(system, plan, new)?;
    // Caddy waits longer and longer after each failure. Whoever runs setup again has just done
    // something about it, so it tries again now.
    if ran && !anew && !has_certificate(address) {
        system.start(Who::Web, true)?;
    }
    certified(address).await?;
    Ok(true)
}

/// The web server, if people come straight to this machine. Says whether it had to start anew.
pub(crate) fn caddy(system: &dyn System, plan: &Plan, new: bool) -> Result<bool, Problem> {
    let layout = system.layout();
    let Some(settings) = caddyfile(plan) else {
        return Ok(false);
    };
    let file = layout.setting(CADDY);
    let anew = save(&file, &settings)? || new;
    let folder = layout.web().display().to_string();
    let service = Service {
        who: Who::Web,
        program: layout.program("caddy/caddy"),
        arguments: vec![
            "run".to_owned(),
            "--config".to_owned(),
            file.display().to_string(),
        ],
        environment: vec![
            ("HOME", folder.clone()),
            ("XDG_CONFIG_HOME", folder.clone()),
            ("XDG_DATA_HOME", folder),
        ],
        reads: vec![file],
    };
    system.serve(&service, anew)?;
    Ok(anew)
}

/// Wait until others can open this address.
pub(crate) async fn certified(address: Ipv4Addr) -> Result<(), Problem> {
    let end = Instant::now() + CERTIFYING;
    while !has_certificate(address) {
        if Instant::now() > end {
            return Err(not_reachable(address));
        }
        sleep(PAUSE).await;
    }
    Ok(())
}

/// The command that shows what one of them says.
pub(crate) fn log(who: Who) -> String {
    match who {
        Who::Server => "snowblocks server logs".to_owned(),
        _ => format!("snowblocks server logs {}", who.name()),
    }
}

pub(crate) fn needs_attention() -> Problem {
    Problem::new(
        "needs_attention",
        "Snowblocks cannot use its database. Waiting does not help.",
        format!(
            "Its log says why and what to do: {}. Then run setup again.",
            log(Who::Server)
        ),
    )
}

pub(crate) fn not_reachable(address: Ipv4Addr) -> Problem {
    Problem::new(
        "not_reachable",
        format!("Snowblocks runs, but nobody can open https://{address} yet."),
        format!(
            "Let's Encrypt has to reach this server at the ports 80 and 443 to confirm its \
             address. Open both in the firewall of your provider and of this server, and check \
             that {address} is its public address. If it is another one, name it with --ip. Then \
             run setup again. What went wrong is in the log: {}",
            log(Who::Web)
        ),
    )
}

fn does_not_answer(who: Who, name: &str) -> Problem {
    Problem::new(
        "no_answer",
        format!("{name} was started and does not answer."),
        format!("Its log says why: {}. Then run setup again.", log(who)),
    )
}

/// The server program for one task, as the account and with the settings that it runs with.
pub(crate) fn as_server(system: &dyn System, plan: &Plan) -> Command {
    let mut command = system.run_as(Who::Server, &system.layout().program(SERVER));
    command.envs(environment(system, plan));
    command
}

/// Let the installed server inspect and, after confirmation, mark its own folder.
/// The account and the settings must be exactly the ones used by the service.
///
/// # Errors
/// Returns the server's explanation when it cannot proceed.
pub fn go_on_without_files(
    system: &dyn System,
    plan: &Plan,
    asks: bool,
    confirmed: bool,
) -> Result<String, Problem> {
    update::check_finished(system.layout())?;
    let mut command = as_server(system, plan);
    command.arg("--go-on-without-files");
    if confirmed {
        command.args(["--confirm", "go-on"]);
    } else if asks {
        command.stdin(Stdio::inherit()).stderr(Stdio::inherit());
    }
    finish("Choosing the folder of files", command.output()).map_err(|why| {
        Problem::new(
            "files_unavailable",
            why.message,
            "Check the folder and your backups before trying again.",
        )
    })
}

/// A new link that makes the first account, which ends every earlier one. None once somebody has
/// an account, because then setup is closed.
///
/// # Errors
/// Says why the server could not make one.
pub async fn link(system: &dyn System, plan: &Plan) -> Result<Option<String>, Problem> {
    update::check_finished(system.layout())?;
    let answer = readiness(&plan.own_address()).await;
    let answer = answer.ok_or_else(|| does_not_answer(Who::Server, "Snowblocks"))?;
    match answer.has_account() {
        Some(false) => {}
        Some(true) => return Ok(None),
        None if answer.needs_attention() => return Err(needs_attention()),
        None => return Err(does_not_answer(Who::Server, "Snowblocks")),
    }
    let mut asks = as_server(system, plan);
    asks.arg("--setup-link");
    finish("Making the link", asks.output()).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nobody_else_can_hold_the_lock_of_setup() {
        let file = std::env::temp_dir().join(format!("snowblocks-lock-{}", std::process::id()));
        fs::write(&file, "").unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o644)).unwrap();
        let alone = only_one(&file).unwrap();
        assert_eq!(
            fs::metadata(&file).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(only_one(&file).unwrap_err().error, "setup_runs");
        drop(alone);
        fs::remove_file(&file).unwrap();
    }

    /// The names in a folder change, and nobody can save which ones. A disk that fails is like this.
    #[test]
    fn a_link_leads_there_only_once_that_is_saved() {
        let place = std::env::temp_dir().join(format!("snowblocks-lead-{}", std::process::id()));
        fs::create_dir(&place).unwrap();
        let allow = |mode| fs::set_permissions(&place, fs::Permissions::from_mode(mode)).unwrap();
        let link = place.join("current");
        allow(0o300);
        for _ in 0..2 {
            assert!(lead(&link, Path::new("versions/1.0.0")).is_err());
            assert_eq!(fs::read_link(&link).unwrap(), Path::new("versions/1.0.0"));
        }
        allow(0o700);
        lead(&link, Path::new("versions/1.0.0")).unwrap();
        fs::remove_dir_all(&place).unwrap();
    }
}
