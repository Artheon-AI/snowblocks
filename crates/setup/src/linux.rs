//! Linux with systemd: three units, each with a user of its own.
use std::fmt::Write as _;
use std::os::unix::fs::{MetadataExt, symlink};
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::time::{Duration, SystemTime};
use std::{fs, io};

use snowblocks_release::Needs;

use crate::Problem;
use crate::copies;
use crate::files::write;
use crate::look::amount;
use crate::steps::{finish, log};
use crate::system::{Kind, Layout, Service, State, System, Updater, Who, gone, parts};

/// It runs in half of this. The smallest servers that providers sell have 512 MB, of which the
/// kernel keeps a part for itself.
const LEAST_MEMORY: u64 = 400_000_000;
const UNITS: &str = "/etc/systemd/system";
/// The service that updates, what starts it for a request, and what starts it once a day.
const UPDATES: [&str; 3] = [
    "snowblocks-update.path",
    "snowblocks-update.timer",
    "snowblocks-update.service",
];
/// What is in here starts with the machine.
const WANTED: &str = "/etc/systemd/system/multi-user.target.wants";

pub struct Linux {
    layout: Layout,
}

impl Default for Linux {
    fn default() -> Self {
        Self {
            layout: Layout {
                programs: PathBuf::from("/opt/snowblocks"),
                data: PathBuf::from("/var/lib/snowblocks"),
                settings: PathBuf::from("/etc/snowblocks"),
                socket: PathBuf::from("/run/snowblocks"),
                whole: None,
            },
        }
    }
}

/// Units and users have the same names.
const fn name(who: Who) -> &'static str {
    match who {
        Who::Database => "snowblocks-database",
        Who::Server => "snowblocks",
        Who::Web => "snowblocks-web",
    }
}

fn unit(who: Who) -> String {
    format!("{}.service", name(who))
}

fn unit_file(who: Who) -> PathBuf {
    Path::new(UNITS).join(unit(who))
}

/// The link that starts it with the machine.
fn wanted(who: Who) -> PathBuf {
    Path::new(WANTED).join(unit(who))
}

fn done(what: &str, output: io::Result<Output>) -> Result<(), Problem> {
    finish(what, output).map(|_| ())
}

/// A program of the system. Whoever became root with `su` has a PATH without most of them.
fn tool(name: &str) -> Command {
    let mut command = Command::new(name);
    command.env("PATH", "/usr/sbin:/usr/bin:/sbin:/bin");
    command
}

fn systemctl(arguments: &[&str]) -> Result<(), Problem> {
    let what = format!("systemctl {}", arguments.join(" "));
    done(&what, tool("systemctl").args(arguments).output())
}

/// How often it failed. Mostly it did not, and then systemd may not know it.
fn forget_failures(who: Who) {
    let mut forgets = tool("systemctl");
    let _ = forgets.args(["reset-failed", &unit(who)]).output();
}

/// What the system has under this name or number, in `passwd` or `group`.
fn entry(kind: &str, key: &str) -> Option<Vec<String>> {
    let output = tool("getent").args([kind, key]).output().ok()?;
    let line = String::from_utf8(output.stdout).ok()?;
    let fields: Vec<_> = line.trim().split(':').map(ToOwned::to_owned).collect();
    (fields.len() > 2).then_some(fields)
}

/// What the log says about why a service ended just now, if it says anything.
fn why(who: Who) -> Option<String> {
    let mut asks = tool("journalctl");
    asks.args([
        "--no-pager",
        "--quiet",
        "--output",
        "cat",
        "--lines",
        "20",
        "--unit",
    ]);
    let said = asks.arg(unit(who)).output().ok()?.stdout;
    reason(&String::from_utf8_lossy(&said))
}

/// The last thing in a log that is more than that a service ended.
fn reason(log: &str) -> Option<String> {
    let says_nothing = |line: &str| {
        ["Start", "Stop", "Failed to start "]
            .iter()
            .any(|start| line.starts_with(start))
            || [
                "Failed with result",
                "Scheduled restart job",
                "Deactivated successfully",
            ]
            .iter()
            .any(|words| line.contains(words))
    };
    let mut lines = log
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !says_nothing(line));
    let last = lines.next_back()?;
    // Systemd says how it ended, and right before that the program itself may have said why.
    let before = lines.next_back().filter(|_| last.contains("status=1/"));
    Some(before.map_or_else(|| last.to_owned(), |before| format!("{before} {last}")))
}

