# 17. Files lie in a folder beside the database

Date: 2026-12-27. Status: accepted.

## Context

People will attach files to contacts, companies and deals, such as an offer or a contract. Until now everything is in PostgreSQL, also [photos and pictures](0004-accounts-and-sign-in.md#a-photo-is-a-file-from-a-stranger), which are small and few. A thousand offers are some gigabytes. [Each update](0012-installing-and-updating.md) copies the whole database while nobody can work, and keeps two older copies. Files in it would make every update longer and fill the disk four times.

Most products that people host themselves write files to a folder, in Docker a volume, and can use a bucket that speaks the S3 protocol instead. Some start such a bucket as one more service on the same machine. A few keep files in the database.

None of it is built. It comes with the files of the CRM.

## Decision

**A server keeps files in a folder of its own beside the database.** `snowblocks setup` makes it, and with Docker Compose it is a volume of its own. Nobody has to choose or configure anything.

**The code reaches files through one small interface**, to write, read and delete one. Only the folder is behind it at first. A bucket is the second way, for a server that we host for others, or an operator who wants one. It is a setting of the instance, and nothing else in Snowblocks knows the difference.

**The database says what a file is.** Its name, size, type and checksum, who added it and where it belongs are a record like any other, with history, trash and access. On the disk a file has only a random ID, in a folder for its workspace. It is written once and never changed. A new version is a new file.

**A file is only reached through Snowblocks.** It has no public address. Each request checks who asks, as for a picture. What a stranger could have made is offered as a download and never opened as a page of ours.

**Photos and pictures stay in PostgreSQL**, and attachments of synced mail stay with the mail service until somebody saves one to a record.

| Alternative | Why not |
| --- | --- |
| Files in PostgreSQL | One copy has everything, but each update and each backup carries all files again |
| A bucket from the start | Everyone who hosts Snowblocks needs an account somewhere, or one more service to run and update |
| A bucket of our own on the same machine | The same disk with one more program in between |
| Name a file by its content, so that the same one is stored once | Deleting then has to know who else uses it. The space it saves is small |

## Consequences

- A backup has to hold the database and the folder. First the database, then the folder: files never change, so every file that the copy of the database names is there.
- An update copies only the database. A file goes from the disk only after the last copy that names it is gone. "Erase now" is the exception and removes it at once.
- A file that was written while its record was not saved belongs to nobody. The server looks for those and removes them.
- A file can have 25 MB at first, about as much as a mail can carry.
- Moving from the folder to a bucket needs a command that copies and compares. We build it with the bucket.
