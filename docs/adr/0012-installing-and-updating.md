# 12. The command line installs a server from our own packages, and each version sets up itself

Date: 2026-12-25. Status: accepted.

## Context

Until now a server was a checkout with a compiler, a PostgreSQL that somebody installed and a proxy that somebody configured. The people we build for rent a machine and want to open an address. Many of them ask an agent to do it. A mistake on the way can cost them their data or open it to strangers.

## Decision

**`snowblocks setup` installs Snowblocks, a PostgreSQL and a Caddy as services of the system, from one package that we build, sign and test together.** It asks how people will connect, and nothing else. [Docker Compose](../compose.md) is the second way, for whoever runs their other services like that. It is not what we recommend first.

| Alternative | Why not |
| --- | --- |
| Docker as the only way | Somebody has to install it first, it [opens ports past the firewall](https://docs.docker.com/engine/network/packet-filtering-firewalls/) of the machine, and on a Mac it starts only once somebody signs in. A person who has never used it has two things to repair |
| Packages for apt | Each system has another PostgreSQL. We would have to run a repository with a key of its own, and could not offer the same on a Mac |
| The PostgreSQL of the system | Its version changes with the system, also in the middle of our update. Somebody else may use it already |
| Ask for a domain, an email address and a password | Nobody has the domain on the first day, and what is typed into a terminal ends up in the history |

### It looks first, and every step can be repeated

Everything that can stop setup is found before the first change: the age of the system, memory, space, ports, and something with our name that we did not make. Then it saves what was decided, and does one step after the other. Each looks whether it is done. So there is one command for the first time, for going on after it was stopped and for repairs, and nobody has to know which of them they need.

A database is made beside its place and moved there when all of it is done. What is at its place is therefore whole, and is never made again. If PostgreSQL there has another major version, setup stops.

### Three accounts, and no password between them

Each program has an account of its own. PostgreSQL has no port, only a socket in a folder that Snowblocks can enter, and asks the system who connects. So there is no secret that could be read from a file, a backup or a list of processes. Snowblocks listens only on the machine itself, and Caddy is the only one that others reach. Snowblocks owns its database, and is no administrator of PostgreSQL.

### A person becomes administrator once, after they agreed

The program runs as whoever typed it, looks, asks and says what it will do. Only then it starts itself again with `sudo` and with every answer as an option. So a person sees all of it before the password, and what runs as administrator asks nothing.

### Each version sets up itself, and setup never updates

What belongs to a version, such as its services and settings, is in the program of that version. If another version is installed, `setup` hands over to the program of that one. An older program that finds a newer release says so and installs nothing. Whoever repairs a server at night does not want a new version with it.

An update is a command of its own, `snowblocks server update`. The next part says how it works.

### An update either ends well or never happened

Everything that can be done while people work is done first: looking for space, downloading, checking the signature. Then Snowblocks stops, the database is copied, the new version starts and changes the database, and everybody else gets `503` until it has answered. **The moment when it opens is the border.** Before it nobody could write, so the copy is all there is, and going back loses nothing. After it an update only goes forward, because going back would throw away what people wrote.

One file, `update.json`, says at which step it is and whether anybody may come in. Each step is saved there before it happens, and the step `opening` before the door opens. Whoever finds the file after a power cut therefore knows which way to go. A file that nobody can read counts as closed. A copy gets its name only when all of it is on the disk, so a half one is never taken for a whole one, and the database that did not work is put aside, not deleted, until the old one is in its place.

- **A service of its own does the work, not the server.** The server is reached by strangers, so it never gets the right to replace programs. It can only leave something in a folder, `requests`. That something is there is the whole request. Nobody reads what it is or says, and which version comes and from where is decided by the service. The command asks in the same way, so an update goes on when a terminal is closed.
- **The old version looks after the update until the new one is open.** The link `updater` names the version whose program the service runs, and is changed last. A new version that does not even start can so be undone by one that is known to work.
- **Each version writes its own services.** The old program calls the new one for it with `server updater switch --json`. Those words, `server updater work`, their exit codes, the fields of `update.json` and the link `updater` are spoken between two versions. They can grow, but what is there has to keep its meaning.
- **PostgreSQL and Caddy come along**, because they are in the same package. Another major version of PostgreSQL cannot read the database as it is. An update to one is refused before anything stops, until we have built the way for it.
- **The last two copies stay for 14 days** for somebody who finds out later that a version is not for them. We do not call them a backup: they are on the same disk and get older each day.

| Alternative | Why not |
| --- | --- |
| Update by itself at night | Nobody is there when it goes wrong, and a small team does not expect the change |
| Undo the changes of the database with a second set of changes | Each would have to be written and tried, and could not bring back what a change removed |
| A snapshot of the disk | Only some systems have it, and it would also take back what others keep on that disk |
| Let the old and the new version run side by side | Both would need to understand the database of the other. For a pause of some seconds that is too much |

### The server looks, and an administrator decides

Somebody who runs a server for five people does not follow our releases. So the server looks for them, and they decide when nobody can work for a minute.

- **Looking gives nothing away.** It fetches the list that `install.sh` and the update service use, with no version, name or number in the request. Only the address of the server and the time are left, which GitHub sees of everyone. That is why it can be on from the start, and why the documentation says it and how to turn it off.
- **Nothing from the internet is believed without our signature**, not even the text that says what is new. The command line shows it as plain text. Settings only leads to the page about that version, and its address is made from the version, not taken from the list.
- **Only administrators of the instance know of it.** The server refuses everybody else, also when they ask it without the app. A version tells a stranger which holes are open, and a member could do nothing about it.
- **Each version is said once to each administrator.** That they dismissed it is in the database, so another device of theirs stays quiet too. A failed update is a notice of its own.
- **The button leaves the request that the command leaves.** It names no version, so nobody can be made to install another one.
- **What is open goes on by itself.** The server answers what it cannot do with `updating` until it closes, so an app knows why it is alone and need not guess. A page in a browser loads anew afterwards, because it is of the old version, but only once nobody is in the middle of something in it.

| Alternative | Why not |
| --- | --- |
| Ask a service of ours | We would learn who runs Snowblocks and which version. We do not want to know |
| Let each browser look | Every person would show GitHub their own address, for something that only administrators need |
| Tell every member | They cannot do anything about it, and hear of it when it happens |

### The app and the command line update themselves

Both lie on machines of people who never think about versions, and one of them can be connected to a server that somebody else updated yesterday.

- **There is one way to trust a file.** Both use the list and the signature that the server uses, through [crates/release](../../crates/release/src/lib.rs). A new program is unpacked beside the old one and has to say its version before it takes its place, in one step. So whatever is changed, unsigned, older or cut off leaves the old one working.
- **The app gets its update quietly and uses it at the next start.** It looks after it started and then once a day. Nothing interrupts anybody, and no notice asks for a restart. Only where a server does not accept the app any more, the page has **Restart the app**.
- **The command line changes only when somebody says so**, with `snowblocks update`. A script that ran yesterday should not run another program today. That there is a newer version it says at most once a day, after a command that worked, and only to a person: in a terminal, never in JSON, in a pipe, in CI or for an agent. We know agents by the variables that they set, so one that sets none and has a terminal can see it.
- **Whoever installed a program updates it.** A command line from Homebrew names the command of Homebrew, one that belongs to a server is updated with the server, and one that we cannot place names the script. The app updates itself also if Homebrew installed it. Its cask says `auto_updates true`, so `brew upgrade` leaves it alone, and Homebrew sees the version that is there and never puts the older one back. An app that may not change itself, because it belongs to another account, says how to do it by hand.
- **Looking gives nothing away**, as for the server, and `SNOWBLOCKS_UPDATES=off` turns it off for both.

**A session has to move with the update.** macOS lets only the program that saved an entry in the keychain read it without a question. It knows a program without a certificate of Apple by its exact content, so each version is another program. The old version therefore reads the sessions for the last time and hands them to the new one through a pipe, never as an argument, a setting or a file. The new one saves them as its own. Nobody sees any of that. If it fails, or if somebody replaced the program by hand or with `brew upgrade`, macOS asks once for each instance whether Snowblocks may use an entry of the keychain. It wants the password of the Mac, and **Always Allow** ends it for this version.

These words are spoken between two versions, so they can grow and have to keep their meaning: the answer to `--version`, `--take-over` with `{"sessions": …}` on standard input, `update --take-over` of the command line, and the folder `updates` of the app with the names `.open` and `.turn`.

| Alternative | Why not |
| --- | --- |
| The updater of Tauri | It has a key and a signature of its own. We would keep two secrets, and each release would have two ways to be trusted |
| Restart the app when an update is there | It would take away what somebody is typing |
| Let the command line update itself | It would change under scripts and agents, in the middle of what they do |
| Leave the app to Homebrew | Most people do not have it, and those who do rarely run it |
| A certificate of Apple, which gives all versions one name | It costs an account with them. It would make the handing over unnecessary, and nothing here is in its way |

### When an older app or command line is stopped

An older client goes on working with a newer server, and the other way round, in everything that both know. A client is stopped, by raising `OLDEST_CLIENT`, only for a way to use the server that is unsafe or cannot work any more:

- A security fix removes the unsafe way at once, in the server.
- A fix that is only in a client also raises the oldest client, because the server cannot see the difference otherwise.

We promise no number of months. Whoever is stopped hears how to update in the way in which they installed it.

### The link for the first account

The one who set it up gets a link instead of a page that is open to whoever finds it first. It has a secret behind the `#`, which a browser sends to nobody. The server knows only a digest of it. It ends after 30 minutes, when there is a newer one, or with the first account. Opening it does not use it up, because chats and mail programs open links to show a preview.

### Docker Compose has the same borders, drawn by Docker

One file starts Snowblocks from our image, with the official images of PostgreSQL and Caddy. So whoever uses Docker gets their security fixes without waiting for a release of ours.

- **The database has no network**, only a socket in a volume that it shares with Snowblocks. PostgreSQL cannot ask the system who connects here, because it does not know the users of another container. So whoever has the volume gets in as Snowblocks, and nobody but PostgreSQL's own account becomes superuser.
- **Our image has no shell and no package manager**, runs as a user without rights and cannot change itself. It has the server and the web app, and neither the command line nor PostgreSQL.
- **The server knows that it runs like this**, from a setting that is part of the image. It then listens at every address of its container, because Docker cannot lead anyone to the loopback there. The Compose file decides who comes: only the machine itself, until somebody puts a proxy in front. It also cannot replace its own programs, so it never offers to.
- **The tag `latest`** is what the file names, so that updating is two commands and no change of a file. Nothing pulls it by itself.

### A tag makes a release, and one job can sign

[A workflow](../release.md) builds, tries, signs and publishes. Without a pushed tag it does the same with the key for tests and publishes nothing.

- **Only one step reads the key.** Its job checks out no code of ours, runs nothing that we compiled and waits until a person allows it. So neither a pull request nor a package that we depend on gets near the key. A key on somebody's own machine would be safer from GitHub, but then only that person could close a hole in PostgreSQL.
- **It signs before the last tests.** Programs for people refuse everything that this key did not sign. To test exactly what goes out, it has to be signed.
- **A public release never changes.** Every step looks at what is there, so the job can run again after a failure. A mistake gets a higher version.
- **Homebrew gets the same files** from a tap that the release writes anew each time.
- **The desktop app has only a signature without a name**, because Apple's costs an account with them. People allow it once by hand. Until it has one, another program that runs as the same person could get its sign-ins, and the read me says so.

### The systems are apart from the steps

The steps are the same everywhere: programs, database, server, web server, link. What differs is behind one interface, `System`: folders, accounts, services and logs. There is one for Linux with systemd and one for a Mac with launchd. [crates/setup](../../crates/setup/src/lib.rs) explains it.

On a Mac a server is a service of the machine, not of the person who installed it, because nobody is logged in after a power cut. Whether it starts by itself is said by where its definition lies: in the folder that launchd reads, or in one of ours. `launchctl disable` would say the same, and keeps a line about each service for good, also after it was removed.

The same code can set up a server that belongs to one person, without an administrator, under a name that `SNOWBLOCKS_OWN_SERVER` gives. The desktop app does that for [Snowblocks on this machine](0002-instance-connections.md), and the suites do it so that they can try all of this on a Mac that belongs to somebody.

A server of one person can lose the power like any other machine, and PostgreSQL then finds the files of the one that ran before, with the number of a process. That number can belong to any program that the person has open since, and PostgreSQL would wait for it to end. So launchd starts our program first. It takes a lock on the folder of the data, which every process of that server holds until it ends, and marks the files as left over only if the program with that number works in another folder. In doubt they stay as they are, and PostgreSQL refuses to start. It never gets two servers on one database.

### Tailscale only leads inside its own network

A machine at home has no public address, and we do not want to ask its owner to open a port. Whoever has Tailscale has a name and a certificate for it already, so we let `tailscale serve` lead there and install no Caddy.

- **Never Funnel.** It would open the machine to the internet, where a person who chose Tailscale does not expect it. Setup also refuses a port that somebody opened with it before.
- **Never over something else.** `tailscale serve` replaces what is there without asking. So setup takes a port only if there is nothing at all at it, writes down which route is ours before it makes it, and removes only that one.
- **It is not suggested to everybody.** The question marks it only on a machine that stays where it is and has a Tailscale that works. It is not for a laptop, and the desktop app does not offer it.

## Consequences

- Each copy takes as much space as the database had. With two older ones, the disk holds it four times while an update goes on.
- We have to release whenever PostgreSQL or Caddy closes a hole, because nobody else updates them on these machines.
- We name the oldest systems: Debian 12 and Ubuntu 24.04. An older one is refused.
- The program that runs as administrator lies in the home folder of whoever installed it. Somebody who can change it there can already do whatever that person can, also their `sudo`.
- A machine that does not know its public address asks one service of a third party. Setup says so before, and `--ip` avoids it.
- Let's Encrypt has to reach the machine. Setup waits 90 seconds for it, and a firewall in between is the most likely reason for a failure at the end. Everything before stays done.
- On a Mac, FileVault can hold the start after a power cut, and the Tailscale app waits until somebody logs in. We say both and can change neither.
- Tailscale keeps a route under the name that a machine had. After a new name the old route stays in its list, where it leads nobody anywhere.
- Setup writes its files again each time. Whoever wants another setting uses the way of systemd to add to a service.