fn does_not_start(who: Who, why: &str) -> Problem {
    let mut problem = Problem::failed(&format!("Starting {}", unit(who)), why);
    problem.next = format!("{} says more. {}", log(who), problem.next);
    problem
}

/// The numbers of a user and its group. There may be no group with that number.
fn user(name: &str) -> Option<(u32, u32)> {
    let fields = entry("passwd", name)?;
    let number = |at: usize| fields.get(at)?.parse().ok();
    Some((number(2)?, number(3)?))
}

fn group(name: &str) -> Option<u32> {
    entry("group", name)?.get(2)?.parse().ok()
}

/// Whether an account and its group are there and belong together. Whatever makes them can be
/// stopped after the one and before the other.
fn is_whole(name: &str) -> bool {
    let own = user(name).map(|(_, group)| group);
    own.is_some() && own == group(name)
}

/// Make whatever an account of ours lacks. What is there keeps its number, if nobody else got it.
fn complete(name: &str) -> Result<(), Problem> {
    let account = user(name);
    if group(name).is_none() {
        let mut groupadd = tool("groupadd");
        groupadd.arg("--system");
        if let Some((_, number)) = account.map(|(user, group)| (user, group.to_string()))
            && entry("group", &number).is_none()
        {
            groupadd.args(["--gid", &number]);
        }
        done(
            &format!("Making the group {name}"),
            groupadd.arg(name).output(),
        )?;
    }
    if account.is_none() {
        let mut useradd = tool("useradd");
        useradd.args(["--system", "--gid", name, "--no-create-home"]);
        useradd.args(["--home-dir", "/nonexistent"]);
        useradd.args(["--shell", "/usr/sbin/nologin", name]);
        done(&format!("Making the account {name}"), useradd.output())?;
    }
    if !is_whole(name) {
        let output = tool("usermod").args(["--gid", name, name]).output();
        done(&format!("Giving {name} its group"), output)?;
    }
    Ok(())
}

/// What systemd says about this service.
fn shown(who: Who, properties: &str) -> String {
    let mut asks = tool("systemctl");
    asks.args(["show", &unit(who), "--property", properties]);
    let said = asks.output().map(|output| output.stdout);
    String::from_utf8(said.unwrap_or_default()).unwrap_or_default()
}

/// The value of one property in what `systemctl show` said.
fn value<'a>(said: &'a str, name: &str) -> &'a str {
    let mut lines = said.lines().filter_map(|line| line.split_once('='));
    let found = lines.find_map(|(known, value)| (known == name).then_some(value));
    found.unwrap_or_default()
}

/// For how long the machine runs, by the clock that systemd uses too.
fn uptime() -> Duration {
    let now = rustix::time::clock_gettime(rustix::time::ClockId::Monotonic);
    Duration::try_from(now).unwrap_or_default()
}

/// Whether it runs since before one of these files was written. Then whoever wrote that was stopped
/// before the service could read it.
fn is_behind(who: Who, files: &[PathBuf]) -> bool {
    let said = shown(who, "ExecMainStartTimestampMonotonic");
    let started = value(&said, "ExecMainStartTimestampMonotonic").parse();
    let started = Duration::from_micros(started.unwrap_or_default());
    let Some(started) = SystemTime::now().checked_sub(uptime().saturating_sub(started)) else {
        return false;
    };
    let written = |file: &PathBuf| file.symlink_metadata()?.modified();
    let mut written = files.iter().filter_map(|file| written(file).ok());
    written.any(|written| written > started)
}

impl Linux {
    /// Somebody decided that our services do not start with the machine, so a new one does not
    /// either.
    fn is_turned_off(&self, who: Who) -> bool {
        let others = Who::ALL.into_iter().filter(|other| *other != who);
        let mut others = others.filter(|other| unit_file(*other).exists()).peekable();
        others.peek().is_some() && others.all(|other| !self.starts_by_itself(other))
    }

