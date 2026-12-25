# Set up a server

`snowblocks setup` installs Snowblocks on a machine that is always on, so that others can open it. It asks one question and ends with a link that creates the first account. You need no domain. If you run your other services with Docker, see [Run Snowblocks with Docker Compose](compose.md).

There is no release to download yet. Until the first one, setup runs only in the containers of `just test-release`.

## What you need

- A machine with Debian 12, Ubuntu 24.04 or newer, on x86-64 or ARM (64 bit). Other systems with systemd and glibc 2.36 can work too, but nobody tries them.
- 512 MB of memory and about 1.5 GB of free space.
- The right to use `sudo`, or root.
- For people who connect over the internet: a public IPv4 address, with the ports 80 and 443 open in the firewall of your provider and of the machine.

## Run it

```sh
curl -fsSL https://github.com/Artheon-AI/snowblocks/releases/latest/download/install.sh | sh
```

The script installs the command line for you alone and then starts setup. To start it yourself, run `snowblocks setup`.

First it looks at the system, the memory, the space, the ports and what is there already. If something is in the way, it says what and stops, and nothing was changed. Then it asks how people will connect:

- **Directly to this server** makes `https://` with the public address of the machine. Let's Encrypt confirms the address and gives a certificate for it. If the machine does not know its public address, setup asks `checkip.amazonaws.com` for it and says so first. `--ip` avoids that.
- **Only from this machine** makes `http://127.0.0.1:3001`, which nobody else can open.

