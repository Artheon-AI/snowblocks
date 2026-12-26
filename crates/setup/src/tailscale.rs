//! Lets Tailscale serve Snowblocks at the name of this machine, for the devices in the same
//! network. This only ever uses `tailscale serve`, which stays inside that network, and never
//! `tailscale funnel`, which opens something to the internet.
//!
//! Whoever has Tailscale may serve something with it already, and `tailscale serve` replaces that
//! without a word. So this looks first, takes only a port at which there is nothing, and writes
//! down which route is ours. Only that one is ever removed.
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::net::IpAddr;
use std::path::PathBuf;
use std::process::{Child, Command, Output, Stdio};
use std::thread::sleep;
use std::time::{Duration, Instant};

use rustix::process::{Pid, Signal, kill_process, kill_process_group};
use serde::{Deserialize, Serialize};

use crate::Problem;
use crate::files::{ROUTE, write};
use crate::steps::finish;
use crate::system::{System, as_account, gone};

/// Where a browser goes by itself.
pub const HTTPS: u16 = 443;
/// It answers at once, or waits for something that nobody here can do.
const PATIENCE: Duration = Duration::from_secs(20);

/// This machine in the network.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Node {
    /// Such as `mini.fern-otter.ts.net`.
    pub(crate) name: String,
    /// Where it answers. The machine itself may not know its own name.
    pub(crate) ip: Option<IpAddr>,
}

/// What `tailscale status --json` says, as far as it matters here.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "PascalCase", default)]
struct Status {
    backend_state: String,
    #[serde(rename = "Self")]
    own: Option<Own>,
    /// The names for which it gets certificates. Null or empty if that is turned off.
    cert_domains: Option<Vec<String>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Own {
    #[serde(rename = "DNSName")]
    name: String,
    #[serde(rename = "TailscaleIPs")]
    ips: Option<Vec<IpAddr>>,
}

/// What `tailscale serve status --json` says.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Routes {
    #[serde(rename = "TCP")]
    ports: Option<BTreeMap<String, serde_json::Value>>,
    #[serde(rename = "Web")]
    web: Option<BTreeMap<String, Web>>,
    /// Names with a port that are open to the internet.
    #[serde(rename = "AllowFunnel")]
    open: Option<BTreeMap<String, bool>>,
    /// Of commands that run in some terminal right now.
    #[serde(rename = "Foreground")]
    terminals: Option<BTreeMap<String, Routes>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Web {
    #[serde(rename = "Handlers")]
    paths: Option<BTreeMap<String, Handler>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Handler {
    #[serde(rename = "Proxy")]
    proxy: Option<String>,
}

/// What is at a port.
#[derive(Debug, PartialEq, Eq)]
enum At {
    Nothing,
    /// It leads to where we want it, and nothing else is there.
    Same,
    /// What it leads to, if that is an address.
    Other(Option<String>),
    /// Whatever is put there is open to the internet.
    Internet,
}

impl Routes {
    /// All but our own from when this machine had another name.
    fn without_old(mut self, ours: Option<&Route>, name: &str) -> Self {
        let (Some(ours), Some(web)) = (ours, &mut self.web) else {
            return self;
        };
        let mut gone = false;
        for old in ours.names.iter().filter(|old| *old != name) {
            let host = format!("{old}:{}", ours.port);
            let paths = web.get(&host).and_then(|web| web.paths.as_ref());
            let is_ours = paths.is_some_and(|paths| {
                let proxy = paths.get("/").and_then(|handler| handler.proxy.as_deref());
                paths.len() == 1 && proxy == Some(ours.leads_to.as_str())
            });
            if is_ours {
                web.remove(&host);
                gone = true;
            }
        }
        // The port itself is only there for what is at it.
        let ending = format!(":{}", ours.port);
        if gone && !web.keys().any(|host| host.ends_with(&ending)) {
            let ports = self.ports.as_mut();
            ports.and_then(|ports| ports.remove(&ours.port.to_string()));
        }
        self
    }

    fn at(&self, name: &str, port: u16, leads_to: &str) -> At {
        let number = port.to_string();
        let holds = |routes: &Self| {
            let ports = routes.ports.as_ref();
            ports.is_some_and(|ports| ports.contains_key(&number))
        };
        let ending = format!(":{port}");
        let mut open = self.open.iter().flatten();
        if open.any(|(host, open)| *open && host.ends_with(&ending)) {
            return At::Internet;
        }
        if self.terminals.iter().flatten().any(|(_, one)| holds(one)) {
            return At::Other(None);
        }
        let hosts = self.web.iter().flatten();
        let here: Vec<_> = hosts.filter(|(host, _)| host.ends_with(&ending)).collect();
        if !holds(self) && here.is_empty() {
            return At::Nothing;
        }
        let paths = here.iter().flat_map(|(host, web)| {
            let paths = web.paths.iter().flatten();
            paths.map(move |(path, handler)| (host.as_str(), path.as_str(), &handler.proxy))
        });
        let paths: Vec<_> = paths.collect();
        let own = format!("{name}{ending}");
        match paths[..] {
            [(host, "/", Some(proxy))]
                if host == own && proxy.trim_end_matches('/') == leads_to =>
            {
                At::Same
            }
            [(_, _, Some(proxy)), ..] => At::Other(Some(proxy.clone())),
            _ => At::Other(None),
        }
    }
}

/// A route that we made. It is written down before, so that it is never forgotten.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Route {
    pub(crate) port: u16,
    leads_to: String,
    /// What this machine was called whenever it was made. The last one is its name now.
    names: Vec<String>,
}

/// The command line of Tailscale, run as whoever it answers.
struct Tailscale {
    program: PathBuf,
    /// The name of the person who used `sudo`, if only they reach it. The app on a Mac can
    /// belong to the person who is logged in, and does not answer an administrator.
    person: Option<String>,
}

impl Tailscale {
    fn command(&self, arguments: &[&str]) -> Command {
        let mut command = self.person.as_ref().map_or_else(
            || Command::new(&self.program),
            |person| as_account(person, &self.program),
        );
        command.args(arguments).current_dir("/");
        // The program of the app is its command line too, and otherwise guesses which is meant.
        command.env("TAILSCALE_BE_CLI", "1");
        command
    }

