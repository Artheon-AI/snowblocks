# Notes

Write a note about contacts, companies and deals and find it again by its words.

## Sub-features

- A title takes up to 400 characters. Without it the note is called **Untitled**, including in the trash.
- The text takes up to 50,000 characters. Search looks in all of it. A list gives only an excerpt with `partial` set to true.
- About takes up to 50 contacts, companies and deals in all.
- Editors, Admins and the Owner write. Every member reads.
- A note saves itself, and several people can write in it at once.

## How to get to it

In a browser open a contact, company or deal and choose the tab **Notes**. In a terminal and through an agent use the kind `note`.

## Commands and tools

Use the [commands and tools of all records](contacts.md#commands-and-tools).

| Command | Tool |
| --- | --- |
| `note append` | `note_append` |

## Driving it

```sh
NOTE=$(just snowblocks record add note text="Meet near the lighthouse" -w Tidewell --as nora | jq -r '.records[0].id')
just snowblocks record list note --search lighthouse -w Tidewell --as felix
just snowblocks record show "$NOTE" -w Tidewell --as felix
just snowblocks record edit "$NOTE" --version 1 title="A visit" -w Tidewell --as felix
just snowblocks record history "$NOTE" -w Tidewell --as nora
```

The list says **Untitled** and shows the first words. Only the direct read has `text`. The history names Felix and the title. The note stays.

After `just fresh`, look at **Importing the warehouse roster** on Halden Robotics. Adam wrote it first and Nora changed it. It mentions a contact, company, deal and member. **Kestrel before the demo** was written by Nora’s agent. Fenna Bos has an untitled note. In Oatfield Bakery, Oscar wrote **Brød til kafeen** about Kvernmill and the deal for its café.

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

Give two people a browser of their own and open the notes of the same record. The text is the textbox **Note**, and what one types stands with the other about two seconds after they rest. Nothing says that it was saved.

Take the connection from one of them and type. **Not saved yet** stands below the text until the connection is back. Let both change the same line meanwhile. The one who was away then has **Use saved**, **Keep mine** and **Keep both** at that line, and can go on typing. Reload before you choose: the question is still there. Choose, and read the note with `record show`.

For an agent beside somebody who types, add a line above theirs with `record edit`. It comes in and the cursor stays in its word. **⌘Z** or **Ctrl+Z** takes back only what they typed themselves.

Whoever loses the connection, writes, and then loses the note or the access finds their text with **Copy the text**.

`just journey notes-together-browser` does all of this, in Chromium and WebKit and as on a phone. `NOTES_SECONDS=60` before it lets them write for a minute.

### Notes on a record

The tab **Notes** has the number of notes in its name. The newest stands there open and the others are a line each: title, writer, first words and when. A press on a line opens it, the turned arrow **Close the note** closes it, and several can be open. The next 30 lines come while you scroll. A record in the trash has no such tab.

**Note** at the top of the page, **New note** in the tab and the key **C** begin one, also in the side view. The cursor is in the title and **Enter** leads to the text. From its first letter the note is saved, and the tab counts it. Leave one without a letter: nobody ever had it, and nothing is in the trash or to undo.

Under the title are the records that the note is about. **Take it off** removes one and the plus adds one. On the page of a contact a new note is about the contact and its main company, and on the page of a deal about the deal and its company. A company shows the notes of its contacts and deals as well, each once:

```sh
just snowblocks record add note "Night shift" about="Marta Queirós" text="Prefers a call." -w Tidewell --as nora
```

It is on the page of Marta Queirós and on the page of the company where she works.

To see that no word gets lost, type a title and a text and leave within a second: another tab, the arrow, **J**, Escape in the side view, a reload. The note is there once with every word. A Viewer has the same tab without the editor, the buttons and the key.

### Mentions and earlier versions

`note append NOTE TEXT` and the tool `note_append` add a paragraph or continue a list. A person in a terminal can give `@PATH` or pipe UTF-8 text with `-`. A tool always takes the text itself.

```sh
CONTACT=$(just snowblocks record show "Marta Queirós" -w Tidewell --as nora | jq -r '.record.id')
NOTE=$(just snowblocks record add note "The next visit" text="Meet by the door" -w Tidewell --as nora | jq -r '.records[0].id')
just snowblocks note append "$NOTE" "Ask @[contact:$CONTACT]" -w Tidewell --as nora
printf '1. Bring a map\n2. Call ahead' | just snowblocks note append "$NOTE" - -w Tidewell --as felix
just snowblocks record history "$NOTE" -w Tidewell --as felix
just snowblocks record show "$NOTE" --version 2 -w Tidewell --as felix
```

Look for the note in Marta's **Notes** and in the answer to `record history` for her, without adding her to About. Search for her current name. The mention keeps her ID when she changes her name. A note accepts up to 200 mentions. An unknown ID stays ordinary text.

The first two saves make one version. A different writer, an agent, an undo, ten minutes of rest or an hour of writing ends a stretch. About has its own entry. Use the version at the end of a stretch with `record show --version` or the `version` argument of `record_show`. There is no separate copy of the words between saves. Undo with any mark of the stretch takes it back together and says how many saves it covered.

### The notes list

### Naming somebody and linking

### Drafts without a connection

### Activity, trash and erasing

## Gotchas

An excerpt is never a value to send back in an edit. Read the note first.
