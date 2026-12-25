//! The settings of PostgreSQL and Caddy. Each run writes them again, so nobody edits them.
use std::fs;
use std::io::{self, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

use crate::plan::{Connect, Plan};
use crate::system::{System, Who};

/// Their names in the folder of the settings.
pub(crate) const OURS: [&str; 4] = [CADDY, RULES, MAP, ROUTE];
pub(crate) const CADDY: &str = "Caddyfile";
pub(crate) const RULES: &str = "postgres-access.conf";
pub(crate) const MAP: &str = "postgres-accounts.conf";
/// The route that we made in Tailscale.
pub(crate) const ROUTE: &str = "tailscale.json";

const HEAD: &str = "# Written by snowblocks setup, which replaces what you change here.\n";

/// Who may connect to PostgreSQL. It asks the system who somebody is, so there is no password. The
/// map is there because an account of the system can have another name than the one in PostgreSQL.
pub(crate) fn sign_in_rules() -> String {
    format!(
        "{HEAD}\
         local snowblocks snowblocks peer map=snowblocks\n\
         local all postgres peer map=snowblocks\n"
    )
}

pub(crate) fn sign_in_map(system: &dyn System) -> String {
    format!(
        "{HEAD}\
         snowblocks \"{}\" snowblocks\n\
         snowblocks \"{}\" postgres\n",
        system.account(Who::Server),
        system.account(Who::Database),
    )
}

/// As in the README, and with nobody else on the machine who could change it while it runs.
pub(crate) fn caddyfile(plan: &Plan) -> Option<String> {
    let Connect::Direct { address } = &plan.connect else {
        return None;
    };
    let port = plan.port;
    Some(format!(
        "{HEAD}{{
	admin off
	log {{
		format json {{
			time_format iso8601
		}}
	}}
	default_sni {address}
	on_demand_tls {{
		ask http://127.0.0.1:{port}/api/address/certificate
	}}
}}

{address} {{
	tls {{
		issuer acme {{
			profile shortlived
		}}
	}}
	reverse_proxy 127.0.0.1:{port}
}}

# A domain that an administrator adds in the app.
https:// {{
	tls {{
		on_demand
	}}
	reverse_proxy 127.0.0.1:{port}
}}
"
    ))
}

/// Write a file that everybody may read, in one step. Says whether it was another one before.
pub(crate) fn write(file: &Path, text: &str) -> io::Result<bool> {
    if fs::read_to_string(file).is_ok_and(|before| before == text) {
        return Ok(false);
    }
    let mut name = file.as_os_str().to_owned();
    name.push(".new");
    let new = Path::new(&name);
    let _ = fs::remove_file(new);
    let mut content = fs::File::options()
        .write(true)
        .create_new(true)
        .mode(0o644)
        .open(new)?;
    content.write_all(text.as_bytes())?;
    content.sync_all()?;
    fs::rename(new, file)?;
    Ok(true)
}
