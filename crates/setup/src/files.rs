//! The settings of PostgreSQL and Caddy. Each run writes them again, so nobody edits them. And how
//! files are written, listed and removed.
use std::fs;
use std::io::{self, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

use rustix::fs::OFlags;

use crate::plan::{Connect, Plan};
use crate::system::{Layout, System, Who};

/// Their names in the folder of the settings.
pub(crate) const OURS: [&str; 6] = [CADDY, RULES, MAP, ROUTE, UPDATE, FILES_READY];
const FILES_READY: &str = "files-ready";
pub(crate) const CADDY: &str = "Caddyfile";
pub(crate) const RULES: &str = "postgres-access.conf";
pub(crate) const MAP: &str = "postgres-accounts.conf";
/// The route that we made in Tailscale.
pub(crate) const ROUTE: &str = "tailscale.json";
/// How far an update has come, or how the last one ended.
pub(crate) const UPDATE: &str = "update.json";

const HEAD: &str = "# Written by snowblocks setup, which replaces what you change here.\n";

/// Setup and the first update from a version without files make the folder once.
/// Later its absence may mean a missing disk. Keep serving everything else.
pub(crate) fn prepare_files(layout: &Layout) -> io::Result<bool> {
    let files = layout.files();
    let ready = layout.setting(FILES_READY);
    if !files.try_exists()? {
        if ready.try_exists()? {
            return Ok(false);
        }
        fs::create_dir(&files)?;
        sync_folder(&layout.data)?;
    }
    write(&ready, "")?;
    Ok(true)
}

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

/// What a browser shows while nothing runs behind Caddy, which comes with every update. It tries
/// again by itself. The same is in `scripts/release/compose.yaml`.
const AWAY: &str = r#"(away) {
	handle_errors 502 {
		@page header Accept *text/html*
		header @page Content-Type "text/html; charset=utf-8"
		header @page Cache-Control no-store
		respond @page <<HTML
			<!doctype html>
			<html lang="en">
			<meta charset="utf-8">
			<meta name="viewport" content="width=device-width">
			<meta name="color-scheme" content="light dark">
			<meta http-equiv="refresh" content="3">
			<title>Snowblocks</title>
			<body style="font: 16px system-ui; display: grid; place-content: center; min-height: 90vh; margin: 0 16px">
			<h1 style="font-size: 20px; margin: 0">Snowblocks doesn’t answer</h1>
			<p>It may be starting or being updated. This page tries again by itself.</p>
			</body>
			</html>
			HTML 502
	}
}
"#;

/// As in docs/server.md, and with nobody else on the machine who could change it while it runs.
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

{AWAY}
{address} {{
	tls {{
		issuer acme {{
			profile shortlived
		}}
	}}
	reverse_proxy 127.0.0.1:{port}
	import away
}}

# A domain that an administrator adds in the app.
https:// {{
	tls {{
		on_demand
	}}
	reverse_proxy 127.0.0.1:{port}
	import away
}}
"
    ))
}

/// Write a file that everybody may read, in one step. Says whether it was another one before. It
/// stays written if the power goes afterwards.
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
    file.parent().map_or(Ok(()), sync_folder)?;
    Ok(true)
}

/// Save which names are in a folder. Until then a power cut can bring back the ones from before.
pub(crate) fn sync_folder(folder: &Path) -> io::Result<()> {
    fs::File::open(folder)?.sync_all()
}

/// The names in a folder, or none if there is no such folder.
pub(crate) fn inside(folder: &Path) -> io::Result<Vec<(String, PathBuf)>> {
    let found = match fs::read_dir(folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        found => found?,
    };
    let named = found.map(|entry| {
        let entry = entry?;
        Ok((
            entry.file_name().to_string_lossy().into_owned(),
            entry.path(),
        ))
    });
    named.collect()
}

/// Remove a file, a folder with all in it, or a link but not what it leads to. There may be none.
pub(crate) fn remove(path: &Path) -> io::Result<()> {
    let removed = match path.symlink_metadata() {
        Ok(found) if found.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(error) => Err(error),
    };
    match removed {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        removed => removed,
    }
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
    fn setup_makes_the_folder_once_even_on_an_earlier_installation() {
        let place = std::env::temp_dir().join(format!("snowblocks-files-{}", std::process::id()));
        let layout = Layout {
            programs: place.join("programs"),
            data: place.join("data"),
            settings: place.join("settings"),
            socket: place.join("run"),
            whole: None,
        };
        fs::create_dir_all(layout.database()).unwrap();
        fs::create_dir_all(&layout.settings).unwrap();
        assert!(prepare_files(&layout).unwrap());
        fs::write(layout.files().join("offer"), "terms").unwrap();
        assert!(prepare_files(&layout).unwrap());
        let disk = place.join("disk");
        fs::rename(layout.files(), &disk).unwrap();
        assert!(!prepare_files(&layout).unwrap());
        assert!(!layout.files().exists());
        fs::rename(disk, layout.files()).unwrap();
        assert!(prepare_files(&layout).unwrap());
        assert_eq!(
            fs::read_to_string(layout.files().join("offer")).unwrap(),
            "terms"
        );
        fs::remove_dir_all(place).unwrap();
    }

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
