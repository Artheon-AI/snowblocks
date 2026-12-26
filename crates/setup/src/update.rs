//! Brings a server to the newest version, or gets the old one back with all data.
//!
//! A service of its own does the work, because whoever asked may be gone long before it is done.
//! It is the program of the version that ran before, until the new one is open to everybody. So a
//! new version that does not work is never what has to go back.
//!
//! Each step says in `progress` that it begins before it does anything. Whoever finds an update
//! that nobody works on knows from that alone what to do, see `go_on`:
//!
//! - **Until `Opening` it goes back.** Nobody could write anything meanwhile, because the server
//!   keeps everybody out, also after the machine was off. So the copy has all there is.
//! - **From `Opening` on it goes forward**, whatever happens. Nothing goes back by itself once
//!   somebody could have written.
use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, SystemTime};

use serde::Deserialize;
use snowblocks_release::{Part, Releases, Version};
use tokio::time::{Instant, sleep};

use crate::Problem;
use crate::care::is_a_version;
use crate::copies;
use crate::files::{UPDATE, inside, made_by, remove};
use crate::look::{check_space, refused};
use crate::plan::{Connect, Plan};
use crate::progress::{Reason, Stage, Update, now};
use crate::reach::has_certificate;
use crate::steps::{PAUSE, caddy, certified, database, finish, lead, only_one, server};
use crate::system::{Layout, System, Updater, Who, installed};

/// What the command line calls the two things that only programs ask it for. Programs of other
/// versions use these words too.
pub const UPDATER: &str = "updater";
pub const WORK: &str = "work";
pub const SWITCH: &str = "switch";

/// For what the new version adds to the database, and for the log of it.
const ROOM_FOR_CHANGES: u64 = 500_000_000;
/// Longer than the slowest of its steps may take.
const SWITCHING: Duration = Duration::from_mins(25);
/// Whoever asks again and again gets an answer not more often than this.
const LEAST: Duration = Duration::from_secs(4);
/// How long another command may take to say where the releases are.
const DECIDING: Duration = Duration::from_secs(10);
/// How long the service may take to notice that somebody asked.
const NOTICING: Duration = Duration::from_secs(60);
/// It is written once more so often, if the disk does not take it.
const TRIES: u32 = 20;

/// How far the update is, or how the last one ended. None if there was none.
///
/// # Errors
/// Fails if nobody can tell.
pub fn last_update(system: &dyn System) -> Result<Option<Update>, Problem> {
    Update::read(&system.layout().setting(UPDATE))
}

/// Whatever else changes the server has to wait until it is one version again.
pub(crate) fn check_finished(layout: &Layout) -> Result<(), Problem> {
    let update = Update::read(&layout.setting(UPDATE))?;
    if update.is_none_or(|update| !update.is_unfinished()) {
        return Ok(());
    }
    Err(Problem::new(
        "updating",
        "Snowblocks is being updated.",
        "Wait until that is done, then run this again. If it takes longer than some minutes, \
         snowblocks server update finishes it or goes back.",
    ))
}

/// Let the version that runs look after this server. Not while an update is unfinished.
pub(crate) fn keep(layout: &Layout) -> Result<(), Problem> {
    let current = fs::read_link(layout.current());
    let current = current.map_err(|error| Problem::failed("Reading the version", error))?;
    lead(&layout.keeper(), &current)
}

/// Make the service that updates, which looks for requests from then on. `within` says that this
/// is a part of what it does.
pub(crate) fn let_update(system: &dyn System, within: bool) -> Result<(), Problem> {
    let layout = system.layout();
    // Whoever set it up decided where the releases are. A request never does.
    let other = std::env::var("SNOWBLOCKS_RELEASES").ok();
    let environment = other.map(|address| ("SNOWBLOCKS_RELEASES", address));
    let updater = Updater {
        program: layout.keeper().join("bin/snowblocks"),
        arguments: ["server", UPDATER, WORK].map(ToOwned::to_owned).to_vec(),
        environment: environment.into_iter().collect(),
        requests: layout.requests(),
    };
    system.let_update(&updater, within)
}

