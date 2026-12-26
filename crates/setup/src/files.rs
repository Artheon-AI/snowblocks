//! The settings of PostgreSQL and Caddy. Each run writes them again, so nobody edits them.
use std::fs;
use std::io::{self, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

use rustix::fs::OFlags;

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

/// The major version of PostgreSQL that made this database. Its folder belongs to the account of
/// the database, and an administrator reads it.
///
/// # Errors
/// Fails if the file is more than a short number.
pub(crate) fn made_by(data: &Path) -> io::Result<String> {
    // Not through a link, so that nobody makes an administrator read and repeat another file.
    let file = fs::File::options()
        .read(true)
        .custom_flags((OFlags::NOFOLLOW | OFlags::NONBLOCK).bits().cast_signed())
        .open(data.join("PG_VERSION"))?;
    let found = file.metadata()?;
    let mut text = String::new();
    file.take(8).read_to_string(&mut text)?;
    let major = text.trim().parse::<u32>().ok();
    let major = major.filter(|_| found.is_file() && found.len() <= 8);
    let major = major.ok_or_else(|| io::Error::other("PG_VERSION is no version of PostgreSQL"))?;
    Ok(major.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_database_tells_only_which_postgresql_made_it() {
        use std::os::unix::fs::symlink;
        let place = std::env::temp_dir().join(format!("snowblocks-made-{}", std::process::id()));
        fs::create_dir(&place).unwrap();
        let file = place.join("PG_VERSION");
        fs::write(&file, "17\n").unwrap();
        assert_eq!(made_by(&place).unwrap(), "17");
        fs::write(&file, "a secret of the machine\n").unwrap();
        assert!(made_by(&place).is_err());
        fs::write(&file, "17      and a secret behind it\n").unwrap();
        assert!(made_by(&place).is_err());
        fs::remove_file(&file).unwrap();
        fs::write(place.join("elsewhere"), "17\n").unwrap();
        symlink(place.join("elsewhere"), &file).unwrap();
        assert!(made_by(&place).is_err());
        fs::remove_dir_all(&place).unwrap();
    }
}