    fn json<T: for<'a> Deserialize<'a>>(&self, arguments: &[&str]) -> Result<T, String> {
        let output = said(self.command(arguments)).map_err(|error| error.to_string())?;
        serde_json::from_slice(&output.stdout).map_err(|error| {
            let why = String::from_utf8_lossy(&output.stderr);
            let why = why.lines().map(str::trim).find(|line| !line.is_empty());
            why.map_or_else(|| error.to_string(), ToOwned::to_owned)
        })
    }

    /// Find out as whom it answers, and what it says about itself.
    fn find(program: PathBuf) -> (Self, Option<Status>) {
        let person = std::env::var("SUDO_USER").ok();
        let person = person.filter(|_| rustix::process::geteuid().is_root());
        let mut own = Self {
            program,
            person: None,
        };
        let ask = |own: &Self| own.json::<Status>(&["status", "--json"]).ok();
        if let Some(status) = ask(&own) {
            return (own, Some(status));
        }
        if person.is_some() {
            own.person = person;
            if let Some(status) = ask(&own) {
                return (own, Some(status));
            }
        }
        (own, None)
    }

    /// What it serves, without what is left of ours under an old name.
    fn routes(&self, ours: Option<&Route>, node: &Node) -> Result<Routes, Problem> {
        let routes: Result<Option<Routes>, _> = self.json(&["serve", "status", "--json"]);
        let routes = routes.map_err(|why| failed("Asking Tailscale what it serves", &why))?;
        Ok(routes.unwrap_or_default().without_old(ours, &node.name))
    }
}

/// End what this program started. On a Mac su puts it into a group of its own, where it would go on
/// and could still change a route after we said that it did not work.
fn end(program: &Child) {
    let own = program.id().to_string();
    let output = Command::new("pgrep").args(["-P", &own]).output();
    let said = output.map_or_default(|output| output.stdout);
    for child in String::from_utf8_lossy(&said).lines() {
        if let Some(child) = child.trim().parse().ok().and_then(Pid::from_raw) {
            let _ = kill_process_group(child, Signal::KILL);
            let _ = kill_process(child, Signal::KILL);
        }
    }
}

/// Everything it says, unless it takes too long. It asks a person for some things and waits.
fn said(mut command: Command) -> io::Result<Output> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn()?;
    let mut readers = Vec::new();
    let streams: [Option<Box<dyn io::Read + Send>>; 2] = [
        child.stdout.take().map(|stream| Box::new(stream) as _),
        child.stderr.take().map(|stream| Box::new(stream) as _),
    ];
    // Both at once, because it stops when nobody reads what it says.
    for mut stream in streams.into_iter().flatten() {
        readers.push(std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = stream.read_to_end(&mut text);
            text
        }));
    }
    let began = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if began.elapsed() > PATIENCE {
            end(&child);
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::other("it did not answer"));
        }
        sleep(Duration::from_millis(20));
    };
    let mut texts = readers
        .into_iter()
        .map(|reader| reader.join().unwrap_or_default());
    Ok(Output {
        status,
        stdout: texts.next().unwrap_or_default(),
        stderr: texts.next().unwrap_or_default(),
    })
}