    /// What others put where this would. Only without a record of an earlier setup.
    fn strangers(&self) -> Vec<String> {
        let updates = UPDATES.map(|name| Path::new(UNITS).join(name));
        let files = Who::ALL.into_iter().map(unit_file).chain(updates);
        let files = files.chain([self.layout.programs.clone()]);
        let files = files.filter(|file| file.symlink_metadata().is_ok());
        let mut found: Vec<_> = files.map(|file| file.display().to_string()).collect();
        // Also one that belongs to a system, because setup writes its record before it makes any.
        for (kind, called) in [("passwd", "account"), ("group", "group")] {
            let names = Who::ALL.into_iter().map(name);
            let names = names.filter(|name| entry(kind, name).is_some());
            found.extend(names.map(|name| format!("the {called} {name}")));
        }
        found
    }
}

impl System for Linux {
    fn layout(&self) -> &Layout {
        &self.layout
    }

    /// Whoever rents a server mostly gets one that knows nothing of its public address, so without
    /// a battery it counts as one.
    fn kind(&self) -> Kind {
        let supplies = fs::read_dir("/sys/class/power_supply");
        let mut supplies = supplies.into_iter().flatten().flatten();
        let has_battery = supplies.any(|supply| {
            let is = |name: &str, value: &str| {
                fs::read_to_string(supply.path().join(name)).is_ok_and(|text| text.trim() == value)
            };
            // One of a mouse belongs to a device.
            is("type", "Battery") && !is("scope", "Device")
        });
        if has_battery {
            Kind::Laptop
        } else {
            Kind::Server
        }
    }

    fn check(&self) -> Result<(), Problem> {
        if !Path::new("/run/systemd/system").is_dir() {
            return Err(Problem::new(
                "unsupported_system",
                "Snowblocks runs as services of systemd, and this system does not use it.",
                "Run setup on a server with Debian 12, Ubuntu 24.04 or newer. In a container, \
                 systemd has to be its first program.",
            ));
        }
        let memory = fs::read_to_string("/proc/meminfo").unwrap_or_default();
        if let Some(memory) = total_memory(&memory).filter(|memory| *memory < LEAST_MEMORY) {
            return Err(Problem::new(
                "too_little_memory",
                format!(
                    "Snowblocks needs {} of memory, and this machine has {}.",
                    amount(LEAST_MEMORY),
                    amount(memory)
                ),
                "Give it more, then run setup again.",
            ));
        }
        if self.layout.record().exists() {
            return Ok(());
        }
        let strangers = self.strangers();
        if strangers.is_empty() {
            return Ok(());
        }
        Err(Problem::other_installation(&strangers))
    }

    fn check_age(&self, needs: &Needs) -> Result<(), Problem> {
        let Some(needed) = &needs.glibc else {
            return Ok(());
        };
        let output = tool("getconf").arg("GNU_LIBC_VERSION").output();
        let said = output.map(|output| String::from_utf8_lossy(&output.stdout).into_owned());
        let found = said
            .ok()
            .and_then(|said| said.trim().strip_prefix("glibc ").map(ToOwned::to_owned));
        if found
            .as_deref()
            .is_some_and(|found| parts(found) >= parts(needed))
        {
            return Ok(());
        }
        let has = found.map_or_else(
            || "has none".to_owned(),
            |found| format!("has version {found}"),
        );
        Err(Problem::new(
            "system_too_old",
            format!(
                "This system is too old. Snowblocks needs version {needed} of glibc, and it {has}."
            ),
            "Use Debian 12, Ubuntu 24.04 or newer.",
        ))
    }

    fn holds_port(&self, port: u16) -> Option<Option<String>> {
        let sockets = ["/proc/net/tcp", "/proc/net/tcp6"].map(fs::read_to_string);
        let mut all = sockets.iter().flatten();
        let socket = all.find_map(|sockets| listener(sockets, port))?;
        Some(owner(&socket))
    }