fn lock(system: &dyn System) -> Result<fs::File, Problem> {
    only_one(&system.layout().setting("lock"))
}

/// Ask for an update and follow it until it is over. One that goes on already is followed
/// instead, so two never run.
///
/// # Errors
/// Says that the service that does it did not start.
pub async fn update(system: &dyn System, said: &mut dyn FnMut(&Update)) -> Result<Update, Problem> {
    let layout = system.layout();
    let before = last_update(system)?;
    let goes_on = before.as_ref().is_some_and(Update::is_unfinished);
    if goes_on && let Some(before) = &before {
        said(before);
    }
    let mut began = lock(system);
    let end = Instant::now() + DECIDING;
    // Whoever has it can be about to say where the releases are. Before that nobody should ask.
    while began.is_err() && !goes_on && Instant::now() < end && last_update(system)? == before {
        sleep(PAUSE).await;
        began = lock(system);
    }
    // Not while the service works, because on a Mac this would end it.
    if let Ok(_alone) = began {
        // Whoever began an update also finishes it.
        if !goes_on {
            keep(layout)?;
        }
        if installed(&layout.keeper()).is_none() {
            return Err(Problem::new(
                "programs_missing",
                "Programs of Snowblocks are missing on this machine, so it cannot be updated.",
                "snowblocks setup puts them back and keeps all data.",
            ));
        }
        let_update(system, false)?;
    }
    let failed = |error| Problem::failed("Asking for the update", error);
    let [_, folder] = layout.requests();
    let request = folder.join("update");
    fs::write(&request, "").map_err(failed)?;
    let mut waits = Instant::now();
    let mut seen = before.clone();
    loop {
        let update = last_update(system)?;
        if update != seen {
            seen.clone_from(&update);
            if let Some(update) = &update {
                said(update);
            }
        }
        if !request.exists()
            && let Some(update) = update
            && update.is_over()
            && (goes_on || Some(&update) != before.as_ref())
        {
            return Ok(update);
        }
        // Somebody works, if only another command.
        if lock(system).is_err() {
            waits = Instant::now();
        }
        if waits.elapsed() > NOTICING {
            remove(&request).map_err(failed)?;
            return Err(Problem::new(
                "no_updater",
                "The service that updates Snowblocks did not begin, so nothing was changed.",
                "Look at why with the tools of the system, or run setup again, which repairs it.",
            ));
        }
        sleep(PAUSE).await;
    }
}

/// What the service does whenever it starts: finish an update that was stopped, or do one if
/// somebody asked, and remove what is old.
///
/// # Errors
/// Only if it could not even say what happened. It has to start again then.
pub async fn work(
    system: &dyn System,
    plan: &Plan,
    said: &mut dyn FnMut(&Update),
) -> Result<(), Problem> {
    rustix::process::umask(rustix::fs::Mode::from_raw_mode(0o022));
    let began = Instant::now();
    let alone = loop {
        match lock(system) {
            Err(problem) if problem.error == "setup_runs" => sleep(PAUSE).await,
            lock => break lock?,
        }
    };
    let asked = is_asked(system.layout());
    let last = last_update(system);
    let unfinished = matches!(&last, Ok(Some(update)) if update.is_unfinished());
    let mut work = Work { system, plan, said };
    let done = match last {
        Err(problem) => Err(problem),
        // Whoever asked wanted it to be whole again. They can ask for a newer one after that.
        Ok(Some(update)) if unfinished => work.go_on(update).await,
        Ok(_) if asked => work.begin().await,
        Ok(_) => {
            work.tidy();
            Ok(())
        }
    };
    // Also after a failure, or it would start again at once and forever. A request that came while
    // it only removed what is old was not answered, so it stays for the next start.
    if asked || unfinished {
        // The server reads it in the same way: one from after the result is for another update.
        let result = system.layout().setting(UPDATE);
        let ended = done.is_ok().then(|| fs::metadata(result)?.modified());
        forget_requests(system.layout(), ended.and_then(Result::ok));
    }
    drop(alone);
    if asked {
        sleep(LEAST.saturating_sub(began.elapsed())).await;
    }
    done
}

