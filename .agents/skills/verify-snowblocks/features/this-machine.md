# Snowblocks on this machine

A person who has only the desktop app gets a Snowblocks of their own on their Mac, without a terminal, a question or a password of the system.

## Sub-features

- **Setting up:** the three steps are on screen. It goes on after it was interrupted, and says what to do without a network, without room or when another program has the port.
- **Runs without the app,** and starts when the person logs in.
- **Settings:** start at login, stop and remove.
- **Updating:** the same button as on a server. See [Versions and updates](updates.md).
- **Stopped or broken:** one screen in place of the workspace, with **Start** or **Try again**.
- **Removing:** the data stays unless the person ticks that it goes too.
- **Nobody else can open it.** It listens only on the machine, and the app offers no tunnel.

## How to get to it

- In the app: **Where should Snowblocks run?** and **On this machine**, which leads to **Create your account**. Later also **Connections** and **Connect another Snowblocks**. The choice is missing once there is one, and on anything but a Mac with Apple silicon.
- **Settings**, **Snowblocks instance**, **On this machine**. Only in the app, and only for the Snowblocks that the app set up.
- The command line reaches it like any instance, at `http://127.0.0.1:7669` or the first port after it that nobody used.

**Never try it under its real name.** `just desktop` offers that one, so do not choose **On this machine** there. The suite and the trial below have a name, a home and ports of their own.

## Driving it

```sh
just test-machine-desktop
```

It builds the release files for this machine and sets up the real server from them, with real services of whoever runs it. It goes through all of the above with the host and the interface of the app, without a window: a full disk, no network, a download that breaks off, an app that is closed in the middle, a login with the start turned off and on, a port that another program took, an update that does not start and one that does, and both ways to remove it. It asks the addresses of the machine in its network whether anything answers, and looks at the end that nothing of it is left. After a run, `just build-rust web-build build-desktop-host` builds what you changed, and `node apps/web/test/desktop.mts --machine` repeats only this. A change to the server or to `snowblocks` needs the whole command, because it is in the release files.

`just desktop-trial` offers the choice only when it gets a name, a home and a place for the releases of its own, as `SNOWBLOCKS_OWN_SERVER`, `SNOWBLOCKS_DESKTOP_HOME` and `SNOWBLOCKS_RELEASES`. Remove the server in the app before you end the trial, because the trial does not know of it.

A login is tried by ending the services and letting launchd read their folder again. Nobody logs out for it, so say in your report that a real login was not tried.

## Gotchas

- The home has to have a short path, because macOS limits the path of a socket.
- The app installs only its own version. If a newer one is out, it says to get the new app first.
- What the app set up is repaired by the version that is installed, not by that of the app.
- For somebody who lost their password, the program in `~/Library/Application Support/ai.artheon.snowblocks.own/programs/current/bin/snowblocks` makes a new one with `server recover`, if `SNOWBLOCKS_OWN_SERVER` is `ai.artheon.snowblocks.own`. See [Look after a server](look-after-a-server.md).
