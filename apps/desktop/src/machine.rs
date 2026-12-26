//! Snowblocks on this machine, which the app sets up for whoever uses it.
//!
//! It is the same server that `snowblocks setup` installs, with the same steps, and all of it
//! belongs to this person: it is in their home, starts when they log in and goes on when the app is
//! closed. The app only installs it and looks after it. Whoever uses it does so through a
//! connection, like with any other instance.
//!
//! Nothing here asks for a password or opens this machine to anybody else.
use std::future::Future;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use snowblocks_setup::{self as setup, Connect, Mac, Plan, Problem, Step, System, Version, WayOut};

/// The name of its folder and the start of the names of its services. Short, because it becomes
/// part of a path whose length macOS limits. The app itself keeps its settings under another one.
const NAME: &str = "ai.artheon.snowblocks.own";
/// Where Snowblocks answers, or at the first one after it that nobody uses. Away from the port of
/// a server that somebody sets up with a command, and from those of a checkout.
const PORT: u16 = 7669;
const PORTS: u16 = 40;

/// Whose server it is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    name: String,
    home: PathBuf,
}

impl Place {
    /// The server of the person who uses the app. None where our programs do not run.
    pub(crate) fn usual() -> Option<Self> {
        Some(Self {
            name: NAME.to_owned(),
            home: std::env::home_dir()?,
        })
    }

    /// One that a test keeps apart from it.
    pub(crate) fn apart(name: String, home: String) -> Self {
        let home = home.into();
        Self { name, home }
    }
}

/// How it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Condition {
    /// No server of ours can run on this machine.
    Unsupported,
    /// It has none. Data of an earlier one can be here.
    Missing,
    SettingUp,
    /// Setup was interrupted, or somebody removed a part of it.
    Unfinished,
    Starting,
    /// It is away for a moment, and comes back with this version or another.
    Updating,
    Running,
    Stopped,
    /// It does not work, and does not get better by itself.
    Failing,
}

/// What did not work. The web client says what to do about it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Trouble {
    pub error: String,
    pub message: String,
}

impl From<Problem> for Trouble {
    fn from(problem: Problem) -> Self {
        Self {
            error: problem.error.to_owned(),
            message: problem.message,
        }
    }
}

fn failed(why: impl std::fmt::Display) -> Trouble {
    Trouble {
        error: "setup_failed".to_owned(),
        message: why.to_string(),
    }
}

/// All that the app shows about it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Machine {
    pub condition: Condition,
    /// Where it answers, once that is decided.
    pub address: Option<String>,
    /// How many of the three steps of setup are done, while it is set up.
    pub done: u8,
    pub starts_at_login: bool,
    /// The first thing that is wrong.
    pub trouble: Option<Trouble>,
}

impl Machine {
    fn new(condition: Condition) -> Self {
        Self {
            condition,
            address: None,
            done: 0,
            starts_at_login: false,
            trouble: None,
        }
    }
}

/// Where the server is that was just set up.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Ready {
    pub address: String,
    /// The link that makes the first account. None once there is one.
    pub link: Option<String>,
}

/// Sets it up and looks after it. Cloning keeps the same one.
#[derive(Clone)]
pub struct OwnServer {
    place: Option<Arc<Place>>,
    /// The steps that are done, while this app sets it up.
    done: Arc<Mutex<Option<u8>>>,
}

/// The steps go one after the other, whoever watches.
struct SettingUp(Arc<Mutex<Option<u8>>>);

impl SettingUp {
    /// None while somebody else does it.
    fn begin(done: &Arc<Mutex<Option<u8>>>) -> Option<Self> {
        let mut now = lock(done);
        if now.is_some() {
            return None;
        }
        *now = Some(0);
        Some(Self(done.clone()))
    }

    fn at(&self, done: u8) {
        *lock(&self.0) = Some(done);
    }
}

impl Drop for SettingUp {
    fn drop(&mut self) {
        *lock(&self.0) = None;
    }
}

fn lock(done: &Mutex<Option<u8>>) -> MutexGuard<'_, Option<u8>> {
    done.lock().unwrap_or_else(PoisonError::into_inner)
}

impl OwnServer {
    #[must_use]
    pub fn new(place: Option<Place>) -> Self {
        // Our programs for a Mac are only for Apple silicon.
        let runs_here = cfg!(all(target_os = "macos", target_arch = "aarch64"));
        Self {
            place: place.filter(|_| runs_here).map(Arc::new),
            done: Arc::default(),
        }
    }