/// Whether there is anything at all in one of the folders. What it is says nothing.
fn is_asked(layout: &Layout) -> bool {
    let mut folders = layout.requests().into_iter();
    folders.any(|folder| fs::read_dir(folder).is_ok_and(|mut found| found.next().is_some()))
}

/// Whatever the server put there goes, and nothing that it leads to. If something stays, the
/// service just looks once more. With `ended`, what came after that time stays too.
fn forget_requests(layout: &Layout, ended: Option<SystemTime>) {
    for folder in layout.requests() {
        for (_, path) in inside(&folder).unwrap_or_default() {
            let Ok(found) = path.symlink_metadata() else {
                continue;
            };
            let came = found.modified().ok();
            if ended.is_some_and(|ended| came.is_some_and(|came| came > ended)) {
                continue;
            }
            if found.is_dir() {
                // However deep the folders in it go, this does not run out of memory.
                let mut removes = Command::new("/bin/rm");
                let _ = removes.args(["-rf", "--"]).arg(&path).output();
            } else {
                let _ = remove(&path);
            }
        }
    }
}

/// How the program of the new version says why it did not work. See `outcome.rs` of the command
/// line.
#[derive(Deserialize)]
struct Answer {
    error: String,
    message: String,
    next: String,
}

struct Work<'a> {
    system: &'a dyn System,
    plan: &'a Plan,
    said: &'a mut dyn FnMut(&Update),
}

