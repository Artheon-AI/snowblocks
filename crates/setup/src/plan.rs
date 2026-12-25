//! What a person decided about their server.
use std::net::Ipv4Addr;
use std::path::Path;
use std::{fs, io};

use serde::{Deserialize, Serialize};

use crate::Problem;
use crate::tailscale::port_of;

/// Where Snowblocks listens on the machine itself, if nobody chooses another port.
pub const DEFAULT_PORT: u16 = 3001;
/// The one kind of record that this program reads. Fields may be added to it.
const FORMAT: u32 = 1;

/// How people connect.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "connect", rename_all = "lowercase")]
pub enum Connect {
    /// Straight to this machine, at its public address.
    Direct { address: Ipv4Addr },
    /// Only from this machine.
    Local,
    /// Through Tailscale, which serves it at the name of this machine in its network. Only devices
    /// in that network reach it.
    Tailscale { address: String },
    /// Through a proxy of their own, which answers at this address.
    Proxy { address: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Plan {
    #[serde(flatten)]
    pub connect: Connect,
    pub port: u16,
}

#[derive(Serialize, Deserialize)]
struct Record {
    format: u32,
    #[serde(flatten)]
    plan: Plan,
}

impl Plan {
    /// Where others open it, if anybody else can.
    pub fn public_address(&self) -> Option<String> {
        match &self.connect {
            Connect::Direct { address } => Some(format!("https://{address}")),
            Connect::Proxy { address } | Connect::Tailscale { address } => Some(address.clone()),
            Connect::Local => None,
        }
    }

    /// Where Tailscale answers, if people connect through it.
    pub fn tailscale_port(&self) -> Option<u16> {
        match &self.connect {
            Connect::Tailscale { address } => Some(port_of(address)),
            _ => None,
        }
    }

    /// Where it answers on the machine itself.
    pub fn own_address(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    /// Where people open it.
    pub fn address(&self) -> String {
        self.public_address().unwrap_or_else(|| self.own_address())
    }

    /// What an earlier setup was told, if there was one.
    pub(crate) fn read(file: &Path) -> Result<Option<Self>, Problem> {
        let text = match fs::read_to_string(file) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            text => text.map_err(|error| Problem::failed("Reading the settings", error))?,
        };
        match serde_json::from_str::<Record>(&text) {
            Ok(Record { format, plan }) if format == FORMAT => Ok(Some(plan)),
            _ => Err(Problem::new(
                "unknown_settings",
                format!("The settings in {} cannot be read.", file.display()),
                "They are from another version, or somebody changed them. Correct the file. \
                 {\"format\": 1, \"connect\": \"local\", \"port\": 3001} is a whole one. Then run setup \
                 again to change how people connect.",
            )),
        }
    }

    pub(crate) fn record(&self) -> String {
        let record = Record {
            format: FORMAT,
            plan: self.clone(),
        };
        let text = serde_json::to_string_pretty(&record).unwrap_or_default();
        format!("{text}\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Programs of later versions read what this one wrote.
    #[test]
    fn a_record_is_read_as_it_was_written() {
        for (connect, text) in [
            (
                Connect::Direct {
                    address: Ipv4Addr::new(203, 0, 113, 24),
                },
                r#"{ "format": 1, "connect": "direct", "address": "203.0.113.24", "port": 3001 }"#,
            ),
            (
                Connect::Local,
                r#"{ "format": 1, "connect": "local", "port": 3001 }"#,
            ),
            (
                Connect::Tailscale {
                    address: "https://mini.fern-otter.ts.net".to_owned(),
                },
                r#"{ "format": 1, "connect": "tailscale", "address": "https://mini.fern-otter.ts.net", "port": 3001 }"#,
            ),
            (
                Connect::Proxy {
                    address: "https://crm.example.com".to_owned(),
                },
                r#"{ "format": 1, "connect": "proxy", "address": "https://crm.example.com", "port": 3001 }"#,
            ),
        ] {
            let plan = Plan {
                connect,
                port: 3001,
            };
            let json = |text: &str| serde_json::from_str::<serde_json::Value>(text).unwrap();
            assert_eq!(json(&plan.record()), json(text));
            let Record { plan: read, .. } = serde_json::from_str(text).unwrap();
            assert_eq!(read, plan);
        }
    }
}
