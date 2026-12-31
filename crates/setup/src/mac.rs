//! A Mac with launchd. A server for others belongs to the machine: its services start before
//! anybody logs in, each with an account of its own. The same can belong to one person, without an
//! administrator. Then it starts when that person logs in, and runs as them.
use std::fs;
use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use snowblocks_release::Needs;

use crate::Problem;
use crate::copies;
use crate::files::made_by;
use crate::launchd::{Definition, Launchd, Runs, is_behind, tool};
use crate::mac_accounts::{self, NAMES, name, user};
use crate::remnant;
use crate::steps::finish;
use crate::system::{
    Kind, Layout, Service, State, System, Updater, Who, as_account, give, gone, parts,
};

/// A path to a socket is not longer than this, which the system decides.
const LONGEST_SOCKET: usize = 103;
/// What PostgreSQL calls its socket.
pub(crate) const SOCKET: &str = ".s.PGSQL.5432";
/// The service that keeps the logs small.
const LOGS: &str = "logs";
/// The service that updates.
const UPDATES: &str = "update";
/// Launchd adds to a log forever. This keeps the last part of a large one and what comes after it.
/// The programs go on writing to the same file.
const TRIM: &str = r#"find "$1" -name '*.log' -size +10485760c -exec sh -c 'cp -p "$1" "$1.1" && : >"$1"' sh {} \;"#;

pub struct Mac {
    layout: Layout,
    launchd: Launchd,
    logs: PathBuf,
    /// The home of the person that all of it belongs to. None if it belongs to the machine.
    home: Option<PathBuf>,
}

impl Default for Mac {
    /// For everybody, which needs an administrator.
    fn default() -> Self {
        Self::at(
            Path::new("/Library/Application Support/Snowblocks"),
            Path::new("/Library/LaunchDaemons"),
            "system".to_owned(),
            "ai.artheon.snowblocks.server".to_owned(),
            None,
        )
    }
}

impl Mac {
    /// For one person alone. `label` tells it from others on the same machine, such as
    /// `com.example.snowblocks`. It is the name of its folder and the start of its services' names.
    pub fn for_person(label: &str, home: &Path) -> Self {
        let user = rustix::process::getuid().as_raw();
        Self::at(
            &home.join("Library/Application Support").join(label),
            &home.join("Library/LaunchAgents"),
            format!("gui/{user}"),
            label.to_owned(),
            Some(home.to_owned()),
        )
    }

    fn at(
        folder: &Path,
        starts: &Path,
        domain: String,
        prefix: String,
        home: Option<PathBuf>,
    ) -> Self {
        Self {
            layout: Layout {
                programs: folder.join("programs"),
                data: folder.join("data"),
                settings: folder.join("settings"),
                // Short, because the whole path has to be. It stays when the machine is off,
                // because nobody makes it again before PostgreSQL starts.
                socket: folder.join("run"),
                whole: Some(folder.to_owned()),
            },
            launchd: Launchd {
                domain,
                prefix,
                starts: starts.to_owned(),
                rests: folder.join("resting"),
            },
            logs: folder.join("logs"),
            home,
        }
    }

    fn is_shared(&self) -> bool {
        self.home.is_none()
    }

    fn log_file(&self, name: &str) -> PathBuf {
        self.logs.join(format!("{name}.log"))
    }

    /// The log of a service, for nobody else. Launchd would make one that everybody can read.
    fn private_log(&self, who: Who) -> io::Result<PathBuf> {
        let file = self.log_file(who.name());
        fs::File::options().append(true).create(true).open(&file)?;
        fs::set_permissions(&file, fs::Permissions::from_mode(0o600))?;
        if let Some((user, group)) = self.is_shared().then(|| user(name(who))).flatten() {
            std::os::unix::fs::chown(&file, Some(user), Some(group))?;
        }
        Ok(file)
    }

    /// Somebody decided that our services do not start by themselves, so a new one does not either.
    fn is_turned_off(&self) -> bool {
        let all = Who::ALL.into_iter().map(Who::name);
        let mut there = all
            .filter(|name| self.launchd.definition(name).is_some())
            .peekable();
        there.peek().is_some() && there.all(|name| !self.launchd.starts_by_itself(name))
    }