impl Work<'_> {
    fn layout(&self) -> &Layout {
        self.system.layout()
    }

    fn save(&mut self, update: &mut Update, stage: Stage) -> Result<(), Problem> {
        update.stage = stage;
        update.save(&self.layout().setting(UPDATE))?;
        (self.said)(update);
        Ok(())
    }

    /// For a step after which there is no other way than on. A disk that is full can have room a
    /// moment later.
    async fn save_surely(&mut self, update: &mut Update, stage: Stage) -> Result<(), Problem> {
        for _ in 1..TRIES {
            if self.save(update, stage).is_ok() {
                return Ok(());
            }
            sleep(PAUSE).await;
        }
        self.save(update, stage)
    }

    async fn begin(&mut self) -> Result<(), Problem> {
        let from = self.layout().version();
        let saved = from.map(|from| {
            let mut update = Update::new(from);
            self.save(&mut update, Stage::Looking).map(|()| update)
        });
        // Whoever asks from here on means this one. Without a place to say so there is none.
        forget_requests(self.layout(), None);
        let Some(mut update) = saved.transpose()? else {
            return Ok(());
        };
        let prepared = self.prepare(&mut update).await;
        match prepared {
            Ok(true) => {}
            Ok(false) => return self.save_surely(&mut update, Stage::Current).await,
            Err(problem) => {
                update.problem = Some(nothing_changed(problem).into());
                self.remove_new(&update);
                return self.save_surely(&mut update, Stage::Failed).await;
            }
        }
        match self.change(&mut update).await {
            Ok(()) => self.go_forward(update).await,
            Err(reason) => self.go_back(update, reason).await,
        }
    }

    /// Everything that can be done while the old version runs. Says whether there is a newer one.
    async fn prepare(&mut self, update: &mut Update) -> Result<bool, Problem> {
        let layout = self.layout().clone();
        let releases = Releases::known().map_err(refused)?;
        // It refuses a list that ends before what runs here.
        let release = releases.newest(&update.from).await.map_err(refused)?;
        if release.version <= update.from {
            return Ok(false);
        }
        update.to = Some(release.version.clone());
        let file = release.file(Part::Server).map_err(refused)?;
        self.system.check_age(&file.needs)?;
        // The copy, and what comes to the database.
        let data = copies::size(&layout)? + ROOM_FOR_CHANGES;
        let programs = file.size + file.unpacked;
        check_space(&[(&layout.programs, programs), (&layout.data, data)])?;

        self.save(update, Stage::Downloading)?;
        let versions = layout.versions();
        let folder = releases.unpack(&release, Part::Server, &versions);
        let folder = folder.await.map_err(refused)?;
        check_package(&layout, &folder, &release.version)?;
        copies::settle(&folder)
            .map_err(|error| Problem::failed("Saving the new version", error))?;
        // That took a while, and others write to this disk too.
        check_space(&[(&layout.data, data)])?;
        update.reachable = match &self.plan.connect {
            Connect::Direct { address } => has_certificate(*address),
            _ => false,
        };
        Ok(true)
    }

    /// From the old version to the new one, which works in the end but is open to nobody.
    async fn change(&mut self, update: &mut Update) -> Result<(), Reason> {
        let layout = self.layout().clone();
        update.closed = true;
        update.closed_at = Some(now());
        self.save(update, Stage::Stopping)?;
        self.stop()?;
        let copy = copies::name(&update.from, now());
        update.copy = Some(copy.clone());
        self.save(update, Stage::Copying)?;
        copies::make(self.system, &copy)?;
        self.save(update, Stage::Starting)?;
        let new = version_folder(&layout, update.to.as_ref());
        lead(&layout.current(), &new)?;
        // Each version knows its own services and settings.
        self.switch(&new.join("bin/snowblocks")).await?;
        // What it wrote has to be there after a power cut, because nothing goes back then.
        rustix::fs::sync();
        self.save(update, Stage::Opening)?;
        Ok(())
    }

    /// The web server goes on. It is what tells people that they have to wait.
    fn stop(&self) -> Result<(), Problem> {
        self.system.stop(Who::Server)?;
        self.system.stop(Who::Database)
    }

    /// Let that program do what `switch` does.
    async fn switch(&self, program: &Path) -> Result<(), Reason> {
        let what = "Starting the new version";
        let failed = |error| Problem::failed(what, error);
        let mut command = Command::new(program);
        command.args(["server", UPDATER, SWITCH, "--json"]);
        command.current_dir("/").stdin(Stdio::null());
        command.stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = command.spawn().map_err(failed)?;
        let began = Instant::now();
        // It says a few lines, which fit into the pipes.
        while child.try_wait().map_err(failed)?.is_none() {
            if began.elapsed() > SWITCHING {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Problem::failed(what, "it took too long").into());
            }
            sleep(PAUSE).await;
        }
        let output = child.wait_with_output().map_err(failed)?;
        if output.status.success() {
            return Ok(());
        }
        if let Ok(answer) = serde_json::from_slice::<Answer>(&output.stdout) {
            let Answer {
                error,
                message,
                next,
            } = answer;
            return Err(Reason {
                error,
                message,
                next,
            });
        }
        finish(what, Ok(output)).map(|_| ()).map_err(Reason::from)
    }

    /// Finish an update that nobody works on any more.
    async fn go_on(&mut self, mut update: Update) -> Result<(), Problem> {
        let interrupted = Reason {
            error: "interrupted".to_owned(),
            message: "The update was interrupted.".to_owned(),
            next: "Run it again.".to_owned(),
        };
        match update.stage {
            Stage::Looking | Stage::Downloading => {
                self.remove_new(&update);
                update.problem = Some(interrupted);
                self.save_surely(&mut update, Stage::Failed).await
            }
            Stage::Opening | Stage::Tidying => {
                // They run, unless the machine was off and does not start them. If one does not
                // start, that is for `server status` to say, because nothing goes back any more.
                let web = matches!(self.plan.connect, Connect::Direct { .. });
                for who in Who::ALL.into_iter().filter(|who| web || *who != Who::Web) {
                    let _ = self.system.start(who, false);
                }
                self.go_forward(update).await
            }
            _ => {
                let reason = update.cause.take().unwrap_or(interrupted);
                self.go_back(update, reason).await
            }
        }
    }

    async fn go_back(&mut self, mut update: Update, reason: Reason) -> Result<(), Problem> {
        update.problem = None;
        update.cause = Some(reason.clone());
        // If the disk does not take it, the step before leads here too.
        let _ = self.save(&mut update, Stage::Returning);
        if let Err(problem) = self.bring_back(&update).await {
            update.problem = Some(Reason {
                error: "not_returned".to_owned(),
                message: format!(
                    "{} Then going back did not work either. {}",
                    reason.message, problem.message
                ),
                next: "All data is there. Correct what it names, then run snowblocks server \
                       update again, which goes on with going back."
                    .to_owned(),
            });
            return self.save_surely(&mut update, Stage::Stuck).await;
        }
        self.remove_new(&update);
        update.closed = false;
        update.opened_at = Some(now());
        let next = format!(
            "Snowblocks {} runs again, with all data from before. Try again. If it stays like \
             this, snowblocks server logs may say why.",
            update.from
        );
        update.problem = Some(Reason { next, ..reason });
        self.save_surely(&mut update, Stage::Returned).await
    }

    async fn bring_back(&self, update: &Update) -> Result<(), Problem> {
        let layout = self.layout();
        // Without the room that these take, the old version may not start either.
        let make_room =
            || copies::tidy_failed(layout).map_err(|e| Problem::failed("Making room", e));
        make_room()?;
        // Before the data, because after a power cut the system starts the version that leads. The
        // new one would change what was just put back, and that is the only copy.
        lead(
            &layout.current(),
            &version_folder(layout, Some(&update.from)),
        )?;
        put_back(self.system, update)?;
        make_room()?;
        // Whether others reach it says nothing about whether it is back.
        bring_up(self.system, self.plan, false).await
    }

    async fn go_forward(&mut self, mut update: Update) -> Result<(), Problem> {
        update.closed = false;
        update.opened_at = Some(update.opened_at.unwrap_or_else(now));
        self.save_surely(&mut update, Stage::Tidying).await?;
        let layout = self.layout().clone();
        lead(
            &layout.keeper(),
            &version_folder(&layout, update.to.as_ref()),
        )?;
        self.remove_versions(&update);
        self.tidy();
        // Whoever asked meanwhile meant this one.
        forget_requests(&layout, None);
        self.save_surely(&mut update, Stage::Updated).await
    }

    /// All but the new one and the one before it, to which the newest copy belongs.
    fn remove_versions(&self, update: &Update) {
        for (name, path) in inside(&self.layout().versions()).unwrap_or_default() {
            let is = |version: &Version| version.to_string() == name;
            if is_a_version(&name) && !is(&update.from) && !update.to.as_ref().is_some_and(is) {
                let _ = remove(&path);
            }
        }
    }

    /// Remove the copies that are old.
    fn tidy(&self) {
        let layout = self.layout();
        // It tries again every day.
        let _ = copies::tidy(layout, now());
    }

    /// What was downloaded for nothing.
    fn remove_new(&self, update: &Update) {
        let layout = self.layout();
        for (name, path) in inside(&layout.versions()).unwrap_or_default() {
            let is_new = update.to.as_ref().is_some_and(|to| to.to_string() == name);
            if is_new || (name.starts_with('.') && is_a_version(&name)) {
                let _ = remove(&path);
            }
        }
    }
}

