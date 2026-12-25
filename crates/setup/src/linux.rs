//! Linux with systemd: three units, each with a user of its own.
use std::fmt::Write as _;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::{fs, io};

use snowblocks_release::Needs;

use crate::Problem;
use crate::files::write;
use crate::look::amount;
use crate::steps::finish;
use crate::system::{Layout, Service, System, Who};

/// It runs in half of this. The smallest servers that providers sell have 512 MB, of which the
/// kernel keeps a part for itself.
const LEAST_MEMORY: u64 = 400_000_000;
const UNITS: &str = "/etc/systemd/system";
const ALL: [Who; 3] = [Who::Database, Who::Server, Who::Web];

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

/// The numbers of a user and its group, and whether it is one of a person.
fn user(name: &str) -> Option<(u32, u32, bool)> {
    let output = tool("getent").args(["passwd", name]).output().ok()?;
    let line = String::from_utf8(output.stdout).ok()?;
    let mut fields = line.trim().split(':').skip(2);
    let mut number = || fields.next()?.parse::<u32>().ok();
    let (user, group) = (number()?, number()?);
    Some((user, group, user >= 1000))
}

impl Linux {
    /// What others put where this would. Only without a record of an earlier setup.
    fn strangers(&self) -> Vec<String> {
        let files = ALL
            .into_iter()
            .map(unit_file)
            .chain([self.layout.programs.clone()]);
        let files = files.filter(|file| file.symlink_metadata().is_ok());
        let mut found: Vec<_> = files.map(|file| file.display().to_string()).collect();
        let people = ALL.into_iter().map(name);
        let people = people.filter(|name| user(name).is_some_and(|(.., person)| person));
        found.extend(people.map(|name| format!("the account {name}")));
        found
    }
}

impl System for Linux {
    fn layout(&self) -> &Layout {
        &self.layout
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
        Err(Problem::new(
            "other_installation",
            format!(
                "Something else that is called Snowblocks is on this machine: {}.",
                strangers.join(", ")
            ),
            "Setup did not make it and does not touch it. Move it away if you do not need it, then \
             run setup again.",
        ))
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
        for who in ALL {
            let name = name(who);
            if user(name).is_none() {
                let mut useradd = tool("useradd");
                useradd.args(["--system", "--user-group", "--no-create-home"]);
                useradd.args(["--home-dir", "/nonexistent"]);
                useradd.args(["--shell", "/usr/sbin/nologin", name]);
                done(&format!("Making the account {name}"), useradd.output())?;
            }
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
        Ok(())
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
        let (user, group, _) = user(name(who)).ok_or_else(missing)?;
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

    fn serve(&self, service: &Service, anew: bool) -> Result<(), Problem> {
        let who = service.who;
        let file = unit_file(who);
        let is_new = !file.exists();
        let text = unit_text(&self.layout, service);
        let changed = write(&file, &text);
        let changed = changed.map_err(|e| Problem::failed("Writing the service", e))?;
        if changed {
            systemctl(&["daemon-reload"])?;
        }
        let unit = unit(who);
        // Only once, because somebody may have turned it off since.
        if is_new {
            systemctl(&["enable", "--quiet", &unit])?;
        }
        let action = if anew || changed { "restart" } else { "start" };
        systemctl(&[action, &unit])
    }

    fn end(&self, who: Who) -> Result<(), Problem> {
        let file = unit_file(who);
        if !file.exists() {
            return Ok(());
        }
        systemctl(&["disable", "--now", "--quiet", &unit(who)])?;
        fs::remove_file(&file).map_err(|e| Problem::failed("Removing the service", e))?;
        systemctl(&["daemon-reload"])
    }

    fn runs(&self, who: Who) -> bool {
        let mut asks = tool("systemctl");
        asks.args(["is-active", "--quiet", &unit(who)]);
        asks.status().is_ok_and(|status| status.success())
    }

    fn log(&self, who: Who) -> String {
        format!("sudo journalctl -u {} -n 50", name(who))
    }
}

/// The numbers of a version, such as 2.36.
fn parts(version: &str) -> Vec<u32> {
    let numbers = version.split('.').map(|part| part.parse().unwrap_or(0));
    numbers.collect()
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
            "RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6\nCapabilityBoundingSet=\n".to_owned(),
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
    fn versions_are_numbers() {
        assert!(parts("2.36") > parts("2.9"));
        assert!(parts("2.36") >= parts("2.36"));
        assert!(parts("2.35") < parts("2.36"));
    }
}
