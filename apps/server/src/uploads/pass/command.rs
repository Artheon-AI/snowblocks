//! One invocation, no redirects or curl configuration. Only an ordinary local
//! basename can stand inside both shells' quotes. Everything else stays data.
use serde_json::{Value, json};
use snowblocks_actions::file::download_name;

use crate::platform::{Failure, is_secret};

pub(super) fn commands(
    origin: &str,
    token: &str,
    upload: bool,
    reply: &mut Value,
) -> Result<(), Failure> {
    if !origin
        .bytes()
        .all(|c| c.is_ascii_alphanumeric() || b":/.-[]".contains(&c))
        || !is_secret(token)
    {
        return Err(Failure::InvalidRequest);
    }
    let name = reply["written"]["name"].as_str().unwrap_or_default();
    let safe = download_name(name);
    let ordinary = safe == name
        && safe
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b" ._-".contains(&c));
    let local = if ordinary {
        &safe
    } else if upload {
        "upload"
    } else {
        "download"
    };
    let (direction, options) = if upload {
        ("upload", format!(r#"--fail-with-body -T "./{local}""#))
    } else {
        (
            "download",
            // A name that is taken gets a number. Without the word of curl an agent would
            // go on and read the file that was there before.
            format!(
                r#"--fail --no-clobber --remove-on-error -w "%{{filename_effective}}" -o "./{local}""#
            ),
        )
    };
    let args = format!(
        r#"-q -gsS -X POST -H "Authorization: Bearer {token}" {options} "{origin}/api/agent-files/{direction}""#
    );
    reply["sh"] = format!("curl {args}").into();
    reply["powershell"] = format!("curl.exe {args}").into();
    reply["local"] = json!(local);
    let what = if upload {
        "Put the intended file under the local name first."
    } else {
        "Download the whole file. It prints the path it saved to: read that one."
    };
    reply["next"] = format!(
        "{what} Run sh on macOS or Linux, powershell on Windows. Private, once within ten minutes. \
         Without a terminal you can only add or read text."
    )
    .into();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn only_a_safe_basename_is_ever_a_shell_argument() {
        let dir = tempfile::tempdir().unwrap();
        let token = "a".repeat(32);
        let origin = "http://127.0.0.1:4010";
        for name in [
            "$(touch marker)",
            "`touch marker`",
            "\"; touch marker; #",
            "'",
            "%PATH%",
            "!",
            ";",
            "&",
            "-K",
            "\n",
            "@here",
            "/etc/passwd",
            "../name",
            "C:\\folder",
            "[12]",
            "CON",
            "the offer.pdf",
        ] {
            for upload in [true, false] {
                let mut answer = json!({"written":{"name":name}});
                commands(origin, &token, upload, &mut answer).unwrap();
                let local = match name {
                    "-K" | "the offer.pdf" => name,
                    _ if upload => "upload",
                    _ => "download",
                };
                let expected = if upload { "upload" } else { "download" };
                // Inspect exactly what sh gives curl, even for an invalid record name.
                let script = format!(
                    "curl() {{ printf '%s\\n' \"$@\"; }}\n{}",
                    answer["sh"].as_str().unwrap()
                );
                let result = Command::new("sh")
                    .current_dir(dir.path())
                    .args(["-c", &script])
                    .output()
                    .unwrap();
                assert!(!dir.path().join("marker").exists());
                assert!(result.status.success());
                let arguments = String::from_utf8(result.stdout).unwrap();
                let args: Vec<_> = arguments.lines().collect();
                assert_eq!(args[5], format!("Authorization: Bearer {token}"));
                assert_eq!(args.len(), if upload { 10 } else { 14 });
                assert_eq!(args[args.len() - 2], format!("./{local}"));
                assert_eq!(
                    args[args.len() - 1],
                    format!("{origin}/api/agent-files/{expected}")
                );
                assert_eq!(answer["written"]["name"], name);
                assert_eq!(
                    answer["powershell"],
                    answer["sh"]
                        .as_str()
                        .unwrap()
                        .replacen("curl", "curl.exe", 1)
                );
            }
        }
        let mut reply = json!({});
        assert!(commands("https://x/`date`", &token, false, &mut reply).is_err());
    }
}