fn version_folder(layout: &Layout, version: Option<&Version>) -> std::path::PathBuf {
    let name = version.map(ToString::to_string);
    layout.versions().join(name.unwrap_or_default())
}

/// Nothing was stopped yet, so there is nothing to repair.
fn nothing_changed(problem: Problem) -> Problem {
    match problem.error {
        "setup_failed" => Problem {
            error: "update_failed",
            next: "Snowblocks ran all the time. Correct what it names, then try again.".to_owned(),
            ..problem
        },
        _ => problem,
    }
}

/// Whether this is the package that the list named, and its programs start here.
fn check_package(layout: &Layout, folder: &Path, version: &Version) -> Result<(), Problem> {
    let what = "Checking the new version";
    let package = installed(folder);
    let package = package.filter(|package| package.version == *version);
    let package = package.ok_or_else(|| Problem::failed(what, "it is another one"))?;
    let made_by = made_by(&layout.database());
    let made_by = made_by.map_err(|error| Problem::failed("Reading the database", error))?;
    if made_by != package.major() {
        return Err(Problem::new(
            "other_database",
            format!(
                "Snowblocks {version} has PostgreSQL {}, and the database here is from PostgreSQL \
                 {made_by}. This version of Snowblocks cannot carry it over.",
                package.major()
            ),
            "Nothing was changed. The notes of the release say how to get there.",
        ));
    }
    for (program, words) in [
        ("bin/snowblocks", "--version"),
        ("postgres/bin/postgres", "--version"),
        ("caddy/caddy", "version"),
    ] {
        finish(what, Command::new(folder.join(program)).arg(words).output())?;
    }
    Ok(())
}

