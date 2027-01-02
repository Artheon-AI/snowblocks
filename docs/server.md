# Set up a server

> **From the first release on.** There is nothing to download yet, so the commands on this page do not work today. Until then, [try Snowblocks from a checkout](../README.md#try-it).

`snowblocks setup` installs Snowblocks on a machine that is always on, so that others can open it. It asks one question and ends with a link that creates the first account. You need no domain. If you run your other services with Docker, see [Run Snowblocks with Docker Compose](compose.md).

## What you need

- A machine with Debian 12, Ubuntu 24.04 or newer, on x86-64 or ARM (64 bit). Other systems with systemd and glibc 2.36 can work too, but nobody tries them.
- Or a Mac with Apple silicon that stays where it is, such as a Mac mini. See [On a Mac](#on-a-mac).
- 512 MB of memory and about 1.5 GB of free space.
- **More memory for a large workspace.** With 100,000 contacts, 400,000 tasks and 50,000 notes on 4 GB, a search in notes can take a little over 150 ms and erasing 500 contacts several seconds. Allow more than 4 GB so that PostgreSQL can keep more of the data in memory. Run large erases at a quiet time if you can. Other people can still save. A note that names someone being erased may have to wait. The app keeps the text and tries again. If a command cannot confirm a save, read the note before trying again.
- The right to use `sudo`, or root.
- For people who connect over the internet: a public IPv4 address, with the ports 80 and 443 open in the firewall of your provider and of the machine.

## Run it

```sh
curl -fsSL https://github.com/Artheon-AI/snowblocks/releases/latest/download/install.sh | sh
```

The script installs the command line for you alone and then starts setup. To start it yourself, run `snowblocks setup`.

First it looks at the system, the memory, the space, the ports and what is there already. If something is in the way, it says what and stops, and nothing was changed. Then it asks how people will connect:

- **Directly to this server** makes `https://` with the public address of the machine. Let's Encrypt confirms the address and gives a certificate for it. If the machine does not know its public address, setup asks `checkip.amazonaws.com` for it and says so first. `--ip` avoids that.
- **Through Tailscale** makes `https://` with the name that the machine has in your Tailscale network. Only devices in that network can open it. See [Through Tailscale](#through-tailscale).
- **Only from this machine** makes `http://127.0.0.1:3001`, which nobody else can open.

One of them is marked. It is Tailscale only on a machine that stays where it is, has no public address of its own, and has a Tailscale that works.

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
| `--connect tailscale` | People connect from the devices in your Tailscale network |
| `--connect local` | Only this machine connects |
| `--proxy ADDRESS` | People connect through a proxy of your own that answers at this address |
| `--ip IP` | The public IPv4 address, with `--connect direct` |
| `--tailscale-port PORT` | Where Tailscale answers, with `--connect tailscale`, if not at 443 |
| `--port PORT` | Where Snowblocks listens on the machine itself, if not at 3001 |
| `--yes` | Do it without asking |
| `--json` | Answer in JSON, as everywhere where there is no terminal |

Without a terminal nothing waits for an answer. Setup says which option is missing. Somebody whose `sudo` asks for a password gets the command to run instead. No option takes a password.

## Run it again

You can run setup again at any time. It goes on where it was stopped, starts what does not run and writes its settings anew. It asks nothing that it knows. It never touches the data, never makes a second database and never [updates](#update-it).

To change how people connect, give the new answer, such as `snowblocks setup --proxy https://crm.example.com`. Accounts and data stay. People sign in again at the new address.

## What is on the machine

This is Linux. [On a Mac](#on-a-mac) the folders and the accounts have other names.

| Service | What it is | Runs as | Reached at |
| --- | --- | --- | --- |
| `snowblocks` | Snowblocks | `snowblocks` | `127.0.0.1:3001` |
| `snowblocks-database` | PostgreSQL, only for Snowblocks | `snowblocks-database` | A socket in `/run/snowblocks` |
| `snowblocks-web` | Caddy, only with `--connect direct` | `snowblocks-web` | The ports 80 and 443 |

They start with the machine. A fourth, `snowblocks-update`, runs only when somebody asks for an [update](#update-it), and for a moment each day and after each start of the machine. It runs as root, because it replaces programs. [Look after it](#look-after-it) shows how to stop them, read what they say and more.

| Folder | What is in it |
| --- | --- |
| `/opt/snowblocks` | The programs of this version and of the one before. `current` leads to the one that runs |
| `/var/lib/snowblocks` | The database in `postgres`, files in `files` and certificates in `web`. [How to copy them](restore.md) |
| `/etc/snowblocks` | Settings that setup writes. `setup.json` is what you answered. There is no secret in them |

Setup gives `files` to the server account alone (mode `0700`). The first update from a version without files makes it too. If the folder goes missing later, put the original disk back and restart the service. Setup and updates leave it missing so that new files cannot hide behind a mount.

Nobody else on the machine can read the database or the files, connect to it or read the certificates. There is no password for the database: PostgreSQL asks the system who connects. A PostgreSQL that you have already is neither used nor disturbed.

While Snowblocks does not run, any account on this machine can take its port and answer in its place, also to passwords. So give accounts here only to people you trust with that.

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
| `snowblocks server update` | Installs the newest version. See [Update it](#update-it) |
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

### If files are unavailable

Run `snowblocks server status` and `snowblocks server logs`. In JSON, look for `files` in the status. It is absent when the folder is working. A missing disk, an empty folder left behind by a mount, a wrong or damaged mark, or read-only permissions stop uploads and cleanup. The rest of the server works. Check the disk and owner and restore the whole folder, including its hidden mark. With less than 1 GB available for uploads, free space on the disk. Existing files still open and cleanup continues on a full disk.

If the original is lost, [prepare a replacement](restore.md#if-the-folder-of-files-is-wrong) and run `snowblocks server go-on-without-files`. It counts what is missing and asks before marking the folder. It deletes nothing. Check the folder carefully. Giving it to this server takes it away from any other instance and allows ordinary cleanup to resume.

## Update it

Before updating, [save the database and then the files](restore.md#make-a-copy-or-move-to-another-machine). The copy that an update makes does not include files. After an erase even a recent database copy can name files that are gone.

Snowblocks looks once a day whether there is a newer version. Each administrator of the instance then hears of it once, in the app. Under **Settings → Snowblocks instance** they see what is new and select **Update**. Nobody else is asked or told, and only an administrator can start it. In a terminal anywhere, `snowblocks version update` does what the button does.

On the machine this does the same, also when the app does not open:

```sh
snowblocks server update
```

Both install the newest version, with the PostgreSQL and the Caddy that belong to it. The command says what it does, how long nobody could use Snowblocks, and how it ended. Nothing updates by itself, and an older version is never installed.

It downloads and checks the new version while everybody goes on working. Only then it stops Snowblocks, copies the database and starts the new version, where nobody can reach it yet. When that answers, everybody can come back. With a small database this takes a few seconds, and copying a large one takes longer. Whoever has the app open sees that Snowblocks is being updated. The app connects again by itself, nobody has to sign in again, and what they were typing stays.

**If something goes wrong before that, the old version comes back with all data.** This is also so after a power cut or a full disk: the machine goes on by itself once it runs again. The administrators and the command hear what was wrong. From the moment when people can use the new version, nothing goes back by itself, because what they wrote since would be lost.

You can stop the command with Ctrl-C. The update goes on, and `snowblocks server update` shows it again. If two people start it at the same time, it runs once and both see it.

- **Space.** It needs room for the new version and for a second database, and looks for it before it changes anything.
- **A copy of the database stays for 14 days**, as it was before the update. It is only for undoing that update, lies on the same disk and is not kept up to date. Only the last two stay, and the space of the others comes back by itself. The files stay in place, even if the old version comes back. For a [backup or move](restore.md), stop Snowblocks and copy `postgres` first, then `files`.
- **A server that was stopped** runs after an update.
- **A database that you moved to another disk** with a link is not updated. The command says so and changes nothing.
- **If neither version starts**, nobody can use Snowblocks, and the data stays as it was. `snowblocks server status` says so, `snowblocks server logs` says why, and `snowblocks server update` tries again.

A script gets the same in JSON from `snowblocks server update --json`. The exit code is 0 when the newest version runs, 2 when nothing was stopped, and 1 when the old version came back or nothing runs.

### What GitHub sees

Our releases are on GitHub, so that is where your server asks: once a day, and when somebody selects **Check now** or starts an update. It fetches the same two files as everyone else, a list of versions and its signature. The request comes from a program called `snowblocks`, and says nothing about your instance: no version, no name, no number of people and nothing by which it could be known again. Like every website, GitHub sees the address from which your server connects, and when.

Snowblocks believes the list only if we signed it. Without the internet it goes on as before and tells nobody.

To turn the daily look off, use **Check once a day** in the same settings, or `snowblocks version daily off`. **Check now** still works then.

### What the European Central Bank sees

As soon as a workspace has a second currency for its deals, your server asks the [European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) what the currencies are worth. It asks once on each working day after the bank has published, and each hour while that fails. As long as every workspace has only its own currency, it never asks. It fetches the same public file as everyone else, `https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml`, which is the address to allow in a firewall. The request comes from a program called `snowblocks` and says nothing about your instance or its currencies. The bank sees the address from which your server connects, and when.

Nothing waits for the answer. Without the internet the last rates stay in use, a deal without a rate is saved like any other, and the Owner and Admins can type a rate themselves.

To turn it off, run `sudo systemctl edit snowblocks`, write these two lines, and restart Snowblocks with `sudo systemctl restart snowblocks`:

```ini
[Service]
Environment=SNOWBLOCKS_RATES=off
```

The rates that it has are kept and still count. `SNOWBLOCKS_RATES` can also be the address of a copy of that file, if your server may only reach machines of yours.

## Remove it

```sh
snowblocks server uninstall
```

This removes the services, their accounts, the programs and the settings. The database and files stay in `/var/lib/snowblocks`, where only root can read them. In a script add `--yes` to keep the data without a question. To use it again, run `snowblocks setup` with the same address and port. A copy from before an update stays there too, and nothing deletes it until Snowblocks is set up again.

```sh
snowblocks server uninstall --delete-data
```

This also deletes the database, its copies, the files and the certificates, with every account, workspace and block. Nobody can undo it, so it asks for the address of this Snowblocks. A script gives it with `--confirm crm.example.com`.

Whatever is not from Snowblocks stays, also a file that you put into one of its folders. The command names such files. If it is interrupted, run it again.

The command `snowblocks` stays, because it also works with a Snowblocks elsewhere. To remove it too, run the command that the answer ends with. It deletes `~/.local/bin/snowblocks`, `~/.local/share/snowblocks` and `~/.config/snowblocks`, or uses Homebrew if that installed it. If you are signed in at another Snowblocks, end that first with `snowblocks logout ADDRESS`.

## Through Tailscale

[Tailscale](https://tailscale.com) connects your own devices over the internet as if they were in one house. It suits a machine at home or in an office that nobody can reach from outside: no port has to be opened, and no public address is needed. Everybody who opens Snowblocks needs Tailscale too, in the same network or with this machine [shared to them](https://tailscale.com/kb/1084/sharing).

Before setup, on the machine:

1. Install Tailscale and sign in.
2. Turn on **MagicDNS** and **HTTPS Certificates** in the [settings of your network](https://login.tailscale.com/admin/dns). The name of the machine is then in the public list of all certificates, so choose one that says nothing private.

```sh
snowblocks setup --connect tailscale
```

Setup says which of these is missing and changes nothing until all of it is there. Then it tells Tailscale to lead `https://` and the name of the machine to Snowblocks, with `tailscale serve`. It never uses Funnel, which would open it to the internet.

- **Something that Tailscale serves already stays.** If there is anything at the port, setup says what and stops. `--tailscale-port 8443` puts Snowblocks beside it, at an address that ends in `:8443`. A browser sends its cookies to every port of a name, so do this only beside something that you trust.
- **The first time can take a minute**, while Tailscale gets the certificate. Some machines cannot open their own name. Setup says so, and another device shows whether it works.
- **A new name for the machine** is a new address. `snowblocks server status` notices it, and `snowblocks setup` moves Snowblocks there. People sign in again, and the data stays.
- **The key of a machine ends after some months**, and then nobody reaches it until somebody signs in to Tailscale there again. For a server, [turn that off](https://tailscale.com/kb/1028/key-expiry).

Another way to connect or `snowblocks server uninstall` takes our route away again and leaves all others. If Tailscale does not answer then, the command says how to remove it by hand.

## On a Mac

The same command sets it up on a Mac, with the same questions and commands. The services start when the Mac starts, before anybody logs in. What is different:

| | |
| --- | --- |
| Everything of ours | `/Library/Application Support/Snowblocks`, with `programs`, `data`, `settings` and `logs`. For a copy, stop the services and save `data/postgres`, then `data/files` and `data/web` |
| The services | `ai.artheon.snowblocks.server.database`, `.snowblocks`, `.web`, `.update` and `.logs`, in `/Library/LaunchDaemons` |
| The accounts | `_snowblocks_database`, `_snowblocks` and `_snowblocks_web`. Nobody can log in with them, and they are not in the list of users |
| The logs | `snowblocks server logs` shows them. Once in an hour, what is larger than 10 MB is moved to a second file, which replaces the last one |

The [server for one person](restore.md) keeps `postgres` and `files` under `~/Library/Application Support/ai.artheon.snowblocks.own/data`. Removing it keeps both unless you also choose to delete the data.

- **After a power cut, FileVault can hold the start.** The disk stays locked until somebody types a password at the Mac, and nothing runs before that, also not Snowblocks. For a Mac that nobody is near, decide whether you need FileVault there.
- **The Tailscale app starts only after somebody logs in.** Until then Snowblocks runs and nobody reaches it through Tailscale. Let the Mac log in by itself, which FileVault does not allow, or install the [variant of Tailscale that runs without the app](https://tailscale.com/kb/1065/macos-variants).
- **A Mac that sleeps answers nobody.** Under **System Settings → Energy**, let it not sleep by itself and start again after a power failure.
- **Removing it** may need the permission to administer the computer for your terminal, because macOS protects accounts, also ours. The command says so and goes on when you run it again.

A laptop goes away with whoever carries it, so there setup marks **Only from this machine**.

## Behind your own proxy

Give the address that people will open. The proxy has to run on the same machine:

```sh
snowblocks setup --proxy https://crm.example.com
```

Setup then starts no web server and leaves the ports 80 and 443 alone. Your proxy leads that address to `http://127.0.0.1:3001` and does this:

- It answers with a certificate that browsers trust.
- It keeps the header `Host`. Snowblocks answers `421` at any other name.
- It names the visitor in `X-Forwarded-For`, by which Snowblocks knows that a request came from elsewhere.
- It allows uploads of 25 MB plus room for the request.
- It waits at least 60 seconds for an answer. Erasing records and deleting a large workspace take the longest.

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
        client_max_body_size 26m;
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

During an [update](#update-it) nothing answers behind the proxy for some seconds. A page that is open waits by itself. Whoever opens the address at that moment sees the error page of your proxy, so tell people to try again after a minute.

[Limit strangers in the proxy](accounts.md#limit-strangers-in-the-proxy) adds a limit for people who try passwords.

### At an IP address

Your own Caddy can get a certificate for a public IPv4 address too, from version 2.11.1 on and with the ports 80 and 443 open. This is the whole Caddyfile, with your address in place of `203.0.113.24`:

```caddyfile
{
	default_sni 203.0.113.24
	on_demand_tls {
		ask http://127.0.0.1:3001/api/address/certificate
	}
}

203.0.113.24 {
	tls {
		issuer acme {
			profile shortlived
		}
	}
	reverse_proxy 127.0.0.1:3001
}

https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:3001
}
```

The last part is for [your own domain](#use-your-own-domain). Caddy asks Snowblocks first, which agrees only to its own addresses. So nobody can order certificates for names that they made up.

## Use your own domain

If Snowblocks opens at an IP address, an instance administrator can add a domain under **Settings → Snowblocks instance → Address**. The page names one record to add at your domain provider. Once it is there, choose **Use this domain**. In a terminal it is `snowblocks address use crm.example.com`.

The IP address keeps working. Each address has sessions of its own, so everyone signs in once more at the domain. New links lead to the domain, and older ones keep the address that they have. If you change or remove a domain, the links to it stop working. [ADR 7](adr/0007-addresses.md) says why it works like this.

A name that you gave to `--proxy` is a domain already, so the page offers no other one.

## When something is wrong

| What setup says | What to do |
| --- | --- |
| Port 443 is in use by nginx | Stop that program, or keep it and use `--proxy` |
| Port 3001 is in use | Choose another one with `--port` |
| Nobody can open the address yet | Open the ports 80 and 443 in the firewall of your provider, then run setup again. Everything else is done already |
| Tailscale is not installed, does not run, is not signed in or gives no HTTPS addresses | Do what it names, then run setup again |
| Tailscale serves something else at the address | Setup never replaces that. Use `--tailscale-port 8443`, or remove it yourself |
| Something else that is called Snowblocks is on this machine | Setup touches nothing that it did not make. Move it away first |
| Snowblocks is being updated | Wait. `snowblocks server update` shows how far it is |
| Snowblocks was started and does not answer | The log that it names says why |

Later, `snowblocks server status` says what is wrong. This is what people see:

| What it shows | What to do |
| --- | --- |
| The browser cannot open the page, or the app says **Could not reach this address** | Look at the connection of the device, the ports 80 and 443, the proxy, and whether the machine is awake |
| An error page of the proxy, such as **HTTP 502** | Snowblocks does not run, or not at the port that the proxy uses |
| **Snowblocks isn’t set up for this address** | The address is not the one from setup or your domain, or the proxy does not keep the header `Host` |
| The page opens, and signing in is refused or cannot be confirmed | Open the address with `https://`, and keep the header `Host` in the proxy |
| **Starting instance** | It waits for its database and goes on by itself. If it stays like that, look whether the database runs |
| **Snowblocks needs attention** | Waiting does not help. `snowblocks server logs` says why. Do what it says, then restart Snowblocks |
| The server is too old for the app or the command line | [Update it](#update-it) |

[ADR 12](adr/0012-installing-and-updating.md) says why it works like this.
