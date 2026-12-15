use std::path::Path;
use std::process;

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

    tauri_build::build();
}
