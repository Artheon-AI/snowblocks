# The text of a note

The text of a note is saved as Markdown with ten formats and nothing else: paragraph, heading, small heading, bulleted list, numbered list, tick boxes, bold, italic, link and mention ([ADR 27](../../../../docs/adr/0027-notes-that-several-people-write.md)). Whatever is not one of them is letters: it is shown as it was written, never dropped, never run.

`examples.json` beside this file has a case for every rule here, for everybody who reads or writes such a text. The page does both in `apps/web/src/features/native-blocks/notes`: `read.ts`, `tidy.ts` and `write.ts`.

Three things are always true:

- **Every text can be read.** Nothing is refused.
- **What is written means what it was written from.** Read again, it means the same.
- **One pass is enough.** Read a text and write it, and doing so again changes nothing. This is the *written form*. Save a text in it, also one from an agent. Then a line that nobody changed is equal letter by letter, and texts can be put together line by line.

## The examples

Each has `text`, what it `means`, and what it is `written` as again, if that is not the same text. `about` only says what it is there for.

A text means a list of blocks. A block has:

- `kind`: `paragraph`, `heading`, `subheading`, `bullet`, `number` or `tick`. Items stand alone, one block each. Items of one kind that follow each other are one list.
- `done`: only for `tick`, and always there.
- `lines`: what stands between its breaks. A heading has at most one line. A heading or item without words has none.

A line is a list of pieces, never an empty one. A piece is one of these:

- a string: letters with no format,
- `{ "text", "link", "bold", "italic" }`: letters with at least one of the three,
- `{ "mention", "id", "bold", "italic" }`: somebody who is mentioned. It is never part of a link.

`bold` and `italic` are there only when they are true. Neighbours that look the same are always one piece.

## Words used here

- **Space**: only U+0020 and the tab. Any other space, such as the one that does not break, is a letter.
- **Digit** and **small or capital letter**: ASCII only, wherever a rule names them.
- **Sign**: the 32 characters of ASCII punctuation (``! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ \ ] ^ _ ` { | } ~``) and `•`.
- **Gap**: U+0000 to U+0020, U+007F, U+0085, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF.

## Reading

### 1. Lines

A line ends with `\r\n` or one of `\n`, `\r`, U+000B, U+000C, U+0085, U+2028, U+2029. After that, U+0000 to U+0008, U+000E to U+001F and U+007F are taken out. Half of a surrogate pair, which only JavaScript can have, becomes U+FFFD.

A line with nothing but spaces is empty.

### 2. What a line begins with

A mark counts only at the very start of the line, with no space before it, and only if a space or the end of the line comes after it. After a star it has to be a space. All spaces after it belong to it. The first that fits counts:

| Mark | Kind |
| --- | --- |
| `#` or `##` | `heading` |
| `###` | `subheading` |
| `[ ]`, `[x]`, `[X]`, each also with `- ` or `* ` before it (exactly one U+0020) | `tick`, done if it is not a space. The space in the box is U+0020 |
| `-`, `•` or `*` | `bullet` |
| one or two digits, then `.` or `)` | `number`. Which number it is means nothing |

Every other line has no mark. It

- goes on with the paragraph, as its next line, if the line before it belongs to a paragraph,
- goes on with the item, as its next line, if the line before it belongs to an item and this one begins with a space,
- else begins a paragraph.

"The line before" is the one directly before. After an empty line or a heading nothing goes on. So there is no list in a list: an inner item is a line of the outer one, with its sign as letters.

### 3. What a line says

Each line is read by itself. Nothing goes over a break. Go from left to right and take the first that fits:

1. **A backslash before a sign**: the sign is a letter. Before anything else, or at the end, the backslash is a letter itself.
2. **A run of stars**, as many as stand together. Four and more are letters. One, two or three are looked at in step 4.
3. **A mention**: `@[kind:ID]`, with `contact`, `company`, `deal` or `member`, and a UUID with hyphens. Capital letters are read and become small. Not in the words of a link.
4. **A link**: `[words](address)`, see below. Not in the words of another one.
5. Anything else is a letter.

**The words of a link** go to the next `]` that has no backslash before it. The `(` must follow directly. If a `[` without a backslash comes first, this one begins no link. There must be more in the words than spaces and stars. A sign with a backslash counts as more.

