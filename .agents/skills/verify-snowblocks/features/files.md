# Files

List file records and see which fields they have.

## Sub-features

- A file has a name of up to 255 characters and can be about up to 50 contacts, companies and deals.
- Adding one through an ordinary record save is refused. No empty file is left.

## How to get to it

In a terminal and through an agent use the kind `file`.

## Commands and tools

Use the [commands and tools of all records](contacts.md#commands-and-tools).

## Driving it

```sh
just snowblocks record fields file -w Tidewell --as nora
just snowblocks record add file name=Offer.pdf -w Tidewell --as nora
just snowblocks record list file -w Tidewell --as nora
```

The fields include **Name** and **About**. Adding says that it comes later. The list stays empty.

### Uploading and downloading

### The folder and its installation

### Files on a record and previews

### Files in the desktop app

### A missing, wrong or full folder

### Agent transfers

### The list of files

### Activity, trash and erasing

## Gotchas

A file record always needs its content. A name alone cannot create it.