    fn account(&self, who: Who) -> String {
        name(who).to_owned()
    }

    fn prepare(&self) -> Result<(), Problem> {
        if !Who::ALL.map(name).into_iter().all(is_whole) {
            // What runs keeps the numbers it had when it started, and these can change now.
            for who in Who::ALL.into_iter().rev() {
                self.stop(who)?;
            }
            Who::ALL.map(name).into_iter().try_for_each(complete)?;
        }
        // The socket of PostgreSQL is only for its own group, and for Snowblocks in it.
        let mut usermod = tool("usermod");
        usermod.args([
            "--append",
            "--groups",
            name(Who::Database),
            name(Who::Server),
        ]);
        done("Letting Snowblocks to its database", usermod.output())?;

        let failed = |error| Problem::failed("Making the folders", error);
        fs::create_dir_all(&self.layout.programs).map_err(failed)?;
        fs::create_dir_all(&self.layout.data).map_err(failed)?;
        fs::create_dir_all(self.layout.web()).map_err(failed)?;
        self.hand_over(&self.layout.web(), Who::Web)
            .map_err(failed)?;
        let database = self.layout.database();
        // From an installation that was removed, whose user had another number.
        if database.exists() {
            self.hand_over(&database, Who::Database).map_err(failed)?;
        }
        let requests = self.layout.requests();
        for folder in &requests {
            fs::create_dir_all(folder).map_err(failed)?;
        }
        self.hand_over(&requests[0], Who::Server).map_err(failed)
    }

    fn run_as(&self, who: Who, program: &Path) -> Command {
        let mut command = tool("runuser");
        command.args(["-u", name(who), "--"]).arg(program);
        // The folder of whoever runs setup may be closed to it.
        command.current_dir("/").env("LC_ALL", "C");
        command
    }

    fn hand_over(&self, folder: &Path, who: Who) -> io::Result<()> {
        use std::os::unix::fs::PermissionsExt;
        let missing = || io::Error::other(format!("there is no account {}", name(who)));
        let (user, group) = user(name(who)).ok_or_else(missing)?;
        let found = fs::metadata(folder)?;
        if (found.uid(), found.gid()) != (user, group) {
            let output = tool("chown")
                .args(["-R", "-h", &format!("{user}:{group}"), "--"])
                .arg(folder)
                .output()?;
            if !output.status.success() {
                return Err(io::Error::other(String::from_utf8_lossy(&output.stderr)));
            }
        }
        fs::set_permissions(folder, fs::Permissions::from_mode(0o700))
    }

    fn copy(&self, from: &Path, to: &Path) -> Command {
        let mut command = self.run_as(Who::Database, Path::new("cp"));
        command.args(["-a", "--reflink=auto", "--"]);
        command.arg(from.join(".")).arg(to);
        command
    }

    fn let_update(&self, updater: &Updater, _: bool) -> Result<(), Problem> {
        let mut changed = false;
        for (name, text) in UPDATES.into_iter().zip(update_units(updater)) {
            let written = write(&Path::new(UNITS).join(name), &text);
            changed |= written.map_err(|e| Problem::failed("Writing the service", e))?;
        }
        if changed {
            systemctl(&["daemon-reload"])?;
        }
        // Whatever goes on goes on. The service itself starts only when it is needed.
        systemctl(&["enable", "--quiet", UPDATES[0], UPDATES[1], UPDATES[2]])?;
        let action = if changed { "restart" } else { "start" };
        systemctl(&[action, UPDATES[0], UPDATES[1]])
    }

    fn end_updates(&self) -> Result<(), Problem> {
        for name in UPDATES {
            let file = Path::new(UNITS).join(name);
            // Also one whose file somebody removed.
            let mut stops = tool("systemctl");
            let stopped = stops.args(["stop", name]).output();
            if file.exists() {
                done(&format!("Stopping {name}"), stopped)?;
                systemctl(&["disable", "--quiet", name])?;
            }
            gone(fs::remove_file(&file))
                .map_err(|error| Problem::failed("Removing the service", error))?;
            let _ = tool("systemctl").args(["reset-failed", name]).output();
        }
        // When systemd last started the daily look, which it keeps after the timer is gone.
        let stamp = format!("/var/lib/systemd/timers/stamp-{}", UPDATES[1]);
        gone(fs::remove_file(stamp))
            .map_err(|error| Problem::failed("Removing the service", error))?;
        systemctl(&["daemon-reload"])
    }

