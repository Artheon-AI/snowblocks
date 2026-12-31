# Files

Put a file on a contact, company or deal and get it back.

## Sub-features

- A file has a name of up to 255 characters and can be about up to 50 contacts, companies and deals.
- An upload belongs to one person in one workspace. One save can use it once. Size and Type come from the server.

## How to get to it

In a terminal and through an agent use the kind `file`.

## Commands and tools

Use the [commands and tools of all records](contacts.md#commands-and-tools).

| Command | Tool |
| --- | --- |
| `file add` | None. This takes a local path. Agents have no file transfer tool yet. |
| `file get` | None. This takes a local path. Agents have no file transfer tool yet. |

## Driving it

```sh
just snowblocks record fields file -w Tidewell --as nora
just snowblocks record add file name=Offer.pdf -w Tidewell --as nora
just snowblocks record list file -w Tidewell --as nora
```

The fields include **Name**, **About**, **Size** and **Type**. A name alone gives directions to `file add`.

### Uploading and downloading

```sh
just snowblocks record add company name="Lake Works" -w Tidewell --as nora
just snowblocks file add README.md --about "Lake Works" -w Tidewell --as nora
just snowblocks record edit README.md name=Offer.md -w Tidewell --as nora
just snowblocks file get Offer.md --to .data -w Tidewell --as mia
```

Compare the bytes with `cmp README.md .data/Offer.md`. A second download to that path must leave it untouched. A file can be up to 25 MB.

### The folder and its installation

The checkout uses `.data/files` beside `.data/postgres`. Both go with `just fresh` or `just reset-db`. A standalone server without `SNOWBLOCKS_FILES` still serves records and refuses uploads.

### Files on a record and previews

### Files in the desktop app

### A missing, wrong or full folder

### Agent transfers

### The list of files

### Activity, trash and erasing

## Gotchas

A file record always needs its content. A name alone cannot create it.