fn failed(what: &str, why: &str) -> Problem {
    Problem {
        error: "tailscale_failed",
        next: "Correct what it names, then run setup again. Tailscale has to be version 1.52 or \
               newer."
            .to_owned(),
        ..Problem::failed(what, why)
    }
}

const AGAIN: &str = "Then run setup again.";

/// What this machine is called in the network, if everything is there to serve something.
fn ready(status: Option<&Status>, is_an_app: bool) -> Result<Node, Problem> {
    let problem = |error, message: &str, next: String| {
        Err(Problem::new(error, message, format!("{next} {AGAIN}")))
    };
    let by = |app: &str, command: &str| if is_an_app { app } else { command }.to_owned();
    let Some(status) = status else {
        let mut next = by(
            "Open the Tailscale app.",
            "Start it with sudo systemctl start tailscaled.",
        );
        if is_an_app {
            next.push_str(" After this Mac starts, it runs only once somebody logs in.");
        }
        return problem(
            "tailscale_stopped",
            "Tailscale does not run on this machine.",
            next,
        );
    };
    match status.backend_state.as_str() {
        "Running" => {}
        "NeedsMachineAuth" => {
            return problem(
                "tailscale_not_approved",
                "This machine is not in your Tailscale network yet, because somebody has to \
                 approve it.",
                "Whoever looks after the network does that at \
                 https://login.tailscale.com/admin/machines."
                    .to_owned(),
            );
        }
        "NeedsLogin" => {
            return problem(
                "tailscale_signed_out",
                "Tailscale is installed, and this machine is not signed in to it.",
                by(
                    "Open the Tailscale app and sign in.",
                    "Sign in with sudo tailscale up.",
                ),
            );
        }
        _ => {
            return problem(
                "tailscale_stopped",
                "Tailscale is not connected on this machine.",
                by(
                    "Open the Tailscale app and connect.",
                    "Connect with sudo tailscale up.",
                ),
            );
        }
    }
    let own = status.own.as_ref();
    let name = own.map(|own| own.name.trim_end_matches('.').to_ascii_lowercase());
    let names = status.cert_domains.iter().flatten();
    let mut names = names.map(|name| name.to_ascii_lowercase());
    match name.filter(|name| !name.is_empty() && names.any(|known| known == *name)) {
        Some(name) => Ok(Node {
            name,
            ip: own.and_then(|own| own.ips.iter().flatten().next().copied()),
        }),
        None => problem(
            "tailscale_without_https",
            "Your Tailscale network gives its machines no HTTPS addresses yet.",
            "Turn on MagicDNS and HTTPS Certificates at https://login.tailscale.com/admin/dns."
                .to_owned(),
        ),
    }
}