    fn serve(&self, service: &Service, anew: bool) -> Result<(), Problem> {
        let who = service.who;
        let file = unit_file(who);
        if !file.exists() && !self.is_turned_off(who) {
            // Before the unit, so that a setup that is stopped here leaves none that does not
            // start with the machine. Only once, because somebody may have turned it off since.
            let what = "Letting the service start with the machine";
            let failed = |error| Problem::failed(what, error);
            fs::create_dir_all(WANTED).map_err(failed)?;
            match symlink(&file, wanted(who)) {
                Err(error) if error.kind() != io::ErrorKind::AlreadyExists => {
                    return Err(failed(error));
                }
                _ => {}
            }
        }
        let text = unit_text(&self.layout, service);
        let changed = write(&file, &text);
        let changed = changed.map_err(|e| Problem::failed("Writing the service", e))?;
        // A setup that was stopped may have written it and not come to this.
        let unread = value(&shown(who, "NeedDaemonReload"), "NeedDaemonReload") == "yes";
        if changed || unread {
            systemctl(&["daemon-reload"])?;
        }
        let mut files = vec![file, self.layout.current()];
        files.extend(service.reads.iter().cloned());
        let anew = anew || changed || unread || is_behind(who, &files);
        self.start(who, anew)
    }

    fn end(&self, who: Who) -> Result<(), Problem> {
        // Also one whose file somebody removed while it ran.
        self.stop(who)?;
        let file = unit_file(who);
        if file.exists() {
            systemctl(&["disable", "--quiet", &unit(who)])?;
        }
        let failed = |error| Problem::failed("Removing the service", error);
        gone(fs::remove_file(wanted(who))).map_err(failed)?;
        let was_there = gone(fs::remove_file(&file)).map_err(failed)?;
        // Systemd can still know one that is gone, if whoever removed it was stopped.
        if was_there || value(&shown(who, "LoadState"), "LoadState") != "not-found" {
            systemctl(&["daemon-reload"])?;
        }
        // Otherwise one that failed is listed until the next start.
        forget_failures(who);
        Ok(())
    }

    fn state(&self, who: Who) -> State {
        let said = shown(
            who,
            "LoadState,ActiveState,SubState,NRestarts,ActiveEnterTimestampMonotonic",
        );
        match state(&said, uptime().as_secs()) {
            // Systemd remembers it for as long as something wants it.
            State::Stopped if !unit_file(who).exists() => State::Missing,
            state => state,
        }
    }

    fn start(&self, who: Who, anew: bool) -> Result<(), Problem> {
        // Whoever starts it has mostly just corrected why it failed. `state` counts from here.
        forget_failures(who);
        let started = systemctl(&[if anew { "restart" } else { "start" }, &unit(who)]);
        // What systemctl says is only where to look.
        started.map_err(|problem| why(who).map_or(problem, |why| does_not_start(who, &why)))
    }

    fn stop(&self, who: Who) -> Result<(), Problem> {
        // Also one that does not run. While the machine starts, it may only be waiting for the
        // database, and would start in the middle of what has to happen without it.
        if value(&shown(who, "LoadState"), "LoadState") == "not-found" {
            return Ok(());
        }
        // One that is ending still writes its files. Systemd waits for that.
        systemctl(&["stop", &unit(who)])
    }

    fn starts_by_itself(&self, who: Who) -> bool {
        let mut asks = tool("systemctl");
        asks.args(["is-enabled", "--quiet", &unit(who)]);
        // It complains about one that is gone.
        asks.output().is_ok_and(|output| output.status.success())
    }

    fn let_start(&self, who: Who, by_itself: bool) -> Result<(), Problem> {
        let action = if by_itself { "enable" } else { "disable" };
        systemctl(&[action, "--quiet", &unit(who)])
    }

