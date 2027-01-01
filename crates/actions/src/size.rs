//! How large a file is, in the words that people read. `size/examples.json` has the rule as a
//! table, and `sizeOf` in the web client follows the same one.

const KILO: u64 = 1024;
const MEGA: u64 = KILO * KILO;

/// "403 KB", and "25.0 MB" from one MB on. Only an empty file has 0 KB.
#[must_use]
pub fn said(bytes: u64) -> String {
    let kilo = bytes.saturating_add(KILO / 2) / KILO;
    if kilo < KILO {
        return format!("{} KB", kilo.max(bytes.min(1)));
    }
    // What the whole KB round up to one MB is one.
    let tenths = (bytes.saturating_mul(10).saturating_add(MEGA / 2) / MEGA).max(10);
    format!("{}.{} MB", tenths / 10, tenths % 10)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_size_reads_as_it_does_in_the_app() {
        let examples: Vec<(u64, String)> =
            serde_json::from_str(include_str!("size/examples.json")).unwrap();
        for (bytes, said) in examples {
            assert_eq!(super::said(bytes), said, "{bytes}");
        }
    }
}
