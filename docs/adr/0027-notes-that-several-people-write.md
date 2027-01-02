# 27. A note is a text that several people can write

Date: 2026-12-30. Status: accepted.

## Context

People, the search and agents all have to read and write notes. Two people can write in the same one, one of them without a connection. [ADR 18](0018-how-records-are-saved.md) compares a field as a whole: the second person would have to choose between two texts of a page each. It also keeps the value before and after for ever, which for a text that saves itself every few seconds is the whole text, hundreds of times.

An editor that is live for everybody keeps a second form of the text, which only it understands, and a connection that never ends. Projects that have this report lost words where something else, such as an agent, writes into an open text.

## Decision

**A note is saved as Markdown with a closed set of formats:** paragraph, two headings, bulleted and numbered list, tick boxes, bold, italic, link and mention. Whatever else somebody or an agent writes stays as letters. It is neither dropped nor run. The server and the page each read the format, and the same examples and generated texts test both.

**A mention is saved as the kind and the ID, never as a name.** Whoever reads the note gets the name of today, also an agent. A search for a name finds the notes that mention them. After erasing it says "Removed contact". Beside the text stands a row for each mention: who was named, by whom, in which change and since when. A mention that is moved within one stretch, or comes back through an undo, keeps its row, so nobody is named a second time by it.

**What two people wrote is put together line by line.** A save says which text it began with. The server compares after it has locked the note. Changes to different lines both count, and so do two additions at the same place. If both changed the same line, everything else is saved, and the second person sees both versions of that line and chooses when they like. They can go on writing meanwhile. An agent that replaces a text says which version it read, and can add to the end without that.

**A note saves itself** when somebody rests for about two seconds and when they leave it. If an answer is lost, the page first finds out what became of that save. Otherwise somebody would collide with their own words.

**The history has one version for each stretch of writing.** A stretch is what one person writes in the title and text of a note until they rest for ten minutes, somebody else writes, or an hour is over. Each save keeps its row in the history, with its revision and its mark. Only the last one of the stretch has the texts, and the others say which one that is. So everybody hears of each save, a repeated one is recognised, and undoing any of them undoes the stretch. What an agent saves is never joined, because its [run](0018-how-records-are-saved.md#one-history-for-all-blocks) has to be exact.

**What the server does not have yet stays on the machine.** Only the title and text of notes do, for the account and workspace that wrote them, also after a restart. The note then says "Not saved yet". Signing out asks before it removes them. If the note is gone meanwhile, or the access, the person can still copy their text.

**A text from before an erase is not saved unseen.** It could bring back the name that was just removed, and the server does not know that name any more. So the page takes the text of the server and shows the person the lines that they wrote themselves. They look through them and save again.

**The page uses ProseMirror,** which can change a text under the cursor without moving it. It loads only when somebody writes. Undo in the text takes back only one's own words.

| Alternative | Why not |
| --- | --- |
| A live document for everybody (CRDT) | A second form of each note, which search, history and agents cannot read, and in which an erased name lives on |
| Choose between two whole texts | One word of a colleague stops a page of notes |
| Put changes within a line together | It can make a sentence that nobody wrote |
| Save the form of the editor, or HTML | Agents and people in a terminal would have to write it, and another editor means converting every note |
| Save only when somebody leaves the note | A crash loses an hour |
| Keep only what changed in the history | Every reader has to put the text together, and erasing a name has to find it in pieces |
| A ready-made layer over the editor | We need ten formats, and its own Markdown still loses text |

## Consequences

- A note has no tables, pictures or code. A format that we add later needs a rule for how it is saved.
- Nobody sees the cursor of somebody else. What they wrote shows after a few seconds.
- A note can have 50,000 characters. Lists, the timeline and what other records link to get only the title and the first words.
- An hour of typing leaves some hundred short rows in the history.
- In a note about the contact or one that mentioned them, erasing replaces the whole name, addresses and numbers. A first or last name alone stays for a person to correct in the current text. [Earlier texts](0018-how-records-are-saved.md#trash-and-erasing) lose it when the capitals match.