/// Stop everything and let the copy take the place of the database, if it was made. The programs
/// and services stay as they are.
pub(crate) fn put_back(system: &dyn System, update: &Update) -> Result<(), Problem> {
    system.stop(Who::Server)?;
    system.stop(Who::Database)?;
    if matches!(update.stage, Stage::Opening | Stage::Tidying) {
        return Ok(());
    }
    let copy = update.copy.as_deref();
    copy.map_or(Ok(()), |copy| copies::put_back(system.layout(), copy))
}

/// Let the version that `current` leads to write its services and settings, and start it. The
/// program of a new version does this for the one from before, which waits for it.
///
/// # Errors
/// Says what does not work.
pub async fn switch(system: &dyn System, plan: &Plan) -> Result<(), Problem> {
    rustix::process::umask(rustix::fs::Mode::from_raw_mode(0o022));
    let update = last_update(system)?;
    let Some(update) = update.filter(|update| update.stage == Stage::Starting) else {
        return Err(Problem::new(
            "no_update",
            "No update goes on here.",
            "This is only for snowblocks server update.",
        ));
    };
    bring_up(system, plan, update.reachable).await
}

/// `strict` says that others have to reach it too.
async fn bring_up(system: &dyn System, plan: &Plan, strict: bool) -> Result<(), Problem> {
    let there = system.layout().database();
    if !there.exists() {
        // Whatever happens, a new one would only hide that.
        return Err(Problem::failed("Looking for the database", "it is missing"));
    }
    system.prepare()?;
    let_update(system, true)?;
    database(system, true).await?;
    server(system, plan, true).await?;
    caddy(system, plan, true)?;
    match plan.connect {
        Connect::Direct { address } if strict => certified(address).await,
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_from_after_the_result_is_for_another_update() {
        let place = std::env::temp_dir().join(format!("snowblocks-asked-{}", std::process::id()));
        let layout = Layout {
            programs: place.join("programs"),
            data: place.join("data"),
            settings: place.join("settings"),
            socket: place.join("run"),
            whole: None,
        };
        let ended = SystemTime::now() - Duration::from_mins(1);
        let requests = layout.requests().map(|folder| {
            fs::create_dir_all(&folder).unwrap();
            let ask = |name: &str, at| {
                let file = folder.join(name);
                fs::File::create(&file).unwrap().set_modified(at).unwrap();
                file
            };
            let [meanwhile, after] = [ended - PAUSE, ended + PAUSE];
            [
                ask("meanwhile", meanwhile),
                ask("with it", ended),
                ask("after", after),
            ]
        });
        forget_requests(&layout, Some(ended));
        for request in &requests {
            let stays = request.each_ref().map(|file| file.exists());
            assert_eq!(stays, [false, false, true]);
        }
        assert!(is_asked(&layout));
        forget_requests(&layout, None);
        assert!(!is_asked(&layout));
        fs::remove_dir_all(&place).unwrap();
    }
}
