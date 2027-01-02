# Run Snowblocks with Docker Compose

> **From the first release on.** There is nothing to download yet, so the commands on this page do not work today. Until then, [try Snowblocks from a checkout](../README.md#try-it).

If you run your other services with Docker, Snowblocks can run beside them, from one file. If you do not use Docker yet, [`snowblocks setup`](server.md) is less work and looks after more for you.

## What you need

- Docker Engine 28 or newer with Compose 2.26 or newer, on x86-64 or ARM (64 bit). `docker version` and `docker compose version` say which ones you have. An older engine lets others in your network reach the port that is meant only for this machine.
- For people who connect over the internet: a public IPv4 address, with the ports 80 and 443 open in the firewall of your provider. You need no domain.

## Start it

```sh
mkdir snowblocks && cd snowblocks
curl -fsSLO https://github.com/Artheon-AI/snowblocks/releases/latest/download/compose.yaml
```

Decide now how people will connect, because the link for the first account leads there. Without a file `.env`, only this machine can open Snowblocks, at `http://127.0.0.1:3001`. The next two parts say what to put into that file for others. Then start it and wait until it is ready:

```sh
docker compose up --detach --wait
```

This shows the link for the first account:

```sh
docker compose exec snowblocks snowblocks-server --setup-link
```

Whoever opens it first and creates an account looks after this Snowblocks, so give it to nobody. It works once, for 30 minutes, and the same command makes a new one. Once there is an account, there are no more links.

## Directly to this machine

Put the public address of the machine into `.env`, beside `compose.yaml`:

```sh
SNOWBLOCKS_PUBLIC_ORIGIN=https://203.0.113.24
COMPOSE_PROFILES=direct
```

The second line also starts a Caddy at the ports 80 and 443. Let's Encrypt confirms the address and gives a certificate for it, mostly within seconds. `docker compose logs web` says why if it does not. A domain that leads to this machine works in place of the IP address. With the IP address you can also [add a domain later](server.md#use-your-own-domain), in the app.

Docker opens these two ports past the firewall of the machine itself.

## Behind your own proxy

Put the address that people will open into `.env`, and nothing else:

```sh
SNOWBLOCKS_PUBLIC_ORIGIN=https://crm.example.com
```

If the proxy runs **on the machine itself**, it leads that address to `http://127.0.0.1:3001`. [What it has to do](server.md#behind-your-own-proxy) and the examples for Caddy and nginx are the same as without Docker.

If the proxy runs **in a container**, it leads that address to `http://snowblocks:3001`, and has to be in the network of Snowblocks. Add this to its own Compose file:

```yaml
services:
  proxy: # as your proxy is called there
    networks: [default, snowblocks]

networks:
  snowblocks:
    name: snowblocks_default
    external: true
```

Such a proxy has to keep the header `Host` and name the visitor in `X-Forwarded-For` as well.

## Change it

Stop it before you change `.env`, and start it again afterwards. Accounts and data stay. When the address is another one, people sign in again there.

```sh
docker compose down
docker compose up --detach --wait
```

`SNOWBLOCKS_PORT` in `.env` chooses another port than 3001 on this machine. What else you want to change belongs into a file `compose.override.yaml` beside the other one, which Compose reads by itself. So you can replace `compose.yaml` with a newer one.

## Update it

Snowblocks looks once a day whether there is a newer version, and tells each administrator once in the app. **Settings → Snowblocks instance** says what is new and shows the two commands from below. It has no button for it, because a container cannot replace itself. [What GitHub sees](server.md#what-github-sees) of this, and how to turn it off, is the same as without Docker.

With a second currency Snowblocks also asks the European Central Bank for its rates. `SNOWBLOCKS_RATES=off` in `.env` turns that off. [What the European Central Bank sees](server.md#what-the-european-central-bank-sees) says the rest.

**Before updating**, make a [complete backup](#copy-or-move-it) in a new folder. Leave Snowblocks stopped until the update. Keep the old Compose file and settings with it. An older version cannot use a database once a newer version has started.

**If you still have the Compose file from before files**, the new image serves records but takes no uploads. `docker compose logs snowblocks` says what to add. The container still reports healthy. In `compose.yaml`, keep the existing settings, replace the socket-only list with both mounts and add the last line to the existing top-level volumes.

```yaml
services:
  snowblocks:
    environment:
      SNOWBLOCKS_FILES: /files
    volumes:
      - socket:/run/snowblocks:ro
      - files:/files

volumes:
  files:
```

Docker gives a new named volume to user 65532 from the image. A bind mount like `./files:/files` keeps the host folder's owner. Use a private folder just for this instance. Give it to UID and GID 65532 as seen **inside** the container and set mode 0700. With rootless Docker the numbers on the host differ. For a new empty folder run:

```sh
mkdir -m 700 files
docker run --rm --network none -v "$PWD/files:/files" postgres:17-bookworm chown 65532:65532 /files
```

Get the newest version and start it:

```sh
docker compose pull
docker compose up --detach --wait
```

Whoever has the app open sees that Snowblocks is away and is connected again afterwards.

This also brings security fixes of PostgreSQL 17 and Caddy. Nothing updates by itself. To stay at one version, name it in `.env`, such as `SNOWBLOCKS_VERSION=0.2.0`.

To go back, name the earlier version in `.env`. Stop Snowblocks. Before replacing the database, [check for changed passwords and erasures](restore.md#go-back-to-a-copy-of-the-database) in the current one. Keep the files volume, even for a version that ignores it. A file erased since the backup may already be gone from this volume. To put the matching files back too, [restore both into a fresh project](#copy-or-move-it).

To replace just the database, use an unused name in place of `replaced` and the path of the dump from before the update:

```sh
docker compose stop snowblocks
docker compose exec database psql -U snowblocks snowblocks
# After the checks, leave psql with \q.
docker compose exec -T --user postgres database psql postgres -c 'ALTER DATABASE snowblocks RENAME TO replaced'
docker compose exec -T --user postgres database createdb --owner snowblocks snowblocks
docker compose exec -T --user postgres database pg_restore --exit-on-error --dbname snowblocks <backup/snowblocks.dump
```

Before starting the server, open the restored database with `docker compose exec database psql -U snowblocks snowblocks`. Follow steps 3 and 4 of [Go back to a copy](restore.md#go-back-to-a-copy-of-the-database) before you run `docker compose up --detach --wait`. It explains how to end the sessions the copy brings back.

## If files are unavailable

Run `docker compose logs snowblocks` and `docker compose exec snowblocks snowblocks-server --ready`. The container stays healthy when it cannot take files. Check the volume at `/files`, the mount, its owner and the hidden `.snowblocks` mark. A missing, empty, wrong or read-only folder stops uploads and cleanup. On a full disk free space until at least 1 GB is available for uploads. Files still open and expired contents can still go.

Restore the whole volume first if you can. **Only if it is lost**, [prepare a replacement](restore.md#if-the-folder-of-files-is-wrong), then use the running container.

```sh
docker compose exec snowblocks snowblocks-server --go-on-without-files
```

Check the counts and type `go-on` to mark this volume. For a script use `exec -T` and append `--confirm go-on`. The command deletes nothing. It takes the volume away from any other instance and lets cleanup resume. After a move, if you see this warning, check that the database and volume came from the same backup before doing anything.

## Copy or move it

Ask everyone to save. Stop Snowblocks and leave the database running for the dump. Run these commands beside `compose.yaml`. Choose an unused backup folder. The names assume the project `snowblocks`. Check with `docker compose config` first and replace `snowblocks_files` everywhere below if yours differs. Keep the dump and archive private, together and off this machine. A complete backup needs both, in this order.

```sh
umask 077
mkdir backup &&
  docker compose stop snowblocks &&
  docker compose exec -T --user postgres database pg_dump --format custom snowblocks >backup/snowblocks.dump
```

Only after that succeeds, copy the files. If you mounted a host folder, copy it in full instead. Skip this step only for a version from before files.

```sh
docker volume inspect snowblocks_files &&
  docker run --rm --network none -v snowblocks_files:/files:ro postgres:17-bookworm tar -C /files -cf - . >backup/files.tar
```

If any command fails, keep earlier backups and start again in another folder. Check the dump and archive before you rely on them. Save `compose.yaml`, your settings and any certificates separately. For a backup alone, start Snowblocks with `docker compose up --detach --wait`.

For a move, leave the original stopped. A copy has the same mark, so Snowblocks cannot tell if you give both the same folder. On the destination use a fresh project with its own volumes. Put the Compose file, settings, `snowblocks.dump` and `files.tar` together in the new project. Check the volume name there too. Stop at the first error. Restore the database first and then extract the archive into a **new, empty** volume. Never let a copy share the original's files.

```sh
docker compose up -d database
docker compose exec -T database sh -c 'until [ "$(cat /proc/1/comm)" = postgres ] && pg_isready -U postgres; do sleep 1; done'
docker compose exec -T --user postgres database pg_restore --exit-on-error --dbname snowblocks <snowblocks.dump
docker compose create snowblocks
docker run --rm -i --network none -v snowblocks_files:/files postgres:17-bookworm tar -C /files -xpf - <files.tar
```

For an earlier backup, [check access](restore.md#go-back-to-a-copy-of-the-database) before starting Snowblocks. Only after both copies are in place, run `docker compose up --detach --wait`. Sign in, check a note and a task with its day, compare a download with the original and try a new upload.

## What runs

| Service | What it is | Reached at |
| --- | --- | --- |
| `snowblocks` | Snowblocks, as a user without any rights, in an image that it cannot change | `127.0.0.1:3001` on this machine |
| `database` | The official image of PostgreSQL 17 | A socket that it shares with Snowblocks |
| `web` | The official image of Caddy, only with `COMPOSE_PROFILES=direct` | The ports 80 and 443 |

They start with Docker, unless you stopped them.

The database has no network, so nothing can connect to it but Snowblocks. It has no password either: the socket is in a volume that only the two of them have. Do not give the volume `snowblocks_socket` to another container.

Everything that has to last is in the volumes `snowblocks_database`, `snowblocks_files` and `snowblocks_certificates`. They stay when you remove the containers with `docker compose down`. **`docker compose down --volumes` deletes them, with every account and every file in them.**

## When something is wrong

| What you see | What to do |
| --- | --- |
| `up` says that `snowblocks` is unhealthy | `docker compose logs snowblocks` says why |
| `SNOWBLOCKS_PUBLIC_ORIGIN must be one HTTPS origin` in the log | Write the address in `.env` as a browser shows it, with `https://` and nothing behind it |
| It waits for the database, and the first start was interrupted | The database is only half made. Only on a first install with nothing to keep, delete it with `docker compose down --volumes` and start again |
| "Snowblocks isn't set up for this address" in the browser | The address is not the one in `.env`, or your proxy does not keep the header `Host` |

An administrator who has lost their password sets a new one here. This asks for it without showing it:

```sh
read -rs password
printf '%s\n' "$password" | docker compose exec -T snowblocks snowblocks-server --recover-admin USERNAME
```

[ADR 12](adr/0012-installing-and-updating.md) says why it works like this.
