import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

// Makes Snowblocks.app for a Mac from the compiled program. Apple does not know us yet, so the
// signature only says that nothing in it was changed since. Whoever downloads the app with a browser
// or Homebrew has to allow it once, see docs/using.md.

const config = JSON.parse(readFileSync("apps/desktop/tauri.conf.json", "utf8")) as {
  productName: string;
  identifier: string;
};
/** What is in the archive, and what people drag into Applications. */
export const appName = `${config.productName}.app`;

/** Put the app into a folder and return where its other files go. Sign it once they are there. */
export function makeApp(
  folder: string,
  { program, version, macos }: { program: string; version: string; macos: string },
) {
  const contents = path.join(folder, appName, "Contents");
  const resources = path.join(contents, "Resources");
  const executable = path.basename(program);
  mkdirSync(path.join(contents, "MacOS"), { recursive: true });
  mkdirSync(resources);
  cpSync(program, path.join(contents, "MacOS", executable));
  chmodSync(path.join(contents, "MacOS", executable), 0o755);
  cpSync("apps/desktop/icons/icon.icns", path.join(resources, "icon.icns"));
  const keys = {
    CFBundleDevelopmentRegion: "en",
    CFBundleDisplayName: config.productName,
    CFBundleExecutable: executable,
    CFBundleIconFile: "icon.icns",
    CFBundleIdentifier: config.identifier,
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: config.productName,
    CFBundlePackageType: "APPL",
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSApplicationCategoryType: "public.app-category.productivity",
    LSMinimumSystemVersion: macos,
    NSHumanReadableCopyright: "Copyright © 2026 Artheon. AGPL-3.0-only.",
  };
  const entries = Object.entries(keys).map(
    ([name, value]) => `  <key>${name}</key>\n  <string>${value}</string>\n`,
  );
  writeFileSync(
    path.join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${entries.join("")}  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`,
  );
  return resources;
}

/** Seal it. Without a signature nothing starts on Apple silicon. */
export function signApp(folder: string) {
  const app = path.join(folder, appName);
  const signed = (...args: string[]) =>
    execFileSync("codesign", [...args, app], { stdio: ["ignore", "ignore", "pipe"] });
  signed("--force", "--sign", "-", "--timestamp=none");
  signed("--verify", "--strict", "--deep");
}