    /// What others put where this would. Only without a record of an earlier setup.
    fn strangers(&self) -> Vec<String> {
        let names = Who::ALL.into_iter().map(Who::name).chain([LOGS, UPDATES]);
        let files = names.flat_map(|name| self.launchd.places(name));
        let files = files.chain([self.layout.programs.clone()]);
        let files = files.filter(|file| file.symlink_metadata().is_ok());
        let mut found: Vec<_> = files.map(|file| file.display().to_string()).collect();
        if self.is_shared() {
            for (kind, called) in [("Users", "account"), ("Groups", "group")] {
                let there = NAMES
                    .into_iter()
                    .filter(|name| mac_accounts::exists(kind, name));
                found.extend(there.map(|name| format!("the {called} {name}")));
            }
        }
        found
    }

    /// A folder of ours, for this account and for whoever `mode` lets in.
    fn folder(&self, folder: &Path, who: Option<Who>, mode: u32) -> io::Result<()> {
        fs::create_dir_all(folder)?;
        if let Some(who) = who {
            self.hand_over(folder, who)?;
        }
        fs::set_permissions(folder, fs::Permissions::from_mode(mode))
    }

    fn keep_logs_small(&self) -> Result<(), Problem> {
        let logs = self.logs.display().to_string();
        let words = ["/bin/sh", "-c", TRIM, "sh", &logs];
        let definition = Definition {
            command: words.map(ToOwned::to_owned).to_vec(),
            log: PathBuf::from("/dev/null"),
            runs: Runs::Every(3600),
            ..Definition::default()
        };
        self.launchd.define(LOGS, &definition, true)?;
        // Launchd knows it, although nothing runs between two times.
        if !self.launchd.is_known(LOGS) {
            self.launchd.start(LOGS, true)?;
        }
        Ok(())
    }
}

impl System for Mac {
    fn layout(&self) -> &Layout {
        &self.layout
    }

    fn kind(&self) -> Kind {
        let said = tool("pmset").args(["-g", "batt"]).output();
        let said = said.map_or_default(|output| output.stdout);
        if String::from_utf8_lossy(&said).contains("InternalBattery") {
            Kind::Laptop
        } else {
            Kind::Desktop
        }
    }

    fn needs_administrator(&self) -> bool {
        self.is_shared()
    }