    fn log(&self, who: Who, lines: u32, follow: bool) -> Command {
        let mut command = tool("journalctl");
        command.args(["--no-pager", "--quiet", "--output", "short-iso"]);
        command.args(["--unit", &unit(who), "--lines", &lines.to_string()]);
        if follow {
            command.arg("--follow");
        }
        command
    }

    fn forget(&self) -> Result<(), Problem> {
        for folder in copies::with_data(&self.layout) {
            // The numbers of our accounts can go to somebody else from now on. The folder keeps
            // everybody out of all that is in it, and `hand_over` sees that it has to go through.
            let kept = gone(std::os::unix::fs::chown(&folder, Some(0), Some(0)));
            kept.map_err(|error| Problem::failed("Keeping the data", error))?;
        }
        // Snowblocks is in the group of the database, so that one goes last.
        for who in [Who::Server, Who::Web, Who::Database] {
            let name = name(who);
            if entry("passwd", name).is_some() {
                let output = tool("userdel").arg(name).output();
                done(&format!("Removing the account {name}"), output)?;
            }
            // It stays behind if somebody else was put into it.
            if entry("group", name).is_some() {
                let output = tool("groupdel").arg(name).output();
                done(&format!("Removing the group {name}"), output)?;
            }
        }
        Ok(())
    }

    fn tailscale(&self) -> Option<PathBuf> {
        let places = ["/usr/bin", "/usr/sbin", "/usr/local/bin", "/snap/bin"];
        let mut programs = places
            .iter()
            .map(|place| Path::new(place).join("tailscale"));
        programs.find(|program| program.is_file())
    }

    fn additions(&self) -> Vec<PathBuf> {
        let units = Who::ALL.map(unit).into_iter();
        let units = units.chain(UPDATES.map(ToOwned::to_owned));
        let folders = units.map(|unit| Path::new(UNITS).join(format!("{unit}.d")));
        folders.filter(|one| one.exists()).collect()
    }
}

/// From what `systemctl show` says. `now` is in seconds, by the clock that systemd uses too.
fn state(said: &str, now: u64) -> State {
    let value = |name| value(said, name);
    let number = |name| value(name).parse::<u64>().unwrap_or_default();
    match (value("ActiveState"), value("SubState")) {
        // It also counts as active in the moment before it ends once more.
        ("active", _)
            if number("NRestarts") > 0
                && now.saturating_sub(number("ActiveEnterTimestampMonotonic") / 1_000_000) < 3 =>
        {
            State::Fails
        }
        ("active" | "reloading", _) => State::Runs,
        ("failed", _) | ("activating", "auto-restart" | "auto-restart-queued") => State::Fails,
        ("activating", _) if number("NRestarts") > 0 => State::Fails,
        ("activating", _) => State::Starts,
        _ if value("LoadState") != "loaded" => State::Missing,
        _ => State::Stopped,
    }
}

/// In bytes, from `/proc/meminfo`.
fn total_memory(text: &str) -> Option<u64> {
    let line = text
        .lines()
        .find_map(|line| line.strip_prefix("MemTotal:"))?;
    let kibibytes: u64 = line.split_whitespace().next()?.parse().ok()?;
    Some(kibibytes * 1024)
}

/// The number of the socket that listens at this port, from `/proc/net/tcp`.
fn listener(sockets: &str, port: u16) -> Option<String> {
    let port = format!(":{port:04X}");
    sockets.lines().skip(1).find_map(|line| {
        let mut fields = line.split_whitespace().skip(1);
        let (address, state) = (fields.next()?, fields.nth(1)?);
        let listens = state == "0A" && address.ends_with(&port);
        listens.then(|| fields.nth(5).map(ToOwned::to_owned))?
    })
}

/// The name of the program with this socket. Only an administrator can look into all of them.
fn owner(socket: &str) -> Option<String> {
    let link = format!("socket:[{socket}]");
    let programs = fs::read_dir("/proc").ok()?.flatten();
    let mut programs = programs.map(|entry| entry.path());
    let has_it = |program: &PathBuf| {
        let open = fs::read_dir(program.join("fd")).ok()?.flatten();
        let mut open = open.filter_map(|file| fs::read_link(file.path()).ok());
        open.find(|to| to.as_os_str() == link.as_str())
    };
    let program = programs.find(|program| has_it(program).is_some())?;
    let name = fs::read_to_string(program.join("comm")).ok()?;
    Some(name.trim().to_owned())
}

