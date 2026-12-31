//! What the units of systemd say. This only makes text.
use std::fmt::Write as _;

use super::{name, unit};
use crate::system::{Layout, Service, Updater, Who};

/// The unit of a service. It sees only what it needs, and changes only its own data.
pub(super) fn unit_text(layout: &Layout, service: &Service) -> String {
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
                // Either folder may be missing. Records still work.
                "ReadWritePaths=-{} -{}\n\
                 RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6\nCapabilityBoundingSet=\n",
                layout.requests()[0].display(),
                layout.files().display(),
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
pub(super) fn update_units(updater: &Updater) -> [String; 3] {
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
