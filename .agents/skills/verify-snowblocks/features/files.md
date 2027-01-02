# Files

Put a file on a contact, company or deal and get it back.

## Sub-features

- A file has a name of up to 255 characters and can be about up to 50 contacts, companies and deals.
- An upload belongs to one person in one workspace. One save can use it once. Size and Type come from the server.

## How to get to it

On the page of a contact, a company or a deal, the tab **Files**. In a terminal and through an agent use the kind `file`.

## Commands and tools

Use the [commands and tools of all records](contacts.md#commands-and-tools).

| Command | Tool |
| --- | --- |
| `file add` | `file_add` |
| `file get` | `file_get` |

## Driving it

```sh
just snowblocks record fields file -w Tidewell --as nora
just snowblocks record add file name=Offer.pdf -w Tidewell --as nora
just snowblocks record list file -w Tidewell --as nora
```

The fields include **Name**, **About**, **Size** and **Type**. A name alone gives directions to `file add`.

After `just fresh`, look at **Northgate contract 2026.pdf** on Northgate Freight. Its three pages include Czech text. Halden Robotics has **Warehouse 2.png**, a spreadsheet, a CSV and a text file. Its pilot deal has the Word document **Pilot terms, draft.docx**. In Oatfield Bakery, Kvernmill has **Levering.txt**.

### Uploading and downloading

```sh
just snowblocks record add company name="Lake Works" -w Tidewell --as nora
just snowblocks file add README.md --about "Lake Works" -w Tidewell --as nora
just snowblocks record edit README.md name=Offer.md -w Tidewell --as nora
just snowblocks file get Offer.md --to .data -w Tidewell --as mia
```

Repeat `--about` to put one file on several records, up to 50. Compare the bytes with `cmp README.md .data/Offer.md`. A second download to that path must leave it untouched. A file can be up to 25 MB. The app, the commands and the tools count 1,048,576 bytes as 1 MB.

### The folder and its installation

In a disposable checkout add a file and record its checksum. Move the folder aside, make an empty one there and check `just snowblocks dev doctor`. The server stays ready, an upload fails and a contact can still be added. Put back the original folder including its hidden mark, then download the file and compare the checksum. Never accept a replacement on somebody else's server.

The checkout uses `.data/files` beside `.data/postgres`. Both go with `just fresh` or `just reset-db`. A standalone server without `SNOWBLOCKS_FILES` still serves records and refuses uploads.

### Files on a record and previews

Open a deal as nora and as felix, both on **Files**, and as mia, who is a Viewer. Give the input **Files to add** a PDF, a picture and an SVG with a script in it, several at once.

- All three people see the new rows without a reload, the newest first: the name, who added it and when, and the size.
- A company shows the files of its contacts and deals too, each of them once.
- mia has no **Add a file**, no box to drop on and no **Remove**. What she drops is not taken. A record in the trash shows its files and takes no new ones.
- Files can be dropped anywhere on the tab, also below the list, and the tab has a dashed line while they are over it. Beside it nothing is taken, and no dropped file ever opens in place of Snowblocks. A folder gets a row that says so.
- While one goes up its row is faded, with a thin bar and **Stop**. Three go at a time. Nothing of a stopped one stays on the record.
- **Remove** is there when you point at a row or reach it with the keyboard, and always on a touch screen. It asks nothing, and the message has **Undo**. The file is also in the trash.
- A press on a row opens a window with **Download** and **Close**. The keyboard starts on **Download**, and goes back to the row after Escape. On a phone the window comes from below.
- A PDF and a picture are drawn. Text whose name ends with `.txt`, `.md`, `.csv` or `.json` is shown as letters, the first 20,000 of them, and then **The rest is in the file**. Everything else says "There is no preview for this kind of file." What counts is **Type**, which the server finds out, and not the name: text called `page.png` has no preview.
- **Download** saves the same bytes under the same name.
- Removing the file in another session while its window is open takes its content away and says so.

To see one that does not get there, block `**/files/upload` in the browser and add a file. Its row says why, with **Try again** and **Dismiss**. On another page a message says it, and its **Show** leads to the row. If the record went to the trash, it offers **Restore** instead, and **Try again** works after that. A file above the limit in `catalog/file-limit.json` is refused before it goes anywhere. The browser asks before somebody leaves while a file is on its way or has failed.

`just journey files-dropped-browser` drops ten files at once as from a folder, stops one that the server has already, and removes one while a colleague looks at it. `just journey files-safe-browser` looks at files that try to run something in Chromium, Firefox and WebKit, also under the policy of the desktop app. `just journey files-browser` does the main way for three people, with a save whose answer gets lost and an access that ends while a file is open.

### Files in the desktop app

Use the server of a checkout, because the one of `just desktop-trial` has no folder for files.

- A file of 25 MB goes up with its progress and comes back the same.
- **Download** says what it is called in Downloads. The same file again gets a number, and `What next?.pdf` becomes `What next_.pdf`.
- **Show** selects it in the file manager. After it was moved or deleted there, the app says that it is not in Downloads any more.
- Files can be dropped on the tab from the file manager. On Linux nothing happens then, because WebKitGTK 2.52 tells no page about dropped files. **Add a file** works.
- Closing the window while a file is on its way or has failed asks first.
- On a Mac `xattr -p com.apple.quarantine` shows that it came from the internet.

### A missing, wrong or full folder

Stop the server, give `.data/files` another name and start it again. An administrator reads why in **Settings → Snowblocks instance**, in the card under **Version**, with what to do. Everybody else only reads in the row of a file that this server can’t take files right now. Give the folder its name back afterwards.

To see one file without its content, move it out of `.data/files`. Its window and **Download** say "This file is missing."

### Agent transfers

[Call the tools](agents.md#call-a-tool) as Nora. For example, give `file_add` the arguments `{"about":"Lake Works","name":"Slip.txt","text":"Berth 6"}` and `file_get` the arguments `{"file":"Slip.txt"}`. Call `file_add` with `about`, `name` and optionally `also` for more records. Give `text` for up to 20,000 characters, including an empty text. A path in the text stays letters. Call `file_get` with `file` set to the returned ID. Look for the name and text under `written`. Longer texts give `shown` and `characters` as well.

Omit `text` to send a PDF. Use the command under `sh` on macOS and Linux or `powershell` on Windows in the folder with the file. Check the local name before sending. The command works once for ten minutes. Keep it private. After a lost answer, check with `record_list` before asking for another upload. Fetch the PDF with `file_get`, run its command and compare the bytes. A second download with the same pass fails. A server without a folder for files says so and gives no pass. A Viewer can fetch it and cannot add it.

### The list of files

There is no page of all files. Use the record commands with the example above.

```sh
just snowblocks record list file --where "around is Lake Works" -w Tidewell --as mia
just snowblocks record show Offer.md -w Tidewell --as mia
just snowblocks record history Offer.md -w Tidewell --as mia
```

Look for the new name, the original size and the rename. Use `about` for direct links only. Neither search looks inside a file.

### Trash and erasing

```sh
FILE=$(just snowblocks record show Offer.md -w Tidewell --as mia | jq -r '.record.id')
just snowblocks record remove "$FILE" -w Tidewell --as nora
just snowblocks record list file --trash -w Tidewell --as mia
just snowblocks record restore "$FILE" -w Tidewell --as felix
PLACE=$(mktemp -d)
just snowblocks file get "$FILE" --to "$PLACE" -w Tidewell --as mia
cmp README.md "$PLACE/Offer.md"
just snowblocks record remove "$FILE" -w Tidewell --as nora
just snowblocks record erase "$FILE" --confirm Offer.md -w Tidewell --as nora
```

Check the trash for the name and the original size. `file get` refuses a file in the trash, and a pass from before does too. The download after restore must match `README.md`. After erasure the record and its contents are gone. The earlier download on your machine stays.

In **Trash** a file has **Erase now**, which asks once. A file that is about others too stays when one of them is erased. The window names it there, and a press on the name opens the look at it. Correct a first or last name alone before erasing. Earlier file names lose it when the capitals match. **Contact details elsewhere** also finds full names, email addresses and numbers in unrelated file names, including an address before `.pdf`. These names stay.

### Activity

A file stands in **Activity** of each record that it is on, and of the company of those, as **Nora Berg added Offer.pdf**, at the time when it was added. A press on its name opens the look at the file, and Esc leads back to the name. A file in the trash has no line. While somebody looks at one that a colleague removes, the window says **This file is not there any more.**

## Gotchas

A file record always needs its content. A name alone cannot create it.

A link in a PDF opens only if it leads to a web address, a mail or a telephone number. A PDF has no zoom here. It can need fonts from this machine, and a field in a form shows only what the PDF saved as its picture. Try **Download** if something looks missing.