/// The unit of a service. It sees only what it needs, and changes only its own data.
fn unit_text(layout: &Layout, service: &Service) -> String {
    let who = service.who;
    let (about, unit, own) = match who {
        Who::Database => (
            "Snowblocks, its PostgreSQL",
            String::new(),
            format!(
                "RuntimeDirectory={}\nRuntimeDirectoryMode=0750\nReadWritePaths={}\n\
                 RestrictAddressFamilies=AF_UNIX\nCapabilityBoundingSet=\n\
                 # Ends the connections and saves everything.\nKillSignal=SIGINT\nKillMode=mixed\n\
                 TimeoutStopSec=120\n",
                layout.socket.file_name().unwrap_or_default().display(),
                layout.database().display(),
            ),
        ),
        Who::Server => (
            "Snowblocks",
            // It also waits by itself. This is so that it ends first.
            format!("Wants={db}\nAfter={db}\n", db = self::unit(Who::Database)),
            format!(
                // The one thing on the disk that it may change. Without the folder it runs too.
                "ReadWritePaths=-{}\n\
                 RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6\nCapabilityBoundingSet=\n",
                layout.requests()[0].display()
            ),
        ),
        Who::Web => (
            "Snowblocks, its Caddy",
            "Wants=network-online.target\nAfter=network-online.target\n".to_owned(),
            format!(
                "Type=notify\nReadWritePaths={}\n\
                 RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK\n\
                 AmbientCapabilities=CAP_NET_BIND_SERVICE\n\
                 CapabilityBoundingSet=CAP_NET_BIND_SERVICE\nLimitNOFILE=1048576\n",
                layout.web().display()
            ),
        ),
    };
    let mut command = service.program.display().to_string();
    for argument in &service.arguments {
        let _ = write!(command, " {}", quoted(argument));
    }
    let mut environment = String::new();
    for (name, value) in &service.environment {
        let _ = writeln!(
            environment,
            "Environment={}",
            quoted(&format!("{name}={value}"))
        );
    }
    let name = name(who);
    let kind = if who == Who::Web { "" } else { "Type=exec\n" };
    format!(
        "# Written by snowblocks setup, which replaces what you change here.
[Unit]
Description={about}
{unit}# It tries again for as long as it takes.
StartLimitIntervalSec=0

[Service]
User={name}
Group={name}
{kind}ExecStart={command}
{environment}Restart=on-failure
RestartSec=2
{own}UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectClock=yes
ProtectControlGroups=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectProc=invisible
LockPersonality=yes
MemoryDenyWriteExecute=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service

[Install]
WantedBy=multi-user.target
"
    )
}

/// The units of the service that updates, in the order of `UPDATES`. It starts again if it is ended
/// halfway, and with the machine, because it is also the one that goes back after a power cut.
fn update_units(updater: &Updater) -> [String; 3] {
    let head = "# Written by snowblocks setup, which replaces what you change here.\n[Unit]\n";
    let mut command = updater.program.display().to_string();
    for argument in &updater.arguments {
        let _ = write!(command, " {}", quoted(argument));
    }
    let mut environment = String::new();
    for (name, value) in &updater.environment {
        let pair = quoted(&format!("{name}={value}"));
        let _ = writeln!(environment, "Environment={pair}");
    }
    let [server, administrator] = &updater.requests;
    [
        format!(
            "{head}Description=Snowblocks, requests for an update\n\n\
             [Path]\nDirectoryNotEmpty={}\nDirectoryNotEmpty={}\n\n\
             [Install]\nWantedBy=paths.target\n",
            server.display(),
            administrator.display()
        ),
        format!(
            "{head}Description=Snowblocks, old copies\n\n\
             [Timer]\nOnCalendar=daily\nRandomizedDelaySec=1h\nPersistent=true\n\n\
             [Install]\nWantedBy=timers.target\n"
        ),
        format!(
            "{head}Description=Snowblocks, its updates\nStartLimitIntervalSec=0\n\n\
             [Service]\nType=exec\nExecStart={command}\n{environment}\
             Restart=on-failure\nRestartSec=2\n\n\
             [Install]\nWantedBy=multi-user.target\n"
        ),
    ]
}