If you have a proxy already, see [Behind your own proxy](#behind-your-own-proxy).

Before it changes anything it says what it will do and asks whether to go on. Only then it needs your password, for `sudo`.

At the end there is a link. Whoever opens it first and creates an account looks after this Snowblocks, so give it to nobody. It works once, for 30 minutes. Opening it does not use it up. You can also paste it into the desktop app. When it has expired, `snowblocks server setup-code` gives a new one. Once there is an account, setup gives no more links.

### Without a question

Every answer is an option, so a script or an agent can do it:

```sh
snowblocks setup --connect direct --yes
```

| Option | What it says |
| --- | --- |
| `--connect direct` | People connect straight to this machine over the internet |
| `--connect local` | Only this machine connects |
| `--proxy ADDRESS` | People connect through a proxy of your own that answers at this address |
| `--ip IP` | The public IPv4 address, with `--connect direct` |
| `--port PORT` | Where Snowblocks listens on the machine itself, if not at 3001 |
| `--yes` | Do it without asking |
| `--json` | Answer in JSON, as everywhere where there is no terminal |

Without a terminal nothing waits for an answer. Setup says which option is missing. Somebody whose `sudo` asks for a password gets the command to run instead. No option takes a password.

## Run it again

You can run setup again at any time. It goes on where it was stopped, starts what does not run and writes its settings anew. It asks nothing that it knows. It never touches the data, never makes a second database and never updates.

To change how people connect, give the new answer, such as `snowblocks setup --proxy https://crm.example.com`. Accounts and data stay. People sign in again at the new address.

## What is on the machine

| Service | What it is | Runs as | Reached at |
| --- | --- | --- | --- |
| `snowblocks` | Snowblocks | `snowblocks` | `127.0.0.1:3001` |
| `snowblocks-database` | PostgreSQL, only for Snowblocks | `snowblocks-database` | A socket in `/run/snowblocks` |
| `snowblocks-web` | Caddy, only with `--connect direct` | `snowblocks-web` | The ports 80 and 443 |

They start with the machine. [Look after it](#look-after-it) shows how to stop them, read what they say and more.

| Folder | What is in it |
| --- | --- |
| `/opt/snowblocks` | The programs of each version. `current` leads to the one that runs |
| `/var/lib/snowblocks` | The database and the certificates. Copy this, and nothing else is lost |
| `/etc/snowblocks` | Settings that setup writes. `setup.json` is what you answered. There is no secret in them |

Nobody else on the machine can read the database, connect to it or read the certificates. There is no password for the database: PostgreSQL asks the system who connects. A PostgreSQL that you have already is neither used nor disturbed.

Setup writes these files again whenever it runs. To change a service, use `sudo systemctl edit snowblocks`, which has a file of its own.

## Look after it

These commands work on the machine itself, without signing in to Snowblocks. All but `status` and a plain `autostart` need the administrator of the machine, and use `sudo`.

| Command | What it does |
| --- | --- |
| `snowblocks server status` | Says whether Snowblocks and each of its services run. If not, it names the first thing that is wrong and the command that helps. The exit code is 1 then |
| `snowblocks server start` | Starts what does not run, and waits until Snowblocks answers |
| `snowblocks server stop` | Stops all of it. It starts again with the machine |
| `snowblocks server restart` | Starts all of it anew |
| `snowblocks server logs` | Shows the last 50 lines of Snowblocks. `logs database` and `logs web` show the others, `--lines 200` shows more, and `--follow` goes on |
| `snowblocks server autostart off` | From now on it does not start with the machine. `on` changes it back, and without a word it says how it is |
| `snowblocks server setup-code` | Gives a new link for the first account, as long as nobody has one |
| `snowblocks server recover` | Sets a new password for an administrator who cannot sign in any more |

Each of them answers in JSON with `--json`, and wherever there is no terminal.

No log holds a password, a link or a session. The system keeps the logs, also of a Snowblocks that was removed, for as long as it is set to.

### An administrator lost the password

If there is another administrator, they can [make a link](accounts.md#someone-forgot-their-password), and nobody needs the machine for it. Otherwise run this on the machine:

```sh
snowblocks server recover
```

It asks for the new password twice and shows nothing of it. With several administrators it asks which one. All sessions of that person end, and nobody else is changed. A script names the person and writes the password to standard input: `snowblocks server recover ines - < FILE`.

It needs only the database. To let somebody in again before the others can connect, stop Snowblocks and start the database alone with `sudo systemctl start snowblocks-database`.

## Remove it

```sh
snowblocks server uninstall
```

This removes the services, their accounts, the programs and the settings. The data stays in `/var/lib/snowblocks`, where only root can read it, and `snowblocks setup` uses it again.

```sh
snowblocks server uninstall --delete-data
```

This also deletes the database and the certificates, with every account, workspace and block. Nobody can undo it, so it asks for the address of this Snowblocks. A script gives it with `--confirm crm.example.com`.

Whatever is not from Snowblocks stays, also a file that you put into one of its folders. The command names such files. If it is interrupted, run it again.

The command `snowblocks` stays, because it also works with a Snowblocks elsewhere. To remove it too, delete `~/.local/bin/snowblocks` and `~/.local/share/snowblocks`.

## Behind your own proxy

Give the address that people will open. The proxy has to run on the same machine:

```sh
snowblocks setup --proxy https://crm.example.com
```

Setup then starts no web server and leaves the ports 80 and 443 alone. Your proxy leads that address to `http://127.0.0.1:3001` and does this:

- It answers with a certificate that browsers trust.
- It keeps the header `Host`. Snowblocks answers `421` at any other name.
- It names the visitor in `X-Forwarded-For`, by which Snowblocks knows that a request came from elsewhere.
- It waits at least 15 seconds for an answer. The app keeps a request open for up to 8 to show what others change.

With [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) that is all of it:

```caddyfile
crm.example.com {
	reverse_proxy 127.0.0.1:3001
}
```

With [nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html), beside your lines for the certificate:

```nginx
server {
    listen 443 ssl;
    server_name crm.example.com;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

[Limit strangers in the proxy](accounts.md#limit-strangers-in-the-proxy) adds a limit for people who try passwords. For a proxy at a public IP address, see [Open an instance from a phone](../README.md#open-an-instance-from-a-phone).

## When something is wrong

| What setup says | What to do |
| --- | --- |
| Port 443 is in use by nginx | Stop that program, or keep it and use `--proxy` |
| Port 3001 is in use | Choose another one with `--port` |
| Nobody can open the address yet | Open the ports 80 and 443 in the firewall of your provider, then run setup again. Everything else is done already |
| Something else that is called Snowblocks is on this machine | Setup touches nothing that it did not make. Move it away first |
| Snowblocks was started and does not answer | The log that it names says why |

Later, `snowblocks server status` says what is wrong.

[ADR 12](adr/0012-installing-and-updating.md) says why it works like this.
