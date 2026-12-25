//! What people install holds nothing of ours. This looks at the built program itself and at
//! everything that is compiled into it.
use std::fs;
use std::path::Path;
use std::process::Command;

const PROGRAM: &str = env!("CARGO_BIN_EXE_snowblocks");

/// Its exit code and everything it says.
#[expect(clippy::unwrap_used, reason = "only the tests below use it")]
fn snowblocks(args: &[&str]) -> (Option<i32>, String) {
    // Nobody answers there, so a command that is wrongly accepted reaches nothing.
    let output = Command::new(PROGRAM)
        .args(args)
        .env("SNOWBLOCKS_ON", "http://127.0.0.1:1")
        // Never the settings of whoever runs this.
        .env("SNOWBLOCKS_CONFIG_DIR", env!("CARGO_TARGET_TMPDIR"))
        .env("SNOWBLOCKS_KEYCHAIN", "off")
        .output()
        .unwrap();
    let said = [output.stdout, output.stderr].concat();
    (output.status.code(), String::from_utf8(said).unwrap())
}

#[test]
fn it_offers_nothing_for_development() {
    let (code, help) = snowblocks(&["--help"]);
    assert_eq!(code, Some(0), "{help}");
    let offers = |name: &str| {
        help.lines()
            .any(|line| line.split_whitespace().next() == Some(name))
    };
    for command in [
        "login", "logout", "status", "open", "instance", "setup", "server", "update", "api", "help",
    ] {
        assert!(offers(command), "{command}: {help}");
    }
    assert!(!offers("dev") && !help.contains("--as"), "{help}");

    // Hidden from help is not enough.
    for args in [
        &["dev", "--help"][..],
        &["dev", "people"],
        &["api", "getHealth", "--as", "nora"],
        &["--as", "nora", "api", "getHealth"],
    ] {
        let (code, said) = snowblocks(args);
        assert_eq!(code, Some(2), "{args:?}: {said}");
        assert!(said.contains(r#""error": "usage""#), "{args:?}: {said}");
    }
}

#[test]
fn it_says_its_version() {
    // Nothing else, because scripts read it.
    let expected = format!("snowblocks {}\n", env!("CARGO_PKG_VERSION"));
    assert_eq!(snowblocks(&["--version"]), (Some(0), expected));
}

#[test]
fn it_contains_nothing_of_ours() {
    let program = fs::read(PROGRAM).unwrap();
    let holds = |text: &str| {
        let text = text.as_bytes();
        program.windows(text.len()).any(|part| part == text)
    };
    // The names of crates are in the program, so that what follows means something.
    assert!(holds("snowblocks_cli"));

    let seed = Path::new(env!("CARGO_MANIFEST_DIR")).join("../cli-dev/src/seed/people.rs");
    let seed = fs::read_to_string(seed).unwrap();
    let password = seed.split_once("PASSWORD: &str = \"").unwrap().1;
    let password = password.split_once('"').unwrap().0;
    for (ours, what) in [
        ("snowblocks_server", "the server"),
        ("snowblocks_cli_dev", "our program"),
        (password, "the password of the seed"),
        ("tidewell", "the seed"),
        // With the space, because the linker may put "--" right before a text that starts with "as".
        ("--as ", "advice to use --as"),
        ("just snowblocks", "advice to use just"),
        ("record.jsonl", "the record of calls"),
    ] {
        assert!(!holds(ours), "The released program contains {what}: {ours}");
    }
}

#[test]
fn it_depends_on_nothing_of_ours() {
    let tree = Command::new(env!("CARGO"))
        .args(["tree", "--locked", "--package", env!("CARGO_PKG_NAME")])
        .args(["--edges", "normal,build", "--target", "all"])
        .args(["--all-features", "--prefix", "none", "--format", "{p}"])
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .output()
        .unwrap();
    assert!(tree.status.success(), "{tree:?}");
    let tree = String::from_utf8(tree.stdout).unwrap();
    let mut own: Vec<_> = tree
        .lines()
        .filter_map(|line| line.split_whitespace().next())
        .filter(|name| name.starts_with("snowblocks"))
        .collect();
    own.sort_unstable();
    own.dedup();
    assert_eq!(
        own,
        [
            "snowblocks-actions",
            "snowblocks-cli",
            "snowblocks-local",
            "snowblocks-release",
            "snowblocks-setup"
        ],
        "The released program may use these crates of ours and no others."
    );
}