    /// Do this in a thread of its own. The steps wait for programs, and a window never does.
    async fn apart<T, F>(&self, work: impl FnOnce(Mac) -> F + Send + 'static) -> Result<T, Trouble>
    where
        T: Send + 'static,
        F: Future<Output = Result<T, Trouble>>,
    {
        let Some(place) = self.place.clone() else {
            return Err(Trouble {
                error: "unsupported_system".to_owned(),
                message: "Snowblocks cannot run on this machine.".to_owned(),
            });
        };
        let (sender, answer) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            let mut runtime = tokio::runtime::Builder::new_current_thread();
            let result = match runtime.enable_all().build() {
                Ok(runtime) => runtime.block_on(work(Mac::for_person(&place.name, &place.home))),
                Err(error) => Err(failed(error)),
            };
            let _ = sender.send(result);
        });
        answer.await.unwrap_or_else(|error| Err(failed(error)))
    }

    /// How it is now. Changes nothing.
    pub async fn look(&self) -> Machine {
        if self.place.is_none() {
            return Machine::new(Condition::Unsupported);
        }
        let done = *lock(&self.done);
        let looked = self.apart(async move |mac| look(&mac).await).await;
        let mut machine = looked.unwrap_or_else(|trouble| Machine {
            trouble: Some(trouble),
            ..Machine::new(Condition::Failing)
        });
        if let Some(done) = done {
            machine.condition = Condition::SettingUp;
            machine.done = done;
            machine.trouble = None;
        }
        machine
    }

    /// Set it up, go on with a setup that was interrupted, or repair it.
    ///
    /// # Errors
    /// Says what did not work. What is done by then stays.
    pub async fn set_up(&self) -> Result<Ready, Trouble> {
        let setting_up = SettingUp::begin(&self.done).ok_or_else(|| Trouble {
            error: "setup_runs".to_owned(),
            message: "Snowblocks is being set up on this machine right now.".to_owned(),
        })?;
        let name = self.place.clone();
        self.apart(async move |mac| {
            let place = name.ok_or_else(|| failed("There is no place for it."))?;
            install(&mac, &place, &setting_up).await
        })
        .await
    }

    /// Start what does not run, and wait until it answers.
    ///
    /// # Errors
    /// Says what is wrong with it.
    pub async fn start(&self) -> Result<(), Trouble> {
        self.apart(async move |mac| {
            let plan = plan(&mac)?;
            // launchd would only try again and again, and never say why.
            setup::check_ports(&mac, &plan, Some(&plan))?;
            match setup::start(&mac, &plan, false).await?.trouble {
                Some(trouble) => Err(why(&mac, &plan, trouble).into()),
                None => Ok(()),
            }
        })
        .await
    }

    /// Stop it until somebody starts it, or until they log in again if it starts then.
    ///
    /// # Errors
    /// Says what the system refused.
    pub async fn stop(&self) -> Result<(), Trouble> {
        self.apart(async move |mac| Ok(setup::stop(&mac, &plan(&mac)?)?))
            .await
    }

    /// Let it start when this person logs in, or not. What runs goes on.
    ///
    /// # Errors
    /// Says what the system refused.
    pub async fn start_at_login(&self, start: bool) -> Result<(), Trouble> {
        self.apart(async move |mac| Ok(setup::let_start(&mac, &plan(&mac)?, start)?))
            .await
    }

    /// Stop it and remove it, with `data` also all that is in it. It can be repeated.
    ///
    /// # Errors
    /// Says what the system refused.
    pub async fn remove(&self, data: bool) -> Result<(), Trouble> {
        self.apart(async move |mac| {
            setup::uninstall(&mac, data)?;
            Ok(())
        })
        .await
    }

    /// Another link for the first account, because one works for half an hour. None once there is
    /// an account.
    ///
    /// # Errors
    /// Says why the server made none.
    pub async fn link(&self) -> Result<Option<String>, Trouble> {
        self.apart(async move |mac| Ok(setup::link(&mac, &plan(&mac)?).await?))
            .await
    }
}

fn plan(mac: &Mac) -> Result<Plan, Trouble> {
    let missing = || Trouble {
        error: "missing".to_owned(),
        message: "Snowblocks is not on this machine any more.".to_owned(),
    };
    setup::set_up(mac)?.ok_or_else(missing)
}

/// The reason itself, if another program has the port. All that launchd knows is that ours ends.
fn why(mac: &Mac, plan: &Plan, trouble: setup::Trouble) -> Problem {
    if trouble.problem.error == "service_fails"
        && let Err(problem) = setup::check_ports(mac, plan, None)
    {
        return problem;
    }
    trouble.problem
}

async fn look(mac: &Mac) -> Result<Machine, Trouble> {
    let Some(plan) = setup::set_up(mac)? else {
        return Ok(Machine::new(Condition::Missing));
    };
    let status = setup::status(mac, &plan).await;
    let condition = match &status.trouble {
        None => Condition::Running,
        Some(trouble) => match (trouble.problem.error, trouble.way_out) {
            ("updating", _) => Condition::Updating,
            // It runs already, and answers in a moment.
            ("no_answer", _) | (_, WayOut::Wait) => Condition::Starting,
            (_, WayOut::Start) => Condition::Stopped,
            (_, WayOut::Setup) => Condition::Unfinished,
            _ => Condition::Failing,
        },
    };
    Ok(Machine {
        condition,
        address: Some(plan.own_address()),
        done: 0,
        starts_at_login: setup::starts_by_itself(mac, &plan).unwrap_or_default(),
        trouble: status
            .trouble
            .map(|trouble| why(mac, &plan, trouble).into()),
    })
}

