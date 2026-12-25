use std::path::{Path, PathBuf};
use std::{env, fs, process};

fn main() {
    let web_dist_index = Path::new("../web/dist/index.html");
    println!("cargo:rerun-if-changed=../web/dist");
    println!("cargo:rerun-if-changed=../web/dist/index.html");
    if !web_dist_index.is_file() {
        #[expect(
            clippy::print_stderr,
            reason = "build script reports missing shared web bundle directly to Cargo stderr"
        )]
        {
            eprintln!(
                "error: missing shared web build at apps/web/dist/index.html; run `just web-build` (or `bun run --cwd apps/web build`) before building snowblocks-desktop"
            );
        }
        process::exit(1);
    }

    // Tauri keeps whatever is there under the name of a file, also what an interrupted build
    // left half written.
    if let Some(out) = env::var_os("OUT_DIR") {
        let _ = fs::remove_dir_all(PathBuf::from(out).join("tauri-codegen-assets"));
    }

    let commands = tauri_build::AppManifest::new().commands(&[
        "connections",
        "connect",
        "select_connection",
        "trust_instance",
        "forget_connection",
        "request",
        "open_instance",
        "open_page",
        "begin_sign_in",
        "reopen_sign_in",
        "cancel_sign_in",
        "finish_sign_in",
        "look_at_machine",
        "set_up_machine",
        "start_machine",
        "stop_machine",
        "start_machine_at_login",
        "remove_machine",
        "link_to_machine",
    ]);
    let attributes = tauri_build::Attributes::new()
        .app_manifest(commands)
        .codegen(tauri_build::CodegenContext::new());
    if let Err(error) = tauri_build::try_build(attributes) {
        #[expect(
            clippy::print_stderr,
            reason = "build script reports an invalid app manifest directly to Cargo stderr"
        )]
        {
            eprintln!("error: {error:#}");
        }
        process::exit(1);
    }
}
