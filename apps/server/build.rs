//! Cargo sees a changed file by itself, but not a new one in the folder of `sqlx::migrate!`.

fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
