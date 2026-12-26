//! Services of a Mac. Launchd runs them, either for the whole machine before anybody logs in, or
//! for one person from when they log in.
//!
//! A service starts by itself if its definition is in the folder that launchd reads. Otherwise the
//! definition waits in a folder of ours, from where it can still be started by hand. So this never
//! uses `launchctl disable`, which keeps a line about every service for good, also of one that was
//! removed.
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::thread::sleep;
use std::time::{Duration, Instant, SystemTime};
use std::{fs, io};

use crate::Problem;
use crate::files::write;
use crate::steps::finish;
use crate::system::{State, gone};

/// How long launchd waits for a program to end before it ends it by force.
const ENDING: Duration = Duration::from_secs(120);
const PAUSE: Duration = Duration::from_millis(50);
/// One that ended by itself and runs for less than this mostly ends again.
const PROVEN: Duration = Duration::from_secs(3);

pub(crate) struct Launchd {
    /// Such as `system`, or `gui/501` for a person.
    pub(crate) domain: String,
    /// What all our labels start with.
    pub(crate) prefix: String,
    /// What is in here starts by itself.
    pub(crate) starts: PathBuf,
    /// What is in here does not.
    pub(crate) rests: PathBuf,
}

/// What launchd is told about a program.
#[derive(Debug, Default)]
pub(crate) struct Definition<'a> {
    pub(crate) command: Vec<String>,
    pub(crate) environment: Vec<(&'static str, String)>,
    /// Only for services of the machine. Those of a person run as that person.
    pub(crate) account: Option<&'a str>,
    /// Where it writes what it says. Launchd adds to the file and never empties it.
    pub(crate) log: PathBuf,
    pub(crate) runs: Runs,
}

/// When launchd starts a program.
#[derive(Debug, Default)]
pub(crate) enum Runs {
    /// It never ends by itself.
    #[default]
    Always,
    /// Once in so many seconds.
    Every(u32),
    /// Also at once, and for as long as there is something in one of these folders. If it does not
    /// end well, it starts again.
    ForRequests(u32, [PathBuf; 2]),
}

/// A program of the system, whatever the PATH of whoever runs this.
pub(crate) fn tool(name: &str) -> Command {
    let mut command = Command::new(name);
    command.env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin");
    command.env("LC_ALL", "C");
    command
}

fn launchctl(arguments: &[&str]) -> io::Result<Output> {
    tool("launchctl").args(arguments).output()
}

impl Launchd {
    pub(crate) fn label(&self, name: &str) -> String {
        format!("{}.{name}", self.prefix)
    }

    fn target(&self, name: &str) -> String {
        format!("{}/{}", self.domain, self.label(name))
    }

    /// The two places where its definition can be.
    pub(crate) fn places(&self, name: &str) -> [PathBuf; 2] {
        let file = format!("{}.plist", self.label(name));
        [self.starts.join(&file), self.rests.join(&file)]
    }

    /// Where its definition is. None if launchd is not to know it.
    pub(crate) fn definition(&self, name: &str) -> Option<PathBuf> {
        self.places(name).into_iter().find(|place| place.exists())
    }

    /// What launchd says about it, if it knows it.
    fn shown(&self, name: &str) -> Option<String> {
        let output = launchctl(&["print", &self.target(name)]).ok()?;
        let said = String::from_utf8_lossy(&output.stdout).into_owned();
        output.status.success().then_some(said)
    }

    pub(crate) fn is_known(&self, name: &str) -> bool {
        self.shown(name).is_some()
    }

    pub(crate) fn state(&self, name: &str) -> State {
        match self.shown(name) {
            Some(said) => state(&said, runs_for(value(&said, "pid"))),
            None if self.definition(name).is_some() => State::Stopped,
            None => State::Missing,
        }
    }

    /// When we last started it. The program that runs may have started later. None if none runs.
    pub(crate) fn started(&self, name: &str) -> Option<SystemTime> {
        if value(&self.shown(name)?, "pid").is_empty() {
            return None;
        }
        // `start` left it here, because `ps` knows only whole seconds.
        self.definition(name)?.metadata().ok()?.modified().ok()
    }

    /// Whether this is its definition already.
    pub(crate) fn is_defined(&self, name: &str, definition: &Definition) -> bool {
        let before = self.definition(name).map(fs::read_to_string);
        before.is_some_and(|text| text.is_ok_and(|it| it == definition.text(&self.label(name))))
    }

    /// Make the definition this one, and say whether it was another. A service that runs with
    /// another one is stopped before. So whatever runs is always what the file says, also when
    /// this is interrupted.
    pub(crate) fn define(
        &self,
        name: &str,
        definition: &Definition,
        by_itself: bool,
    ) -> Result<bool, Problem> {
        if self.is_defined(name, definition) {
            return Ok(false);
        }
        let text = definition.text(&self.label(name));
        let place = self.place(name, by_itself);
        self.stop(name)?;
        Self::write(&place, &text)
    }

