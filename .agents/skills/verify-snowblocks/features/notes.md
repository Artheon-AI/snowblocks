# Notes

Write a note about contacts, companies and deals and find it again by its words.

## Sub-features

- A title takes up to 400 characters. Without it the note is called **Untitled**, including in the trash.
- The text takes up to 50,000 characters. Search looks in all of it. A list gives only an excerpt with `partial` set to true.
- About takes up to 50 contacts, companies and deals in all.
- Editors, Admins and the Owner write. Every member reads.

## How to get to it

In a terminal and through an agent use the kind `note`.

## Commands and tools

Use the [commands and tools of all records](contacts.md#commands-and-tools).

## Driving it

```sh
NOTE=$(just snowblocks record add note text="Meet near the lighthouse" -w Tidewell --as nora | jq -r '.records[0].id')
just snowblocks record list note --search lighthouse -w Tidewell --as felix
just snowblocks record show "$NOTE" -w Tidewell --as felix
just snowblocks record edit "$NOTE" --version 1 title="A visit" -w Tidewell --as felix
just snowblocks record history "$NOTE" -w Tidewell --as nora
```

The list says **Untitled** and shows the first words. Only the direct read has `text`. The history names Felix and the title. The note stays.

### Formatting, merging and stretches of writing

To try two writers on one text, use a fresh title and keep the first version.

```sh
VISIT=$(mktemp)
printf '# Visit\r\n\r\n[ ] Call\r\nSend a letter\r\n' > "$VISIT"
NOTE=$(just snowblocks record add note "Planning the visit" text=@"$VISIT" -w Tidewell --as nora | jq -r '.records[0].id')
rm "$VISIT"
printf '## Visit\n\n- [x] Call\n\nSend a letter' | just snowblocks record edit "$NOTE" --version 1 text=- -w Tidewell --as felix
printf '## Morning visit\n\n- [ ] Call\n\nSend a letter' | just snowblocks record edit "$NOTE" --version 1 text=- -w Tidewell --as nora
just snowblocks record show "$NOTE" -w Tidewell --as felix
```

Look for **Morning visit** and the tick. Repeat from version 1 with another heading and change the last line too. The new last line stays. The answer has the heading under `conflicts`, with `saw`, `saved` and `want`. The current version lets you choose a heading with another edit.

Without `--version` a text edit is refused. A missing file is refused too. `text=@@someone` writes **@someone**. In the tools, give the text itself, even when it begins with @.

### Writing together

### Notes on a record

### Mentions and earlier versions

### The notes list

### Naming somebody and linking

### Drafts without a connection

### Activity, trash and erasing

## Gotchas

An excerpt is never a value to send back in an edit. Read the note first.