/// Ask it, and say what is missing.
fn find(system: &dyn System) -> Result<(Tailscale, Node), Problem> {
    let Some(program) = system.tailscale() else {
        return Err(Problem::new(
            "tailscale_missing",
            "Tailscale is not installed on this machine.",
            format!(
                "Get it at https://tailscale.com/download and sign in. {AGAIN} Everybody who opens \
                 Snowblocks needs it too."
            ),
        ));
    };
    let (tailscale, status) = Tailscale::find(program);
    let node = ready(status.as_ref(), system.tailscale_is_an_app())?;
    Ok((tailscale, node))
}

fn taken(name: &str, port: u16, at: &At) -> Problem {
    let place = address_at(name, port);
    if *at == At::Internet {
        return Problem::new(
            "route_is_public",
            format!("Tailscale opens port {port} of this machine to the internet with Funnel."),
            format!(
                "Snowblocks stays inside your network, so setup does not use that port. Choose \
                 another one, such as --tailscale-port {}.",
                another(port)
            ),
        );
    }
    let leads = match at {
        At::Other(Some(proxy)) => format!(", which leads to {proxy}"),
        _ => String::new(),
    };
    Problem::new(
        "route_in_use",
        format!("Tailscale serves something else at {place}{leads}."),
        format!(
            "Setup never replaces that. Choose another port, such as --tailscale-port {}. Or remove \
             it yourself if you do not need it.",
            another(port)
        ),
    )
}

const fn another(port: u16) -> u16 {
    if port == 8443 { 9443 } else { 8443 }
}

fn address_at(name: &str, port: u16) -> String {
    if port == HTTPS {
        format!("https://{name}")
    } else {
        format!("https://{name}:{port}")
    }
}

/// The port in an address of ours.
pub(crate) fn port_of(address: &str) -> u16 {
    let name = address.trim_start_matches("https://");
    let port = name
        .rsplit_once(':')
        .and_then(|(_, port)| port.parse().ok());
    port.unwrap_or(HTTPS)
}

/// Where people will open it at this port of Tailscale. Changes nothing.
///
/// # Errors
/// Says what is missing.
pub fn address(system: &dyn System, port: u16) -> Result<String, Problem> {
    let (_, node) = find(system)?;
    Ok(address_at(&node.name, port))
}

/// The route that we made, if there is one.
fn recorded(system: &dyn System) -> Option<Route> {
    let text = fs::read_to_string(system.layout().setting(ROUTE)).ok()?;
    serde_json::from_str(&text).ok()
}

/// Whether the port is there for us. Changes nothing.
///
/// # Errors
/// Says what is there already.
pub(crate) fn check(system: &dyn System, address: &str, leads_to: &str) -> Result<(), Problem> {
    let (tailscale, node) = find(system)?;
    let port = port_of(address);
    let ours = recorded(system);
    let routes = tailscale.routes(ours.as_ref(), &node)?;
    let is_ours = ours.is_some_and(|ours| {
        ours.port == port && routes.at(&node.name, port, &ours.leads_to) == At::Same
    });
    match routes.at(&node.name, port, leads_to) {
        At::Nothing | At::Same => Ok(()),
        // It still leads to where Snowblocks was before.
        At::Other(_) if is_ours => Ok(()),
        at => Err(taken(&node.name, port, &at)),
    }
}