    /// The same for the program that runs this. To stop it would end what it does, so launchd
    /// reads the new definition when it starts the next time.
    pub(crate) fn define_own(&self, name: &str, definition: &Definition) -> Result<bool, Problem> {
        Self::write(&self.place(name, true), &definition.text(&self.label(name)))
    }

    fn place(&self, name: &str, by_itself: bool) -> PathBuf {
        let [starts, rests] = self.places(name);
        let place = self.definition(name);
        place.unwrap_or(if by_itself { starts } else { rests })
    }

    fn write(place: &Path, text: &str) -> Result<bool, Problem> {
        let failed = |error| Problem::failed("Writing the service", error);
        if let Some(folder) = place.parent() {
            fs::create_dir_all(folder).map_err(failed)?;
        }
        write(place, text).map_err(failed)
    }

    /// Start it. One that runs goes on, unless it should start `anew`. Then launchd also forgets
    /// how often it failed.
    pub(crate) fn start(&self, name: &str, anew: bool) -> Result<(), Problem> {
        if !anew && matches!(self.state(name), State::Runs | State::Starts) {
            return Ok(());
        }
        self.stop(name)?;
        if self.is_disabled(name) {
            // Launchd starts nothing that somebody disabled. Ours says the same with its place.
            self.let_start(name, false)?;
            self.enable(name)?;
        }
        let what = format!("Starting {}", self.label(name));
        let missing = || Problem::failed(&what, "its definition is missing");
        let file = self.definition(name).ok_or_else(missing)?;
        let now = |file| {
            fs::File::options()
                .append(true)
                .open(file)?
                .set_modified(SystemTime::now())
        };
        now(&file).map_err(|error| Problem::failed(&what, error))?;
        let file = file.display().to_string();
        finish(&what, launchctl(&["bootstrap", &self.domain, &file])).map(|_| ())
    }

    /// Stop it, and come back only when its program has ended. It may be stopped already.
    pub(crate) fn stop(&self, name: &str) -> Result<(), Problem> {
        if !self.is_known(name) {
            return Ok(());
        }
        let asked = launchctl(&["bootout", &self.target(name)]);
        // Launchd comes back before the program has ended, and still knows it until then.
        let began = Instant::now();
        while let Some(said) = self.shown(name) {
            let refused = asked.as_ref().is_ok_and(|output| !output.status.success());
            let patience = match value(&said, "state") {
                "running" if refused => Duration::from_secs(1),
                _ => ENDING + Duration::from_secs(10),
            };
            if began.elapsed() > patience {
                let what = format!("Stopping {}", self.label(name));
                return match finish(&what, asked) {
                    Ok(_) => Err(Problem::failed(&what, "its program does not end")),
                    Err(problem) => Err(problem),
                };
            }
            sleep(PAUSE);
        }
        Ok(())
    }

    /// Tell the program something, if it runs.
    pub(crate) fn signal(&self, name: &str, signal: &str) {
        let _ = launchctl(&["kill", signal, &self.target(name)]);
    }

    /// Stop it and forget it.
    pub(crate) fn end(&self, name: &str) -> Result<(), Problem> {
        self.stop(name)?;
        for place in self.places(name) {
            gone(fs::remove_file(place))
                .map_err(|error| Problem::failed("Removing the service", error))?;
        }
        Ok(())
    }

    /// Whether somebody told launchd to never start it.
    fn is_disabled(&self, name: &str) -> bool {
        let said = launchctl(&["print-disabled", &self.domain]).map(|output| output.stdout);
        let said = said.unwrap_or_default();
        is_disabled(&String::from_utf8_lossy(&said), &self.label(name))
    }

    fn enable(&self, name: &str) -> Result<(), Problem> {
        let what = format!("Allowing {}", self.label(name));
        finish(&what, launchctl(&["enable", &self.target(name)])).map(|_| ())
    }

    pub(crate) fn starts_by_itself(&self, name: &str) -> bool {
        let [starts, _] = self.places(name);
        starts.exists() && !self.is_disabled(name)
    }

