# Connecting the desktop app

A person gets into Snowblocks inside the app, without a browser, and one app can be connected to several instances.

## Sub-features

- **One field** for an address, an invitation, a setup link or a link for a new password. The app finds out which it is.
- **Create the first account, sign in, join and set a new password** in the app.
- **A session of its own** for the app, which can be ended from anywhere and lets nobody else in.
- **Connections:** several instances side by side, a new address, forgetting one.
- **Levels:** when the app or the server is too old, the app sends nothing about the person and says who has to update what. If it is the app, the page gets the newest version and has **Restart the app**.
- **Updates:** the app gets a newer version while it runs and uses it at its next start, still signed in.
- **Approval in the browser:** the native part can still get a session that way, for sign-in on another website later. No screen uses it today.

## How to get to it

- Without a connection the app starts with **Where should Snowblocks run?** **On a server** takes a setup link or an address, and **It already runs somewhere** an invitation or an address. Both fields take all four. **On this machine** has [a page of its own](this-machine.md).
- A setup link is `ADDRESS/setup#INSTANCE.CODE`, with the instance ID and the setup code. It leads to **Create your account**. An address without an account leads to **Set up Snowblocks**, which asks for the code.
- **Forgot your password?** under the sign-in form takes the link that an administrator made.
- Connections: in the workspace menu, or **Manage connections** in **Settings** under **Snowblocks instance**, only in the app.

## Driving it

### The screens without the app

The browser has the same forms at the address of the instance, and opens the same links. A setup link opens **Create your account** there too. To make one on an instance that nobody has set up, get `CODE` as in [Setup and accounts](setup-and-accounts.md):

```sh
INSTANCE=$(just snowblocks api getReadiness | jq -r .instance_id)
PAGE=$(just snowblocks api getClientAuthorization | jq -r .authorize_url)
echo "${PAGE%/authorize}/setup#$INSTANCE.$(cat $CODE)"
```

### The exchange behind approval in the browser

```sh
VERIFIER=$(openssl rand -hex 32)
CHALLENGE=$(printf %s $VERIFIER | shasum -a 256 | cut -d' ' -f1)
just snowblocks api getClientAuthorization
CODE=$(just snowblocks api approveClient --as nora --challenge $CHALLENGE --port 45999 | jq -r .code)
printf '%s\n' $CODE $VERIFIER | just snowblocks api exchangeClientCode --code - --verifier - --port 45999
just snowblocks account sessions --as nora
printf '%s\n' $CODE $VERIFIER | just snowblocks api exchangeClientCode --code - --verifier - --port 45999
just snowblocks account sessions --as nora
```

The first exchange answers with a hidden token, and Nora has one session more. The second is refused with `forbidden` and also ends that session, because a code that is used twice may be stolen.

### The approval page

Start something that listens where the app would, on a free port so that nobody else gets your code, and in an empty folder because it serves what lies there. Note its process ID, then sign in as `nora` in a browser and open the address that this prints:

```sh
PORT=$(python3 -c 'import socket; s = socket.create_server(("127.0.0.1", 0)); print(s.getsockname()[1])')
python3 -m http.server $PORT --bind 127.0.0.1 --directory "$(mktemp -d)" > .data/callback.log 2>&1 &
echo "Listener: $!"
INSTANCE=$(just snowblocks api getReadiness | jq -r .instance_id)
PAGE=$(just snowblocks api getClientAuthorization | jq -r .authorize_url)
CHALLENGE=$(openssl rand -hex 32)
echo "$PAGE?instance=$INSTANCE&challenge=$CHALLENGE&state=$(openssl rand -hex 16)&port=$PORT"
```

**Sign in to the Snowblocks app** names Nora and shows the first eight characters of the challenge as a code. **Allow** leads to `/callback` with `code`, `state` and `instance`. **Cancel** on a new address leads there with `error=access_denied`. `.data/callback.log` has both requests. End the listener by its process ID and delete that file.

### The app itself

Only the app shows its own windows, the system keychain, opening links in the system browser, relaunching, and several connections.

- `just test-desktop` (macOS) drives the real host and the app's interface through the first account, joining, signing in, a new password, relaunch, revocation, several instances and a server that is updated while the app is connected, with data of its own. It opens no window. Run it for a change to any of these. `just build-rust web-build build-desktop-host` builds what it needs, and then `node apps/web/test/desktop.mts --entering` runs only the part about getting in, which also looks for the passwords in every log, file and address.
- `just test-app-update` (macOS) installs the app that was built into a folder of its own and lets it become the next version, with a profile and keychain entries of its own. It starts the app hidden and behind everything. It also refuses what is changed, unsigned or older. The first time it builds for some minutes.
- `just test-homebrew` (macOS, on demand) does the same with a copy from Homebrew, and checks that Homebrew neither undoes nor repeats it.
- `just desktop-check` builds the app and tests which operations it allows. A new operation that the app needs fails there until it is allowed.
- `just desktop-trial` opens the real app on synthetic data in a profile of its own. It takes over part of the screen, so run it only when someone asked for a look at the real app.

Say in your report which of these you ran, and that the windows were not looked at if they were not.

## Gotchas

- On Linux, dropping a file into the desktop app does nothing. Use **Add a file** on [Files](files.md#files-in-the-desktop-app).

- The app looks for a newer version five seconds after it starts. In a checkout and in a test profile it asks nobody, unless `SNOWBLOCKS_RELEASES` names a place. The page for an app that is too old then leads to the download.
- To see that page in a browser, `apps/web/test/app-update.test.tsx` has a stand-in for each of its answers.

- A code is good for one minute, for one challenge and port.
- Without a listener the browser shows an error page after **Allow**, although the approval worked. With this one it says 404, which is right too.
- `just desktop` uses your own app settings and keychain. `just desktop-trial` does not.
- Someone who is signed in changes their address and password in the browser. The app has no field for that.
- `just desktop-trial` needs no browser to sign in. Type the username and password that it prints.
- Allowing a terminal or an agent needs a session of the browser. One of the app is refused with `forbidden`.