/// Let Tailscale serve it at this address, and nothing of ours anywhere else.
pub(crate) fn serve(system: &dyn System, address: &str, leads_to: &str) -> Result<Node, Problem> {
    let (tailscale, node) = find(system)?;
    let before = recorded(system);
    let names = before.as_ref().map(|route| route.names.clone());
    let mut names = names.unwrap_or_default();
    names.retain(|name| *name != node.name);
    names.push(node.name.clone());
    let route = Route {
        port: port_of(address),
        leads_to: leads_to.to_owned(),
        names,
    };
    let place = |route: &Route| (route.port, route.leads_to.clone());
    if before.is_some_and(|before| place(&before) != place(&route)) {
        leave(system)?;
    }
    let at = |routes: &Routes| routes.at(&node.name, route.port, leads_to);
    match at(&tailscale.routes(Some(&route), &node)?) {
        // Whoever made it also removes it.
        At::Same => return Ok(node),
        At::Nothing => {}
        at => return Err(taken(&node.name, route.port, &at)),
    }
    let text = serde_json::to_string(&route).unwrap_or_default();
    write(&system.layout().setting(ROUTE), &format!("{text}\n"))
        .map_err(|error| Problem::failed("Writing the settings", error))?;
    let what = "Serving it with Tailscale";
    let https = format!("--https={}", route.port);
    let serves = ["serve", "--bg", "--yes", &https, "--set-path=/", leads_to];
    finish(what, said(tailscale.command(&serves)))
        .map_err(|problem| failed(what, &reason(&problem)))?;
    if at(&tailscale.routes(Some(&route), &node)?) == At::Same {
        return Ok(node);
    }
    Err(failed(what, "it took the route and does not have it"))
}

/// What was said, without our own words around it.
fn reason(problem: &Problem) -> String {
    let message = problem.message.split_once("did not work: ");
    let why = message.map_or(problem.message.as_str(), |(_, why)| why);
    why.to_owned()
}

/// Remove the route that we made. If somebody changed it since, it is theirs.
///
/// # Errors
/// Says why it is still there. It stays written down then.
pub(crate) fn leave(system: &dyn System) -> Result<(), Problem> {
    let Some(route) = recorded(system) else {
        return Ok(());
    };
    // Without Tailscale there is nothing that could lead here.
    if system.tailscale().is_some() {
        let (tailscale, node) = find(system)?;
        if tailscale
            .routes(Some(&route), &node)?
            .at(&node.name, route.port, &route.leads_to)
            == At::Same
        {
            let what = "Removing the route from Tailscale";
            let https = format!("--https={}", route.port);
            let ends = ["serve", "--yes", &https, "--set-path=/", "off"];
            finish(what, said(tailscale.command(&ends)))
                .map_err(|problem| failed(what, &reason(&problem)))?;
        }
    }
    gone(fs::remove_file(system.layout().setting(ROUTE)))
        .map(|_| ())
        .map_err(|error| Problem::failed("Removing the settings", error))
}

/// The command that removes a route of ours by hand, if one is still written down.
pub(crate) fn left(system: &dyn System) -> Option<String> {
    let port = recorded(system)?.port;
    let sudo = if system.tailscale_is_an_app() {
        ""
    } else {
        "sudo "
    };
    Some(format!(
        "{sudo}tailscale serve --https={port} --set-path=/ off"
    ))
}

