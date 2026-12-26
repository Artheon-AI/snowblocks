//! Finds out whether setup can work here, before anything is changed.
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use snowblocks_release::{Part, Release, Releases, Version};

use crate::plan::{Connect, Plan};
use crate::system::{Kind, System, Who};
use crate::{Problem, reach, tailscale};

/// For the data of a new server and what it writes until somebody looks.
const ROOM_FOR_DATA: u64 = 1_000_000_000;

/// What is here before setup changes anything.
#[derive(Debug)]
pub struct Found {
    /// What an earlier setup was told, also if it was stopped.
    pub plan: Option<Plan>,
    /// The version that runs here.
    pub version: Option<Version>,
    /// There is a database, which stays whatever happens.
    pub has_data: bool,
    /// The public address of this machine, if it knows it itself.
    pub public_address: Option<std::net::Ipv4Addr>,
    /// What will be downloaded. None if all of it is here.
    pub release: Option<Release>,
}

/// Look at the system, at an earlier installation and at what there is to download. `running` is
/// the version of this program.
///
/// # Errors
/// Says what is in the way, whatever the answer to the question will be.
pub async fn look(system: &dyn System, running: &Version) -> Result<Found, Problem> {
    let layout = system.layout();
    system.check()?;
    let plan = Plan::read(&layout.record())?;
    let version = layout.version();
    let release = if layout.has_programs() {
        None
    } else {
        let release = to_download(running, version.as_ref()).await?;
        let file = release.file(Part::Server).map_err(refused)?;
        system.check_age(&file.needs)?;
        // The download, and what is in it.
        let programs = file.size + file.unpacked;
        check_space(&[(&layout.programs, programs), (&layout.data, ROOM_FOR_DATA)])?;
        Some(release)
    };
    Ok(Found {
        plan,
        version,
        has_data: layout.database().exists(),
        public_address: reach::own_address(),
        release,
    })
}

async fn to_download(running: &Version, installed: Option<&Version>) -> Result<Release, Problem> {
    let releases = Releases::known().map_err(refused)?;
    let release = releases.newest(running).await.map_err(refused)?;
    let newest = &release.version;
    if let Some(installed) = installed.filter(|version| *version != newest) {
        return Err(Problem::new(
            "programs_missing",
            format!(
                "Programs of version {installed} are missing here, and only {newest} can be downloaded."
            ),
            "Your data is not touched. Update the server, or copy the programs of this version \
             back.",
        ));
    }
    // Each version knows how to set up itself.
    if newest != running {
        return Err(Problem::new(
            "newer_version",
            format!(
                "Snowblocks {newest} is out, and this program is {running}. A server is set up by the program of its own version."
            ),
            "Get the new one in the way in which you got this one, then run setup again.",
        ));
    }
    Ok(release)
}

#[expect(clippy::needless_pass_by_value, reason = "it is given to map_err")]
pub(crate) fn refused(refusal: snowblocks_release::Refusal) -> Problem {
    use snowblocks_release::Refusal::{Disk, NoAnswer, NoPackage};
    let (error, next) = match &refusal {
        NoAnswer(_) => (
            "no_releases",
            "Check that this machine can open github.com, then run setup again.",
        ),
        NoPackage { .. } => (
            "unsupported_system",
            "A server runs on Linux on x86-64 and ARM (64 bit), and on a Mac with Apple silicon.",
        ),
        Disk(_) => ("no_download", "Make room, then run setup again."),
        _ => (
            "release_refused",
            "Do not use it. Try again later, and report it if it stays like this.",
        ),
    };
    Problem::new(error, refusal.to_string(), next)
}

/// Folders on the same disk share its space.
fn check_space(needed: &[(&Path, u64)]) -> Result<(), Problem> {
    let mut disks: Vec<(u64, PathBuf, u64)> = Vec::new();
    for (folder, bytes) in needed {
        let there = folder.ancestors().find(|folder| folder.exists());
        let there = there.unwrap_or(Path::new("/"));
        let disk = fs::metadata(there).map_or(0, |found| found.dev());
        match disks.iter_mut().find(|(known, ..)| *known == disk) {
            Some((.., sum)) => *sum += bytes,
            None => disks.push((disk, there.to_owned(), *bytes)),
        }
    }
    for (_, folder, needed) in disks {
        let Ok(disk) = rustix::fs::statvfs(&folder) else {
            continue;
        };
        let left = disk.f_bavail.saturating_mul(disk.f_frsize);
        if left < needed {
            return Err(Problem::new(
                "too_little_space",
                format!(
                    "Snowblocks needs {} of free space, and {} has {}.",
                    amount(needed),
                    folder.display(),
                    amount(left)
                ),
                "Make room, then run setup again.",
            ));
        }
    }
    Ok(())
}