    /// Let it start by itself from now on, or not. What runs goes on: launchd reads the file only
    /// when it starts itself.
    pub(crate) fn let_start(&self, name: &str, by_itself: bool) -> Result<(), Problem> {
        if by_itself && self.is_disabled(name) {
            self.enable(name)?;
        }
        let [starts, rests] = self.places(name);
        let (from, to) = if by_itself {
            (&rests, &starts)
        } else {
            (&starts, &rests)
        };
        let change = || {
            if !from.exists() {
                return Ok(());
            }
            if let Some(folder) = to.parent() {
                fs::create_dir_all(folder)?;
            }
            fs::rename(from, to)
        };
        change().map_err(|error| Problem::failed("Moving the service", error))?;
        // Only if it is empty.
        let _ = fs::remove_dir(&self.rests);
        Ok(())
    }
}

/// The value of a line about the service itself. What belongs to a part of it is indented further.
fn value<'a>(said: &'a str, name: &str) -> &'a str {
    let lines = said.lines().filter_map(|line| line.strip_prefix('\t'));
    let mut lines = lines.filter_map(|line| line.split_once(" = "));
    let found = lines.find_map(|(known, value)| (known == name).then_some(value));
    found.unwrap_or_default()
}

/// From what `launchctl print` says, and for how long the program runs.
fn state(said: &str, runs_for: Option<Duration>) -> State {
    // Whoever starts it by hand makes launchd count from the beginning.
    let runs: u32 = value(said, "runs").parse().unwrap_or_default();
    match value(said, "state") {
        "running" if runs > 1 && runs_for.is_none_or(|time| time < PROVEN) => State::Fails,
        "running" => State::Runs,
        // Before the first time, and between two others.
        "spawn scheduled" if runs > 0 => State::Fails,
        // The moment in which one begins, also the next one of a program that fails each time.
        "xpcproxy" if runs > 1 => State::Fails,
        "spawn scheduled" | "xpcproxy" => State::Starts,
        _ => State::Stopped,
    }
}

fn is_disabled(said: &str, label: &str) -> bool {
    let label = format!("\"{label}\" => ");
    let mut lines = said.lines().map(str::trim);
    lines.any(|line| {
        line.strip_prefix(&label)
            .is_some_and(|how| ["disabled", "true"].contains(&how))
    })
}

/// For how long this program runs, in whole seconds.
fn runs_for(pid: &str) -> Option<Duration> {
    let output = tool("ps").args(["-o", "etime=", "-p", pid]).output().ok()?;
    elapsed(String::from_utf8_lossy(&output.stdout).trim())
}

/// As `ps` writes it: days, hours, minutes and seconds, such as 1-02:03:04 or 03:04.
fn elapsed(text: &str) -> Option<Duration> {
    let (days, time) = text.split_once('-').unwrap_or(("0", text));
    let mut seconds = 0;
    for part in time.split(':') {
        seconds = seconds * 60 + part.parse::<u64>().ok()?;
    }
    Some(Duration::from_secs(
        days.parse::<u64>().ok()? * 86_400 + seconds,
    ))
}

impl Definition<'_> {
    fn text(&self, label: &str) -> String {
        let mut text = String::from(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
             <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \
             \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
             <!-- Written by snowblocks setup, which replaces what you change here. -->\n\
             <plist version=\"1.0\">\n<dict>\n",
        );
        let mut add = |key: &str, value: &str| {
            let _ = writeln!(text, "\t<key>{key}</key>\n\t{value}");
        };
        add("Label", &string(label));
        if let Some(account) = self.account {
            add("UserName", &string(account));
            add("GroupName", &string(account));
        }
        let words: String = self.command.iter().map(|word| string(word)).collect();
        add("ProgramArguments", &format!("<array>{words}</array>"));
        let mut all = String::new();
        for (name, value) in &self.environment {
            let _ = write!(all, "<key>{name}</key>{}", string(value));
        }
        add("EnvironmentVariables", &format!("<dict>{all}</dict>"));
        if let Runs::Every(seconds) | Runs::ForRequests(seconds, _) = &self.runs {
            add("StartInterval", &format!("<integer>{seconds}</integer>"));
        }
        if let Runs::ForRequests(_, folders) = &self.runs {
            let folders = folders.iter().map(|one| string(&one.display().to_string()));
            let folders: String = folders.collect();
            add("QueueDirectories", &format!("<array>{folders}</array>"));
        }
        if !matches!(self.runs, Runs::Every(_)) {
            add("RunAtLoad", "<true/>");
            // Again whenever it failed, for as long as it takes.
            let keep = "<dict><key>SuccessfulExit</key><false/></dict>";
            add("KeepAlive", keep);
            add("ThrottleInterval", "<integer>2</integer>");
        }
        if matches!(self.runs, Runs::Always) {
            // Launchd allows 256, and each connection is one.
            let files = "<dict><key>NumberOfFiles</key><integer>10240</integer></dict>";
            add("SoftResourceLimits", files);
        }
        let ending = format!("<integer>{}</integer>", ENDING.as_secs());
        add("ExitTimeOut", &ending);
        // Only for the account itself, which is 077.
        add("Umask", "<integer>63</integer>");
        add("WorkingDirectory", "<string>/</string>");
        let log = string(&self.log.display().to_string());
        add("StandardOutPath", &log);
        add("StandardErrorPath", &log);
        text.push_str("</dict>\n</plist>\n");
        text
    }
}