/// As systemd reads one word. A dollar and a percent sign mean something to it.
fn quoted(word: &str) -> String {
    let word = word.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{}\"", word.replace('%', "%%").replace('$', "$$"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_that_listens_is_found_by_its_port() {
        // 127.0.0.1:3001 listens, 10.0.0.5:443 is a connection to somewhere, and :::80 listens.
        let four = "\
  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:0BB9 00000000:0000 0A 00000000:00000000 00:00000000 00000000   998        0 4711 1 0 100 0 0 10 0
   1: 0500000A:01BB 08080808:D431 01 00000000:00000000 00:00000000 00000000     0        0 4712 1 0 20 4 30 10 -1
";
        let six = "\
  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000000000000000000000000000:0050 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 4713 1 0 100 0 0 10 0
";
        assert_eq!(listener(four, 3001).as_deref(), Some("4711"));
        assert_eq!(listener(four, 443), None);
        assert_eq!(listener(six, 80).as_deref(), Some("4713"));
        assert_eq!(listener(six, 443), None);
    }

    #[test]
    fn a_service_that_ends_each_time_does_not_run() {
        let shown = |load, active, sub, restarts, since| {
            let text = format!(
                "LoadState={load}\nActiveState={active}\nSubState={sub}\nNRestarts={restarts}\n\
                 ActiveEnterTimestampMonotonic={since}000000\n"
            );
            state(&text, 1000)
        };
        assert_eq!(shown("loaded", "active", "running", 0, 999), State::Runs);
        // It ended an hour ago and has been fine since.
        assert_eq!(shown("loaded", "active", "running", 4, 900), State::Runs);
        assert_eq!(shown("loaded", "active", "running", 4, 999), State::Fails);
        let between = shown("loaded", "activating", "auto-restart", 4, 0);
        assert_eq!(between, State::Fails);
        // Systemd takes a moment to start it once more.
        assert_eq!(shown("loaded", "activating", "start", 4, 0), State::Fails);
        assert_eq!(shown("loaded", "failed", "failed", 0, 0), State::Fails);
        assert_eq!(shown("loaded", "activating", "start", 0, 0), State::Starts);
        assert_eq!(shown("loaded", "inactive", "dead", 0, 0), State::Stopped);
        assert_eq!(shown("not-found", "inactive", "dead", 0, 0), State::Missing);
        // Its file is gone, and it still runs.
        assert_eq!(shown("not-found", "active", "running", 0, 1), State::Runs);
        assert_eq!(state("", 1000), State::Missing);
    }

    #[test]
    fn a_log_says_why_a_service_ended() {
        let refused = "\
Starting snowblocks.service - Snowblocks...
snowblocks.service: Main process exited, code=exited, status=216/GROUP
snowblocks.service: Failed with result 'exit-code'.
Failed to start snowblocks.service - Snowblocks.
";
        assert_eq!(
            reason(refused).as_deref(),
            Some("snowblocks.service: Main process exited, code=exited, status=216/GROUP")
        );
        let ended = "\
Error: adapting config using caddyfile: unrecognized directive: nonsense
snowblocks-web.service: Main process exited, code=exited, status=1/FAILURE
snowblocks-web.service: Failed with result 'exit-code'.
Failed to start snowblocks-web.service - Snowblocks, its Caddy.
snowblocks-web.service: Scheduled restart job, restart counter is at 1.
Stopped snowblocks-web.service - Snowblocks, its Caddy.
";
        let said = reason(ended).unwrap();
        assert!(said.starts_with("Error: adapting config"), "{said}");
        assert_eq!(
            reason("Starting snowblocks.service - Snowblocks...\n"),
            None
        );
    }
}