/// Setup changes nothing before an update is over. Whoever has only the app goes on with it here.
async fn finish_update(mac: &Mac) -> Result<(), Trouble> {
    if !setup::last_update(mac)?.is_some_and(|update| update.is_unfinished()) {
        return Ok(());
    }
    let over = setup::update(mac, &mut |_| {}).await?;
    match over.problem {
        Some(why) if over.is_unfinished() => Err(Trouble {
            error: why.error,
            message: why.message,
        }),
        _ => Ok(()),
    }
}

async fn install(mac: &Mac, place: &Place, setting_up: &SettingUp) -> Result<Ready, Trouble> {
    finish_update(mac).await?;
    let ours = Version::parse(env!("CARGO_PKG_VERSION")).map_err(failed)?;
    if let (Some(plan), Some(installed)) = (setup::set_up(mac)?, mac.layout().version())
        && installed != ours
        && mac.layout().program("bin/snowblocks").is_file()
    {
        return repair(mac, place, &plan);
    }
    let found = setup::look(mac, &ours).await?;
    let before = found.plan.as_ref();
    let plan = choose(before.filter(|_| found.has_data), |plan| {
        setup::check_ports(mac, plan, before).map_err(Trouble::from)
    })?;
    setting_up.at(u8::from(found.release.is_none()));
    let mut said = |step| {
        setting_up.at(match step {
            Step::Programs => 1,
            Step::Database => 2,
            Step::Server | Step::Reachable(_) => 3,
        });
    };
    let done = setup::install(mac, &plan, found.release.as_ref(), &mut said).await?;
    Ok(Ready {
        address: plan.own_address(),
        link: done.link,
    })
}

/// The plan from before, because people know its address. Otherwise one with a port that nobody
/// uses.
fn choose(
    before: Option<&Plan>,
    fits: impl Fn(&Plan) -> Result<(), Trouble>,
) -> Result<Plan, Trouble> {
    if let Some(before) = before {
        fits(before)?;
        return Ok(before.clone());
    }
    let mut refused = None;
    for port in (PORT..).take(PORTS.into()) {
        let connect = Connect::Local;
        let plan = Plan { connect, port };
        match fits(&plan) {
            Ok(()) => return Ok(plan),
            Err(trouble) => refused = Some(trouble),
        }
    }
    Err(refused.unwrap_or_else(|| failed("There is no port for it.")))
}

/// Each version knows how to set up itself, so the program that is installed does it.
fn repair(mac: &Mac, place: &Place, plan: &Plan) -> Result<Ready, Trouble> {
    #[derive(Deserialize)]
    struct Said {
        link: Option<String>,
    }
    let mut setup = Command::new(mac.layout().program("bin/snowblocks"));
    setup.args(["setup", "--yes", "--json"]);
    setup.env(setup::OWN_SERVER, &place.name);
    setup.env("HOME", &place.home);
    let output = setup.output().map_err(failed)?;
    if !output.status.success() {
        let trouble = serde_json::from_slice(&output.stdout);
        return Err(trouble.unwrap_or_else(|_| failed("The installed version did not repair it.")));
    }
    let said: Said = serde_json::from_slice(&output.stdout).map_err(failed)?;
    Ok(Ready {
        address: plan.own_address(),
        link: said.link,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(port: u16) -> Plan {
        let connect = Connect::Local;
        Plan { connect, port }
    }

    #[test]
    fn a_new_server_gets_a_port_that_nobody_uses() {
        let taken = |plan: &Plan| match plan.port {
            7669 | 7670 => Err(failed("taken")),
            _ => Ok(()),
        };
        assert_eq!(choose(None, taken), Ok(at(7671)));
        assert_eq!(choose(None, |_| Err(failed("all"))), Err(failed("all")));
    }

    /// The address is in the connection of this app and in the settings of agents.
    #[test]
    fn a_server_with_data_keeps_its_port() {
        assert_eq!(choose(Some(&at(3080)), |_| Ok(())), Ok(at(3080)));
        let taken = choose(Some(&at(3080)), |_| Err(failed("taken")));
        assert_eq!(taken, Err(failed("taken")));
    }

    #[tokio::test]
    async fn without_a_place_nothing_can_be_set_up() {
        let server = OwnServer::new(None);
        assert_eq!(server.look().await.condition, Condition::Unsupported);
        let refused = server.set_up().await.unwrap_err();
        assert_eq!(refused.error, "unsupported_system");
        // It does not count as being set up afterwards.
        let refused = server.set_up().await.unwrap_err();
        assert_eq!(refused.error, "unsupported_system");
    }
}