fn string(text: &str) -> String {
    let text = text.replace('&', "&amp;").replace('<', "&lt;");
    format!("<string>{}</string>", text.replace('>', "&gt;"))
}

/// Whether one of these was written after the program started. Then it does not know that yet.
pub(crate) fn is_behind(started: Option<SystemTime>, files: &[PathBuf]) -> bool {
    let written = |file: &PathBuf| Path::symlink_metadata(file)?.modified();
    let mut written = files.iter().filter_map(|file| written(file).ok());
    started.is_some_and(|started| written.any(|written| written > started))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As launchd writes it, with a part that has a state of its own.
    fn shown(state: &str, runs: u32) -> String {
        format!(
            "gui/501/com.example.one = {{\n\tactive count = 1\n\tstate = {state}\n\n\
             \tprogram = /bin/sh\n\truns = {runs}\n\tpid = 71967\n\
             \tlast exit code = (never exited)\n\n\tresource coalition = {{\n\
             \t\tstate = active\n\t\truns = 9\n\t}}\n}}\n"
        )
    }

    #[test]
    fn a_service_that_ends_each_time_does_not_run() {
        let now = |state_: &str, runs, seconds| {
            state(&shown(state_, runs), Some(Duration::from_secs(seconds)))
        };
        assert_eq!(now("running", 1, 0), State::Runs);
        // It ended once and has been fine since.
        assert_eq!(now("running", 4, 60), State::Runs);
        assert_eq!(now("running", 4, 1), State::Fails);
        assert_eq!(state(&shown("spawn scheduled", 3), None), State::Fails);
        assert_eq!(state(&shown("spawn scheduled", 0), None), State::Starts);
        assert_eq!(state(&shown("xpcproxy", 1), None), State::Starts);
        assert_eq!(state(&shown("xpcproxy", 4), None), State::Fails);
        // It ended without a failure, and nothing starts it again.
        assert_eq!(state(&shown("not running", 1), None), State::Stopped);
        assert_eq!(state(&shown("SIGTERMed", 1), None), State::Stopped);
    }

    #[test]
    fn the_time_that_a_program_runs_is_read() {
        let seconds = |text| elapsed(text).map(|time| time.as_secs());
        assert_eq!(seconds("00:07"), Some(7));
        assert_eq!(seconds("03:04"), Some(184));
        assert_eq!(seconds("1-02:03:04"), Some(93_784));
        assert_eq!(seconds(""), None);
    }

    #[test]
    fn what_somebody_disabled_is_known() {
        let said = "\tdisabled services = {\n\t\t\"com.example.one\" => disabled\n\
                    \t\t\"com.example.two\" => enabled\n\t}\n";
        assert!(is_disabled(said, "com.example.one"));
        assert!(!is_disabled(said, "com.example.two"));
        assert!(!is_disabled(said, "com.example"));
    }

    /// Apple's own program reads it, with everything that could mean something in this language.
    #[test]
    #[cfg(target_os = "macos")]
    fn a_definition_is_read_as_it_is_meant() {
        use std::io::Write as _;
        use std::process::Stdio;
        let definition = Definition {
            command: vec!["/Library/Application Support/x".into(), "a<b>&\"c\"".into()],
            environment: vec![("HOME", "/one & two".into())],
            account: Some("_example"),
            log: "/tmp/one.log".into(),
            runs: Runs::Always,
        };
        let mut plutil = tool("plutil");
        plutil.args(["-convert", "json", "-o", "-", "-"]);
        let mut child = plutil
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let text = definition.text("com.example.one");
        child
            .stdin
            .take()
            .unwrap()
            .write_all(text.as_bytes())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        let read: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(
            read,
            serde_json::json!({
                "Label": "com.example.one",
                "UserName": "_example",
                "GroupName": "_example",
                "ProgramArguments": ["/Library/Application Support/x", "a<b>&\"c\""],
                "EnvironmentVariables": { "HOME": "/one & two" },
                "RunAtLoad": true,
                "KeepAlive": { "SuccessfulExit": false },
                "ThrottleInterval": 2,
                "SoftResourceLimits": { "NumberOfFiles": 10240 },
                "ExitTimeOut": 120,
                "Umask": 0o077,
                "WorkingDirectory": "/",
                "StandardOutPath": "/tmp/one.log",
                "StandardErrorPath": "/tmp/one.log",
            })
        );
    }
}
