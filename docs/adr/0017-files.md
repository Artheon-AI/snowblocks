# 17. Files lie in a folder beside the database

Date: 2026-12-27. Status: accepted. Changed on 2026-12-30, with the first files: when one leaves the disk, how one gets in and out, and what a page shows of it.

## Context

People will attach files to contacts, companies and deals, such as an offer or a contract. Until now everything is in PostgreSQL, also [photos and pictures](0004-accounts-and-sign-in.md#a-photo-is-a-file-from-a-stranger), which are small and few. A thousand offers are some gigabytes. [Each update](0012-installing-and-updating.md) copies the whole database while nobody can work, and keeps two older copies. Files in it would make every update longer and fill the disk four times.

Most products that people host themselves write files to a folder, in Docker a volume, and can use a bucket that speaks the S3 protocol instead. Some start such a bucket as one more service on the same machine. A few keep files in the database.

## Decision

**A server keeps files in a folder of its own beside the database.** `snowblocks setup` makes it, and with Docker Compose it is a volume of its own. Nobody has to choose or configure anything.

**The code reaches files through one small interface**, to write, read and delete one. Only the folder is behind it at first. A bucket is the second way, for a server that we host for others, or an operator who wants one. It is a setting of the instance, and nothing else in Snowblocks knows the difference.

**The database says what a file is.** Its name, size, type and checksum, who added it and where it belongs are a record like any other, with history, trash and access. On the disk a file has only a random ID, in a folder for its workspace. It is written once and never changed. A new version is a new file.

**A file is only reached through Snowblocks.** It has no public address. Each request checks who asks, as for a picture. One that somebody may not see and one that never was get the same answer. What a stranger could have made is offered as a download and never opened as a page of ours.

**The content goes up first, and then an ordinary save adds the file.** The server counts and checks the bytes while they arrive, and works out the type itself. It writes them under another name, waits until they are on the disk, gives them their name, and only then the database hears of them. So the database never names half a file. An upload belongs to the person who sent it, and only they can put it on a record, once. If the connection breaks, the whole file is sent again, which is fine at this size. There is no limit for the whole request, because a slow line needs minutes. It ends when nothing arrives any more.

**A page fetches the content like any other answer and draws it itself.** Every answer with content is marked as a download, with a type that says nothing, and with no rights should a browser open it anyway. Pictures are shown if the server recognised them. An SVG is only ever shown as a picture, in which no script runs. A PDF is drawn by a library, with scripts off, and with its fonts from this server. The viewer of the browser would need a frame, which our pages forbid, and phones and the desktop app have none or another one. Text is shown as letters. Everything else can be downloaded.

**A file stays on the disk for 15 days after nothing names it any more.** A file in the trash is still named, so its contents go 15 days after the 30 days there. An update keeps its copies of the database for 14 days, so whoever goes back to one still finds the files. "Erase now" removes the content at once. An upload that nobody put on a record goes once the server has run for a day since, and after 15 days at the latest. It also ends when whoever sent it leaves the workspace.

**A file that the database does not know waits 15 days as well, from the day on which this database first saw it.** Its age does not count. After going back to a copy, everything that was added since is unknown, and would otherwise be gone within the hour. The files of a deleted workspace go the same way.

**The folder says to which instance it belongs.** If it belongs to another one, or is empty although the database names files, or is not there at all, Snowblocks runs and does everything else. It takes no new files, removes none, and tells its operator and administrators. If the files are really lost, the operator says once that Snowblocks should go on with this folder. The old ones then say "This file is missing".

**Photos and pictures stay in PostgreSQL**, and attachments of synced mail stay with the mail service until somebody saves one to a record.

| Alternative | Why not |
| --- | --- |
| Files in PostgreSQL | One copy has everything, but each update and each backup carries all files again |
| A bucket from the start | Everyone who hosts Snowblocks needs an account somewhere, or one more service to run and update |
| A bucket of our own on the same machine | The same disk with one more program in between |
| Remove a file once no copy of the database names it | The server cannot see the copies that an update keeps, and knows nothing of those that a person made |
| Send files as text inside a request, like photos | A third more to send, and all of it in memory |
| Name a file by its content, so that the same one is stored once | Deleting then has to know who else uses it. The space it saves is small |

## Consequences

- A backup has to hold the database and the folder. First the database, then the folder: files never change, so every file that the copy of the database names is there.
- An update copies only the database. Somebody who goes back further than 15 days, or to before an "Erase now", finds some files missing. Everything else works. A backup that an operator makes is complete only with the folder, and then has them all.
- Whoever moves an instance or starts a copy of it needs a copy of the folder too. Two instances on one folder have the same mark if one is a copy of the other, so Snowblocks cannot notice that.
- An instance from before that starts with its old Compose file has no volume for files. It runs without them and says what to add.
- With less than 1 GB of free space no new file is taken, so that the database can still write.
- A file can have 25 MB at first, about as much as a mail can carry.
- Moving from the folder to a bucket needs a command that copies and compares. We build it with the bucket.