/// What keeps people from reaching it, if that is Tailscale.
///
/// # Errors
/// Says what that is, and whether setup mends it.
pub(crate) fn look(
    system: &dyn System,
    address: &str,
    leads_to: &str,
) -> Result<Node, (Problem, bool)> {
    let (tailscale, node) = find(system).map_err(|problem| {
        // Nothing has to be set up again for these.
        let next = problem.next.replace(&format!(" {AGAIN}"), "");
        (Problem { next, ..problem }, false)
    })?;
    let port = port_of(address);
    let now = address_at(&node.name, port);
    if now != address {
        return Err((
            Problem::new(
                "tailscale_renamed",
                format!("This machine has another name in Tailscale now: {now}."),
                "snowblocks setup --connect tailscale moves Snowblocks there and keeps all data.",
            ),
            true,
        ));
    }
    let routes = tailscale.routes(recorded(system).as_ref(), &node);
    let routes = routes.map_err(|problem| (problem, false))?;
    match routes.at(&node.name, port, leads_to) {
        // Whoever opened our own route to the internet did it on purpose.
        At::Same | At::Internet => Ok(node),
        At::Nothing => Err((
            Problem::new(
                "route_missing",
                format!("Tailscale does not lead {address} to Snowblocks any more."),
                "snowblocks setup puts it back and keeps all data.",
            ),
            true,
        )),
        at @ At::Other(_) => Err((taken(&node.name, port, &at), true)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// With `set -m` a shell puts what it starts into a group of its own, as su does.
    #[test]
    fn what_did_not_answer_does_not_go_on() {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", "set -m; sleep 60 & echo $!; wait"]);
        let mut shell = command.stdout(Stdio::piped()).spawn().unwrap();
        let mut said = [0; 16];
        let length = io::Read::read(&mut shell.stdout.take().unwrap(), &mut said).unwrap();
        let sleeps = String::from_utf8_lossy(&said[..length]).trim().parse();
        let sleeps = Pid::from_raw(sleeps.unwrap()).unwrap();
        assert!(rustix::process::test_kill_process(sleeps).is_ok());
        end(&shell);
        // The shell only ends once what it waits for did.
        shell.wait().unwrap();
        assert!(rustix::process::test_kill_process(sleeps).is_err());
    }

    const NAME: &str = "mini.fern-otter.ts.net";
    const OURS: &str = "http://127.0.0.1:3001";

    fn node(state: &str, domains: &str, is_an_app: bool) -> Result<Node, Problem> {
        let text = format!(
            r#"{{ "Version": "1.104.1", "BackendState": "{state}", "AuthURL": "",
                "Self": {{ "HostName": "Mini", "DNSName": "Mini.fern-otter.ts.net.", "Online": true,
                    "TailscaleIPs": ["100.101.102.103", "fd7a:115c:a1e0::1"] }},
                "Health": [], "CertDomains": {domains}, "Peer": null }}"#
        );
        ready(Some(&serde_json::from_str(&text).unwrap()), is_an_app)
    }

    #[test]
    fn it_says_what_is_missing() {
        let domains = r#"["mini.fern-otter.ts.net"]"#;
        assert_eq!(
            node("Running", domains, false),
            Ok(Node {
                name: NAME.to_owned(),
                ip: Some("100.101.102.103".parse().unwrap()),
            })
        );
        let says = |state, domains, error, way: &str| {
            for is_an_app in [true, false] {
                let problem = node(state, domains, is_an_app).unwrap_err();
                assert_eq!(problem.error, error, "{state}");
                assert_eq!(problem.next.contains("sudo"), !is_an_app && way == "sudo");
                assert_eq!(
                    problem.next.contains("app"),
                    is_an_app && way == "sudo" || way == "admin"
                );
                assert!(problem.next.ends_with("Then run setup again."));
            }
        };
        says("NeedsLogin", "null", "tailscale_signed_out", "sudo");
        says("Stopped", domains, "tailscale_stopped", "sudo");
        says("Starting", "null", "tailscale_stopped", "sudo");
        for domains in ["null", "[]"] {
            let problem = node("Running", domains, true).unwrap_err();
            assert_eq!(problem.error, "tailscale_without_https");
            assert!(problem.next.contains("HTTPS Certificates"));
        }
        let problem = node("NeedsMachineAuth", "null", true).unwrap_err();
        assert_eq!(problem.error, "tailscale_not_approved");
        // The app on a Mac is the one that waits until somebody logs in.
        let stopped = |is_an_app| ready(None, is_an_app).unwrap_err();
        assert_eq!(stopped(true).error, "tailscale_stopped");
        assert!(stopped(true).next.contains("only once somebody logs in"));
        assert!(stopped(false).next.contains("systemctl start tailscaled"));
    }

    fn at(text: &str, port: u16) -> At {
        let routes: Routes = serde_json::from_str(text).unwrap();
        routes.at(NAME, port, OURS)
    }

    fn web(host: &str, paths: &str) -> String {
        format!(
            r#"{{ "TCP": {{ "443": {{ "HTTPS": true }} }},
                "Web": {{ "{host}": {{ "Handlers": {paths} }} }} }}"#
        )
    }

    #[test]
    fn a_port_is_only_free_if_nothing_at_all_is_there() {
        let own = "mini.fern-otter.ts.net:443";
        assert_eq!(at("{}", 443), At::Nothing);
        let ours = web(own, r#"{ "/": { "Proxy": "http://127.0.0.1:3001" } }"#);
        assert_eq!(at(&ours, 443), At::Same);
        assert_eq!(at(&ours, 8443), At::Nothing);

        let theirs = web(own, r#"{ "/": { "Proxy": "http://127.0.0.1:8123" } }"#);
        let other = At::Other(Some("http://127.0.0.1:8123".to_owned()));
        assert_eq!(at(&theirs, 443), other);
        // Under another path it would still share the address, and with it what a browser saves.
        let beside = web(own, r#"{ "/notes": { "Proxy": "http://127.0.0.1:8123" } }"#);
        assert_eq!(at(&beside, 443), other);
        let both = web(
            own,
            r#"{ "/": { "Proxy": "http://127.0.0.1:3001" }, "/notes": { "Path": "/srv" } }"#,
        );
        assert!(matches!(at(&both, 443), At::Other(_)));
        let files = web(own, r#"{ "/": { "Path": "/srv/files" } }"#);
        assert_eq!(at(&files, 443), At::Other(None));
        let before = web(
            "old.fern-otter.ts.net:443",
            r#"{ "/": { "Proxy": "http://127.0.0.1:3001" } }"#,
        );
        assert!(matches!(at(&before, 443), At::Other(_)));
        let forwarded = r#"{ "TCP": { "443": { "TCPForward": "127.0.0.1:22" } } }"#;
        assert_eq!(at(forwarded, 443), At::Other(None));
        let terminal = format!(r#"{{ "Foreground": {{ "a1b2": {ours} }} }}"#);
        assert_eq!(at(&terminal, 443), At::Other(None));
    }

    /// Tailscale keeps a route under the name that the machine had, and removes only those of its
    /// name now. So ours from before stays there, and leads nobody anywhere.
    #[test]
    fn our_route_under_an_old_name_is_in_nobodys_way() {
        let proxy = |port| format!(r#"{{ "/": {{ "Proxy": "http://127.0.0.1:{port}" }} }}"#);
        let at = |text: &str, names: &[&str]| {
            let routes: Routes = serde_json::from_str(text).unwrap();
            let ours = Route {
                port: 443,
                leads_to: OURS.to_owned(),
                names: names.iter().map(|name| (*name).to_owned()).collect(),
            };
            routes.without_old(Some(&ours), NAME).at(NAME, 443, OURS)
        };
        let old = "old.fern-otter.ts.net";
        let before = web(&format!("{old}:443"), &proxy(3001));
        assert_eq!(at(&before, &[old]), At::Nothing);
        assert_eq!(at(&before, &[old, NAME]), At::Nothing);
        // Nobody wrote down that this one is ours.
        assert!(matches!(at(&before, &[NAME]), At::Other(_)));
        let theirs = web(&format!("{old}:443"), &proxy(8123));
        assert!(matches!(at(&theirs, &[old]), At::Other(_)));
        let both = format!(
            r#"{{ "TCP": {{ "443": {{ "HTTPS": true }} }}, "Web": {{
                "{old}:443": {{ "Handlers": {0} }}, "{NAME}:443": {{ "Handlers": {0} }} }} }}"#,
            proxy(3001)
        );
        assert_eq!(at(&both, &[old, NAME]), At::Same);
    }

    /// It stays open after what was there is gone, for whatever comes next.
    #[test]
    fn a_port_that_is_open_to_the_internet_is_never_used() {
        let open = r#"{ "AllowFunnel": { "mini.fern-otter.ts.net:443": true } }"#;
        assert_eq!(at(open, 443), At::Internet);
        assert_eq!(at(open, 8443), At::Nothing);
        let closed = r#"{ "AllowFunnel": { "mini.fern-otter.ts.net:443": false } }"#;
        assert_eq!(at(closed, 443), At::Nothing);
    }

    #[test]
    fn the_port_is_in_the_address() {
        for (port, address) in [
            (443, "https://mini.fern-otter.ts.net"),
            (8443, "https://mini.fern-otter.ts.net:8443"),
        ] {
            assert_eq!(address_at(NAME, port), address);
            assert_eq!(port_of(address), port);
        }
    }
}
