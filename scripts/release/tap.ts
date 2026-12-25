import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { appName } from "./app.ts";
import type { Entry, List } from "./finish.ts";
import type { SystemName } from "./pins.ts";

// The two files of our Homebrew tap. They are made anew for each release and never written by hand:
//
//   brew install artheon-ai/tap/snowblocks             the command line
//   brew install --cask artheon-ai/tap/snowblocks-app  the desktop app

const releases = "https://github.com/Artheon-AI/snowblocks/releases";
const home = "https://github.com/Artheon-AI/snowblocks";

/** The files by their path in the tap. `address` is where the releases are. */
export function tapFiles(list: List, address = releases): Record<string, string> {
  const [release] = list.versions;
  const { version, files } = release!;
  const file = (part: Entry["part"], system: SystemName) => {
    const found = files.find((one) => one.part === part && one.system === system);
    if (!found) throw new Error(`There is no ${part} for ${system}.`);
    return found;
  };
  // Homebrew puts the version into the address itself, so that both can never differ.
  const url = ({ name }: Entry) =>
    `${address}/download/v#{version}/${name.replace(version, "#{version}")}`;
  const cli = (system: SystemName, indent: string) => {
    const one = file("cli", system);
    return `${indent}url "${url(one)}"\n${indent}sha256 "${one.sha256}"`;
  };
  const app = file("app", "macos-arm64");
  return {
    "Formula/snowblocks.rb": `# Made by the release of Snowblocks ${version}. The next one replaces it.
class Snowblocks < Formula
  desc "Command-line interface for Snowblocks, the workspace for small teams"
  homepage "${home}"
  version "${version}"
  license "AGPL-3.0-only"

  on_macos do
    depends_on arch: :arm64
    on_arm do
${cli("macos-arm64", "      ")}
    end
  end

  on_linux do
    on_arm do
${cli("linux-arm64", "      ")}
    end
    on_intel do
${cli("linux-x86_64", "      ")}
    end
  end

  def install
    bin.install "snowblocks"
    pkgshare.install "licenses"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/snowblocks --version")
  end
end
`,
    "Casks/snowblocks-app.rb": `# Made by the release of Snowblocks ${version}. The next one replaces it.
cask "snowblocks-app" do
  version "${version}"
  sha256 "${app.sha256}"

  url "${url(app)}"
  name "Snowblocks"
  desc "Workspace for small teams and the apps they use"
  homepage "${home}"

  # The app gets its updates itself. Without this, Homebrew would replace a newer one.
  auto_updates true
  depends_on arch: :arm64
  depends_on macos: :sequoia

  app "${appName}"

  uninstall quit: "ai.artheon.snowblocks"

  # Only the settings of the app. Its sign-ins are in the Keychain, and Snowblocks itself runs elsewhere.
  zap trash: [
    "~/Library/Application Support/ai.artheon.snowblocks/.window-state.json",
    "~/Library/Application Support/ai.artheon.snowblocks/connections.json",
    "~/Library/Application Support/ai.artheon.snowblocks/connections.lock",
    "~/Library/Application Support/ai.artheon.snowblocks/updates",
    "~/Library/Caches/ai.artheon.snowblocks",
    "~/Library/HTTPStorages/ai.artheon.snowblocks",
    "~/Library/WebKit/ai.artheon.snowblocks",
  ]

  caveats <<~EOS
    Apple has not checked this app yet, so macOS stops it the first time.
    To allow it once: open Snowblocks, choose Done, then open System Settings,
    Privacy & Security, and choose Open Anyway beside Snowblocks.
    After that it updates itself.
  EOS
end
`,
  };
}

/** Write them into a folder that is or will be the tap. */
export function writeTap(folder: string, list: List, address?: string) {
  for (const [name, text] of Object.entries(tapFiles(list, address))) {
    mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    writeFileSync(path.join(folder, name), text);
  }
}
