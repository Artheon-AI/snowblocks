# Notes

Write a note about contacts, companies and deals and find it again by its words.

## Sub-features

- A title takes up to 400 characters. Without it the note is called **Untitled**, and **Untitled note** in the trash and in messages.
- The text takes up to 50,000 characters. Search looks in all of it. A list gives only an excerpt with `partial` set to true.
- About takes up to 50 contacts, companies and deals in all.
- Editors, Admins and the Owner write. Every member reads.
- A note saves itself, and several people can write in it at once.

## How to get to it

In a browser choose **Notes** in the list of the CRM, where all of them are, or open a contact, company or deal and choose its tab **Notes**. A note has the address `?page=record-note-ID`, which the answers to agents give too. In a terminal and through an agent use the kind `note`.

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

### Through an agent

[Call the tools](agents.md#call-a-tool) with `kind` set to `note`. Look for `partial` in `record_list` and read the whole note with `record_show`. Pass `{"note":"A visit","text":"Bring a map."}` to `note_append` and read the note as Félix before the handover. It has both paragraphs. For a replacement with `record_edit`, give the version that you read.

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

Look for **Morning visit** and the tick. Repeat from version 1 with another heading and change the last line too. The new last line stays. The answer has the heading under `conflicts`, with `saw`, `saved` and `want`, its place in the saved text as `line` and in the text that was sent as `want_line`. The current version lets you choose a heading with another edit.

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

Look for the note in Marta's **Notes** and in the answer to `record history` for her, without adding her to About. Search for her current name. The mention keeps her ID when she changes her name. A note accepts up to 200 mentions. An unknown ID stays ordinary text. A note in which nobody wrote a title or a text is refused, also from a terminal.

The first two saves make one version. A different writer, an agent, an undo, ten minutes of rest or an hour of writing ends a stretch. About has its own entry. Use the version at the end of a stretch with `record show --version` or the `version` argument of `record_show`. There is no separate copy of the words between saves. Undo with any mark of the stretch takes it back together and says how many saves it covered. If the stretch began with the note itself, the note goes to the trash and the answer says so.

### The page with all notes

The list stands at the left with the newest note at the top, and the open note beside it. On a phone the list is the page and a note takes its place, with **All notes** to go back. The number in the menu counts all notes, also those of others.

- **Search notes** finds notes that have all the words, in any order, in the title, the text, the name of the writer or the names of the records. A part of a word is enough. If the word stands further behind, the line shows the text around it, from "…" on.
- **By anyone** lists everybody who wrote a note, agents too. **About anything** finds a contact, company or deal, first those with notes. The notes of a company are also those of its contacts and deals, and those that mention it. All three narrow the list together, and the number says "2 of 11".
- **New note** and **N** begin one at once, about the record that was chosen in **About anything**. Search and writer are cleared, so that it is in the list. Without a letter nobody ever had it.
- The first note is open. Once a search leaves out the open note, the first of those that are left opens. Nothing that others do opens another note, and none closes while somebody writes in it.
- Search and filters stay while somebody opens notes, looks at a record and comes back. A reload keeps the open note and shows all others again.
- The address of a note works from everywhere, also if the filters leave it out. A note in the trash says so, with **Restore**. One that was erased or never existed says that it is not here.
- What somebody wrote in a note that was deleted meanwhile stands above the list, to copy, also after a reload.
- A Viewer reads everything and follows links and mentions, and has nothing to change a note with.

After `just fresh`, choose **About anything** as Felix, find Halden Robotics and look for notes that are about its contacts or its deal. Then rename one of these contacts as Nora and search for the new name. `just journey all-notes-browser` goes through all of this with three people, one of them in WebKit as on a phone.

### Naming somebody and linking

Type **@** at the start of a line, after a space or after a bracket, or choose **Mention** below the text. The list **Whom to mention** has up to seven rows: the team, then contacts with their company, companies and deals. Each typed word begins a word of the name, and names that begin with the first word come first. Up and down go round, **Enter** and **Tab** take the marked row, **Esc** closes the list and typing on opens it again. In an email address an @ opens nothing.

After `just fresh`, write `Ask @` as Nora in a note on Halden Robotics, choose Felix, then write ` and @marta q` and choose Marta Queirós. The note stands on her page too. Read what was saved:

```sh
just snowblocks record list note --search "Marta" -w Tidewell --as nora
```

- **⌘Z** or **Ctrl+Z** brings back the letters that were typed, without the list. A mention goes with one Backspace and can be cut and pasted.
- A press on a contact, company or deal opens its page, with **⌘**, **Ctrl** or the middle button in a new tab. A colleague opens nothing and is told nothing.
- Rename Marta as Felix: an open note says the new name at once. In the trash she is paler and says **In the trash**, and once erased she is **Removed contact** and leads nowhere.
- With a second person in the note, add a line above while the list is open. It goes with its line and replaces only what was typed.
- Without a connection the list has the team and says **Could not search**.

**Link** makes a link of the chosen words, or puts the address at the cursor if none are chosen. `https://` is added where it is missing, and an email address becomes `mailto:`. Only `http`, `https`, `mailto` and `tel` can be links, wherever the text comes from. Try `javascript:alert(1)` in the form, in a paste and with `record edit`: it stays words. While you write, **⌘** or **Ctrl** and a press follow a link. Where a note is only read, a press does.

`just journey notes` does this in Chromium, in WebKit and as on a phone.

### Drafts without a connection

Use a browser with a real profile folder, such as `launchPersistentContext` of Playwright, because a private context forgets everything when it closes. Open a contact as Cam, go offline and write in a note and in a new one. Both say **Not saved yet**. Close the browser, open it again with a connection and look at **Notes** without opening either: they are saved within seconds, each once. Look with `record list note` from a terminal.

- **Two windows** with the same note keep their own words. Close one, and the other goes on with them.
- **Somebody else** who signs in on that browser sees nothing of it: no note, no number, no question when they log out. Look in `localStorage` too: the keys name the account.
- **Log out** asks **Log out?** and says how many notes may not be saved. A session that ended by itself asks nothing and removes nothing, and the same person has the words after they sign in.
- **Remove the person** while their browser is closed. Where they land then stands **What you wrote in a note**, with **Copy the text** and **Discard**, also after a reload. Back in the workspace, a message says **A note is not saved** and **Look** opens it.
- **Erase somebody** whom a waiting note mentions. It is not sent. **A note is not saved** leads to it, and **What you wrote** has the lines to look through before **Save**.
- **No room:** let `localStorage.setItem` throw. The note says so while somebody types, and closing the tab asks.

`just journey waiting-notes-browser` does all of this with a browser that closes and opens, and `just journey waiting-notes-webkit` in WebKit. `SNOWBLOCKS_CASE=erased` before it runs one part.

### New note from anywhere

**C** anywhere in the CRM, **Note** in the menu of **New** and **New note** in ⌘K open the window **New note**. On the page of a record, and with a record beside the list, they begin a note there instead. Nobody has it before **Add note**, **Enter** in the title or **⌘Enter**.

Type a title and a text, choose somebody in **About**, and close it with Esc, a press beside it or the tab: everything is there when it opens again. **Cancel** empties it. Without a word it says **Write something first.** Without a connection **Add note** says **Note not saved yet**, and the note waits like any other. **Open** in the message leads to the first record it is about, or to **Notes**. A Viewer has none of it.

### Activity, trash and erasing

The tab **Activity** of a record has the notes that are about it or mention it: **Nora Berg wrote a note**, and below that its title and its first two lines, or **Untitled** and **Empty**. A press on the title opens the whole note there, to read and to write in as on the tab **Notes**, and a second one closes it. That somebody changed or deleted a note is not told there. `record history ID --show note` gives the same notes for one record.

```sh
NOTE=$(just snowblocks record add note "The old plan" text="Meet by the door" about="Marta Queirós" -w Tidewell --as nora | jq -r '.records[0].id')
just snowblocks record remove "$NOTE" -w Tidewell --as nora
just snowblocks record restore "$NOTE" -w Tidewell --as felix
just snowblocks record remove "$NOTE" -w Tidewell --as felix
just snowblocks record erase "$NOTE" --confirm "The old plan" -w Tidewell --as nora
just snowblocks record history -w Tidewell --as nora
```

A note in the trash still opens by its address and says so, with **Restore**. After the erase `record show` finds nothing, and the history has the same entries without a name or a word: `name` is null and `fields` is empty. Erasing takes an Admin or the Owner. In **Trash** it asks once. Whoever was writing in the note gets their words to copy.

When erasing a contact, check **Erase now** for a note that once mentioned them. Correct a first or last name alone before erasing. In an older version, `May` goes and `may` stays. The current text still opens, merges with another writer and undoes. **Contact details elsewhere** also finds an address inside a link or a number with different spacing in an unrelated note. The note stays as written.

## Gotchas

An excerpt is never a value to send back in an edit. Read the note first.