    fn check(&self) -> Result<(), Problem> {
        let socket = self.layout.socket.join(SOCKET);
        if socket.as_os_str().len() > LONGEST_SOCKET {
            return Err(Problem::new(
                "path_too_long",
                format!(
                    "The path {} is longer than a Mac allows for its database.",
                    socket.display()
                ),
                "Use an account whose home folder has a shorter path.",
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
        let Some(needed) = &needs.macos else {
            return Ok(());
        };
        let found = finish(
            "Asking for the version of macOS",
            tool("sw_vers").arg("-productVersion").output(),
        )?;
        if parts(&found) >= parts(needed) {
            return Ok(());
        }
        Err(Problem::new(
            "system_too_old",
            format!(
                "This system is too old. Snowblocks needs macOS {needed}, and this is {found}."
            ),
            "Update macOS, then try again.",
        ))
    }

    fn holds_port(&self, port: u16) -> Option<Option<String>> {
        if !is_taken(port) {
            return None;
        }
        let mut asks = tool("lsof");
        asks.args(["-nP", &format!("-iTCP:{port}"), "-sTCP:LISTEN", "-Fc"]);
        let said = asks.output().map_or_default(|output| output.stdout);
        let said = String::from_utf8_lossy(&said);
        let mut names = said.lines().filter_map(|line| line.strip_prefix('c'));
        Some(names.next().map(ToOwned::to_owned))
    }

    fn account(&self, who: Who) -> String {
        if self.is_shared() {
            return name(who).to_owned();
        }
        let output = tool("id").arg("-un").output();
        finish("Asking for the account", output).unwrap_or_default()
    }

    fn prepare(&self) -> Result<(), Problem> {
        if self.is_shared() && !mac_accounts::are_whole() {
            // What runs keeps the numbers it had when it started, and these can change now.
            for who in Who::ALL.into_iter().rev() {
                self.stop(who)?;
            }
            mac_accounts::complete()?;
        }
        let failed = |error| Problem::failed("Making the folders", error);
        let layout = &self.layout;
        for open in [&layout.programs, &layout.data, &self.logs] {
            self.folder(open, None, 0o755).map_err(failed)?;
        }
        self.folder(&layout.web(), Some(Who::Web), 0o700)
            .map_err(failed)?;
        // Snowblocks is in the group of the database.
        self.folder(&layout.socket, Some(Who::Database), 0o750)
            .map_err(failed)?;
        if crate::files::prepare_files(layout).map_err(failed)? {
            self.hand_over(&layout.files(), Who::Server)
                .map_err(failed)?;
        }
        let database = layout.database();
        // From an installation that was removed, whose user had another number.
        if database.exists() {
            // A link can lead to a folder with other things, which stay with whoever has them.
            made_by(&database).map_err(|error| Problem::failed("Reading the database", error))?;
            self.hand_over(&database, Who::Database).map_err(failed)?;
        }
        let [server, administrator] = layout.requests();
        self.folder(&server, Some(Who::Server), 0o700)
            .map_err(failed)?;
        self.folder(&administrator, None, 0o755).map_err(failed)?;
        self.keep_logs_small()
    }

    fn run_as(&self, who: Who, program: &Path) -> Command {
        let mut command = if self.is_shared() {
            let mut command = as_account(name(who), program);
            command.env("HOME", "/var/empty");
            command
        } else {
            Command::new(program)
        };
        // The folder of whoever runs setup may be closed to it.
        command.current_dir("/").env("LC_ALL", "C");
        command
    }

    fn hand_over(&self, folder: &Path, who: Who) -> io::Result<()> {
        if self.is_shared() {
            let missing = || io::Error::other(format!("there is no account {}", name(who)));
            give(
                || tool("chown"),
                folder,
                user(name(who)).ok_or_else(missing)?,
            )?;
        }
        fs::set_permissions(folder, fs::Permissions::from_mode(0o700))
    }

    fn copy(&self, from: &Path, to: &Path) -> Command {
        let mut command = self.run_as(Who::Database, Path::new("/bin/cp"));
        // As a clone. On a disk that has none, it copies.
        command.args(["-c", "-p", "-R"]);
        command.arg(from.join(".")).arg(to);
        command
    }

    fn let_update(&self, updater: &Updater, within: bool) -> Result<(), Problem> {
        let log = self.log_file(UPDATES);
        let made = fs::File::options().append(true).create(true).open(&log);
        made.and_then(|file| file.set_permissions(fs::Permissions::from_mode(0o600)))
            .map_err(|error| Problem::failed("Making the log", error))?;
        let mut environment = updater.environment.clone();
        if let Some(home) = &self.home {
            // It finds its folder by these.
            environment.push(("HOME", home.display().to_string()));
            environment.push((crate::OWN_SERVER, self.launchd.prefix.clone()));
        }
        let program = updater.program.display().to_string();
        let definition = Definition {
            command: [&[program][..], &updater.arguments].concat(),
            environment,
            log,
            runs: Runs::ForRequests(86_400, updater.requests.clone()),
            ..Definition::default()
        };
        if within {
            return self.launchd.define_own(UPDATES, &definition).map(|_| ());
        }
        self.launchd.define(UPDATES, &definition, true)?;
        if !self.launchd.is_known(UPDATES) {
            self.launchd.start(UPDATES, true)?;
        }
        Ok(())
    }

    fn end_updates(&self) -> Result<(), Problem> {
        self.launchd.end(UPDATES)
    }

    fn serve(&self, service: &Service, anew: bool) -> Result<(), Problem> {
        let who = service.who;
        let program = service.program.display().to_string();
        let mut environment = service.environment.clone();
        let log = self.private_log(who);
        let log = log.map_err(|error| Problem::failed("Making the log", error))?;
        // Without it PostgreSQL asks the system for a language, and refuses to start after that.
        environment.push(("LC_ALL", "C".to_owned()));
        let mut command = [&[program][..], &service.arguments].concat();
        if who == Who::Database && !self.is_shared() {
            let layout = &self.layout;
            let ours = layout.program("bin/snowblocks");
            command = remnant::command(&ours, &layout.database(), &layout.socket, &command);
        }
        let definition = Definition {
            command,
            environment,
            account: self.is_shared().then(|| name(who)),
            log,
            runs: Runs::Always,
        };
        let by_itself = !self.is_turned_off();
        if !self.launchd.is_defined(who.name(), &definition) {
            // Here, because launchd alone would wait until everybody has left the database.
            self.stop(who)?;
            self.launchd.define(who.name(), &definition, by_itself)?;
        }
        let mut files = vec![self.layout.current()];
        files.extend(service.reads.iter().cloned());
        let started = self.launchd.started(who.name());
        self.start(who, anew || is_behind(started, &files))
    }

    fn end(&self, who: Who) -> Result<(), Problem> {
        self.stop(who)?;
        self.launchd.end(who.name())
    }

    fn state(&self, who: Who) -> State {
        self.launchd.state(who.name())
    }

    fn start(&self, who: Who, anew: bool) -> Result<(), Problem> {
        // One that is ending can take long, and this makes it end soon.
        if anew || !matches!(self.state(who), State::Runs | State::Starts) {
            self.stop(who)?;
        }
        self.launchd.start(who.name(), anew)
    }

    fn stop(&self, who: Who) -> Result<(), Problem> {
        if who == Who::Database {
            // Launchd only knows SIGTERM, for which PostgreSQL waits until everybody has left.
            // This ends the connections. It ends without a failure, so launchd does not start it.
            self.launchd.signal(who.name(), "SIGINT");
        }
        self.launchd.stop(who.name())
    }

    fn starts_by_itself(&self, who: Who) -> bool {
        self.launchd.starts_by_itself(who.name())
    }

    fn let_start(&self, who: Who, by_itself: bool) -> Result<(), Problem> {
        self.launchd.let_start(who.name(), by_itself)
    }

    fn log(&self, who: Who, lines: u32, follow: bool) -> Command {
        let mut command = tool("tail");
        command.args(["-n", &lines.to_string()]);
        if follow {
            // Also when it is emptied.
            command.arg("-F");
        }
        command.arg(self.log_file(who.name()));
        command
    }

    fn forget(&self) -> Result<(), Problem> {
        self.launchd.end(LOGS)?;
        let failed = |error| Problem::failed("Removing the logs", error);
        for name in Who::ALL.map(Who::name).into_iter().chain([UPDATES]) {
            let log = self.log_file(name);
            gone(fs::remove_file(&log)).map_err(failed)?;
            gone(fs::remove_file(log.with_extension("log.1"))).map_err(failed)?;
        }
        // PostgreSQL leaves them if it was ended by force.
        for file in [SOCKET.to_owned(), format!("{SOCKET}.lock")] {
            gone(fs::remove_file(self.layout.socket.join(file))).map_err(failed)?;
        }
        for folder in [&self.logs, &self.layout.socket, &self.launchd.rests] {
            // What somebody else put there stays, and is named at the end.
            let _ = fs::remove_dir(folder);
        }
        if self.is_shared() {
            for folder in copies::with_data(&self.layout) {
                // The numbers of our accounts can go to somebody else from now on.
                let kept = gone(std::os::unix::fs::chown(&folder, Some(0), Some(0)));
                kept.map_err(|error| Problem::failed("Keeping the data", error))?;
            }
            mac_accounts::remove()?;
        }
        Ok(())
    }

    fn tailscale(&self) -> Option<PathBuf> {
        let places = if self.is_shared() {
            // The last one is in the app, for whoever did not install its command line.
            let known = [
                "/usr/local/bin/tailscale",
                "/opt/homebrew/bin/tailscale",
                "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
            ];
            known.map(PathBuf::from).to_vec()
        } else {
            let path = std::env::var_os("PATH").unwrap_or_default();
            let folders = std::env::split_paths(&path);
            folders.map(|folder| folder.join("tailscale")).collect()
        };
        places.into_iter().find(|program| program.is_file())
    }

    fn tailscale_is_an_app(&self) -> bool {
        // Whoever runs it without the app installed this service of the machine for it.
        !Path::new("/Library/LaunchDaemons/com.tailscale.tailscaled.plist").exists()
    }

    fn additions(&self) -> Vec<PathBuf> {
        Vec::new()
    }
}

/// Whether a program has this port, at whichever address of the machine. It asks the system for the
/// port and gives it back, without listening. `lsof` tells only an administrator about all
/// programs, and `netstat` says nothing at all to some of those that start it.
fn is_taken(port: u16) -> bool {
    use rustix::net::{AddressFamily, SocketType, bind, socket, sockopt};
    let at = |address: SocketAddr| {
        let family = if address.is_ipv4() {
            AddressFamily::INET
        } else {
            AddressFamily::INET6
        };
        let socket = socket(family, SocketType::STREAM, None)?;
        // As every server does. Otherwise a connection that has just ended counts too.
        sockopt::set_socket_reuseaddr(&socket, true)?;
        bind(&socket, &address)
    };
    let addresses: [IpAddr; 4] = [
        Ipv4Addr::UNSPECIFIED.into(),
        Ipv4Addr::LOCALHOST.into(),
        Ipv6Addr::UNSPECIFIED.into(),
        Ipv6Addr::LOCALHOST.into(),
    ];
    let taken = |ip| at(SocketAddr::new(ip, port)) == Err(rustix::io::Errno::ADDRINUSE);
    addresses.into_iter().any(taken)
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn it_names_who_holds_a_port() {
        // At an address of IPv6 the system gives out a port that a program has at one of IPv4, and the
        // other way round. This one is nobody's at both.
        let given = |_| {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        let mut given = (0..u16::MAX).map(given);
        let port = given.find(|port| !is_taken(*port)).unwrap();
        for address in ["127.0.0.1", "0.0.0.0", "::", "::1"] {
            let ip: IpAddr = address.parse().unwrap();
            let listener = std::net::TcpListener::bind((ip, port)).unwrap();
            let name = Mac::default().holds_port(port).unwrap().unwrap();
            assert!(name.starts_with("snowblocks_setup"), "{address}: {name}");
            drop(listener);
            // A program that another test just starts has it too, until it really begins.
            let mut tries = 0..100;
            while tries.next().is_some() && Mac::default().holds_port(port).is_some() {
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            assert_eq!(Mac::default().holds_port(port), None, "{address}");
        }
    }

    /// The part of a large log that is kept, and that the program goes on in the same file.
    #[test]
    fn a_large_log_is_made_small() {
        use std::io::Write as _;
        let folder = std::env::temp_dir().join(format!("snowblocks-logs-{}", std::process::id()));
        fs::create_dir(&folder).unwrap();
        let open = |name: &str| {
            let file = folder.join(name);
            fs::File::options().append(true).create(true).open(file)
        };
        let (mut large, mut small) = (open("one.log").unwrap(), open("two.log").unwrap());
        large.write_all(&vec![b'x'; 10_485_761]).unwrap();
        small.write_all(b"before\n").unwrap();
        let mut trims = tool("sh");
        assert!(
            trims
                .args(["-c", TRIM, "sh"])
                .arg(&folder)
                .status()
                .unwrap()
                .success()
        );
        large.write_all(b"after\n").unwrap();
        let length = |name: &str| fs::metadata(folder.join(name)).unwrap().len();
        let read = (length("one.log.1"), length("one.log"), length("two.log"));
        let count = fs::read_dir(&folder).unwrap().count();
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!((read, count), ((10_485_761, 6, 7), 3));
    }
}