/// Such as `1.2 GB`.
#[expect(clippy::cast_precision_loss, reason = "only one digit is shown")]
pub(crate) fn amount(bytes: u64) -> String {
    let mega = bytes as f64 / 1e6;
    if mega < 1000.0 {
        format!("{mega:.0} MB")
    } else {
        format!("{:.1} GB", mega / 1000.0)
    }
}

/// Whether the ports that this plan needs are there for it.
///
/// # Errors
/// Says who has one of them, and the way out.
pub fn check_ports(system: &dyn System, plan: &Plan, before: Option<&Plan>) -> Result<(), Problem> {
    let direct = |plan: &Plan| matches!(plan.connect, Connect::Direct { .. });
    if !(system.runs(Who::Server) && before.is_some_and(|before| before.port == plan.port))
        && let Some(name) = system.holds_port(plan.port)
    {
        return Err(taken(
            plan.port,
            name.as_deref(),
            "Choose another one with --port, such as --port 3080.",
        ));
    }
    if direct(plan) && !(system.runs(Who::Web) && before.is_some_and(direct)) {
        for port in [80, 443] {
            if let Some(name) = system.holds_port(port) {
                return Err(taken(
                    port,
                    name.as_deref(),
                    "People connect there, so Snowblocks needs it. Stop that program. Or if it is \
                     a proxy that you want to keep, let it lead to Snowblocks: run setup with \
                     --proxy and the address that people will open.",
                ));
            }
        }
    }
    if let Connect::Tailscale { address } = &plan.connect {
        tailscale::check(system, address, &plan.own_address())?;
    }
    Ok(())
}

/// The answers to the question how people will connect.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum How {
    Direct,
    Tailscale,
    Local,
}

/// The answer that fits this machine, before anybody chose. Changes nothing.
pub fn suggested(system: &dyn System, found: &Found, port: u16) -> How {
    let kind = system.kind();
    // Asked only where it matters, because it takes a moment.
    let is_ready = || {
        let address = tailscale::address(system, tailscale::HTTPS);
        address.is_ok_and(|address| {
            let plan = Plan {
                connect: Connect::Tailscale { address },
                port,
            };
            check_ports(system, &plan, None).is_ok()
        })
    };
    fits(kind, found.public_address.is_some(), is_ready)
}

/// A laptop goes away with whoever carries it, so nobody else should depend on it. Tailscale is for
/// a machine that stays, and only once it works there.
fn fits(kind: Kind, is_public: bool, has_tailscale: impl FnOnce() -> bool) -> How {
    match kind {
        Kind::Laptop => How::Local,
        _ if is_public => How::Direct,
        _ if has_tailscale() => How::Tailscale,
        // Many of those that somebody rents do not know their public address.
        Kind::Server => How::Direct,
        Kind::Desktop => How::Local,
    }
}

fn taken(port: u16, name: Option<&str>, next: &str) -> Problem {
    let who = name.map_or_else(|| "another program".to_owned(), ToOwned::to_owned);
    Problem::new(
        "port_in_use",
        format!("Port {port} of this machine is in use by {who}."),
        next,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answer_that_fits_is_chosen_at_first() {
        let fits = |kind, is_public, has| fits(kind, is_public, || has);
        // Whatever else is true, a laptop stays by itself.
        for is_public in [true, false] {
            assert_eq!(fits(Kind::Laptop, is_public, true), How::Local);
        }
        assert_eq!(fits(Kind::Desktop, false, true), How::Tailscale);
        assert_eq!(fits(Kind::Desktop, false, false), How::Local);
        assert_eq!(fits(Kind::Server, false, true), How::Tailscale);
        assert_eq!(fits(Kind::Server, false, false), How::Direct);
        assert_eq!(fits(Kind::Server, true, true), How::Direct);
    }
}