**The address** goes to the first `)` that closes the bracket. In it, a backslash before `(`, `)` or `\` makes that a letter, and before anything else it is a letter itself. `(` without a backslash opens a bracket that has to be closed. With more than 32 open at once, or without an end, it is no link. An address is good if it has no gap in it, is at most 2,000 characters long, and

- begins with `http://`, `https://`, `mailto:` or `tel:`, in small or capital letters, with something after it. It stays as it is. Or
- begins with a host. Then `https://` is put before it. A host is what stands before the first `/`, `:`, `?` or `#`: two or more parts with a dot between them, none of them empty, in which no ASCII character stands but letters, digits and `-`. After it comes the end, `/`, `?` or `#`, or first a `:` with digits.

If any of this does not fit, the `[` is a letter, and reading goes on after it. So `javascript:` and all other kinds of addresses are letters. Whoever saves a text or shows a link relies on this check and needs no other.

### 4. Bold and italic

Two stars switch bold on or off, one star italic, three both. Bold and italic do not know each other, so they may overlap. For each of the two, go through the runs of its size and those of three, from left to right:

- If it is on, and the run stands directly after something that is no space, the run ends it. The two are a pair.
- Else, if the run stands directly before something that is no space, it begins here. If it was on already, the earlier run is given up.

The ends of the line are like a space. The brackets and the address of a link are looked through: beside a run stands the letter, mention or run that comes next in the line.

Runs that are in no pair are letters. If only one of the two uses a run of three, the stars that are left over are letters outside of it: after it if something ends there, else before it.

### 5. Tidy

Then the line gets the one form that this meaning has:

1. Spaces at both ends of the line go.
2. Bold, italic and links do not begin or end with a space. The spaces at the ends of such a stretch stay, but outside of it. A stretch goes over all neighbours that have it, for links those with the same address.
3. Neighbours that look the same become one piece.
4. **An address that stands in the letters is a link to itself.** Look at each piece that is no link, by itself, without the backslashes. It begins with `http://` or `https://`, in small or capital letters, where the piece begins or after a character that is no ASCII letter, digit or `_`. It goes to the next gap or one of ``< > " [ ] \ ` |``. From its end are taken off, again and again: `.` `,` `;` `:` `!` `?`, and a `)` as long as there are more `)` than `(` in what is left. Something must be left after the `//`, and the 2,000 characters count.
5. Step 3 again.

Lines that have nothing in them are dropped from an item. In a paragraph that an editor made they end the paragraph. A paragraph without a line is dropped. The second line of a heading, which only an editor can make, begins a paragraph.

## Writing

Between two items of the same kind stands one `\n`, between all other blocks `\n\n`. No line ends with a space, and nothing ends with a break.

| Kind | Written |
| --- | --- |
| `heading`, `subheading` | `##`, `###` |
| `bullet` | `-` |
| `number` | `1.`, `2.` and so on, from 1 in each list. From the 99th item on always `99.`, because three digits are no mark |
| `tick` | `- [ ]`, `- [x]` |

One space stands between the mark and the words, none if there are no words. The next lines of an item begin with two spaces.

**A letter gets a backslash** only where it would mean something:

- `\` before what is written as a sign after it, whether that is a letter or a format,
- `*` always, except in letters without a format where it stands alone, with a space or the end of the line on both sides,
- `[` and `]` in the words of a link. Elsewhere only a `]` directly before a written `(`,
- `@` where a mention would be read,
- in a line of a paragraph that would begin with a mark: the first character, or for a number the `.` or `)` after it. The next lines of items do not need it,
- in a `bullet` whose words would begin with a box: the `[`.

In an address, `(`, `)` and `\` always get one.

**A link is written without brackets** if its words are its address, and the rule for addresses in the letters finds exactly it. For that, put the letters of all neighbours together that have the same bold and italic and are no link, or such a link too.

**Stars stand outside of the brackets of a link.** Only bold or italic that begins after the first of its words and ends with its last one ends inside, and what begins with its first and ends before its last one begins inside. Where bold and italic begin or end at the same place, all stars are one run.

## Good to know

- Putting an item into a numbered list changes the number of all items after it. Whoever compares two texts line by line should not count a different number as a change, and should write the numbers anew afterwards.
- An address cannot be made letters. The backslash is gone before addresses are looked for.
- A star in an address that stands in the letters is read as a star like any other. `write` puts a backslash before it.
- A list may come with `* `, as many programs and agents write it, and is saved with `- `. `+ ` begins no list. If it should one day, texts that have it as letters by then would change what they mean.
