# Deals

What the team hopes to sell, to which company or contact, and how far it is. People change deals in a terminal and agents with their tools. What every kind of record can do is on the page about [contacts and companies](contacts.md), and here is only what is different.

## Sub-features

- **A deal is about somebody:** a company, a contact or both, up to 50 contacts. Without anybody it is refused, and so is taking away the last one. Once both were erased, it can still be changed and moved.
- **The name** is that of the company or else of the first contact, until somebody gives it one. A deal whose name is emptied in a terminal gets that name again, and keeps the one it has if all of them are in the trash. A contact without a name goes by the address.
- **A company or a contact that nobody has** comes with the deal, with `new_company=` and `new_contact=`, as one change. A new contact then works at the company of the deal.
- **What a contact does in a deal** is their role there: Decides, Signs, Uses it, On our side or Introduced us. It has a history and an undo like every value.
- **The stage** is New, Meeting, Proposal or Negotiation, and a new deal starts in the first. [Won and Lost](#won-lost-open-again-and-paused) close it. [In the app](#winning-losing-and-pausing-in-the-app) every place that changes a stage offers them. An unknown stage, type or role is refused with those that there are.
- **Since when** a deal is in its stage is kept for each stage that it was in. An undone move does not count, and the stay before it goes on as if nothing had happened.
- **Two people who move one deal** to two stages: the first one counts, and the second hears who moved it where, with their agent if it was one.
- **The value** is an amount once, an amount each month with the number of months, or both. An amount each month without months is for 12, and "10,000 a year" is 833.333333 a month, which makes 10,000 again. It is one value: two people who change parts of it choose between two whole ones.
- **An amount is understood by one rule** in the app, a terminal and the tools, with a point or a comma. What can be read in two ways, such as `0,125`, is "Not an amount". A number without a currency keeps the one that the deal has. The most is 999,999,999,999.99 once and each month, for up to 240 months.
- **A list of deals** ends with their number, their sum and what is expected by the chance of their stages. It can be sorted by the value and compared with one amount, always the whole one. With a day it is compared by a date, or by `before today` and `after this month`.
- **Searching** finds a deal by its name, its company and its contacts, but not by those in the trash.
- **Two deals with one name** are look-alikes only at the same company. A name that fits several is refused with the company of each, and the list in a terminal says the stage and the company behind each ID.
- **In the app** deals are a [board](#the-board) and [tables](#the-tables-of-deals), with a tab for each view. People change them [in a table](#changing-deals-in-a-table), and move them [on the board](#moving-cards) or on [the page of one](#the-page-of-a-deal). They add one [in a column or a window](#adding-a-deal). A search with Cmd+K finds the page and the deals that somebody opened lately.
- **Whoever is in the trash** is not shown in a deal, without a word about it, and stands there again once they are back.
- **Roles:** every member reads. The Owner, Admins and Editors change.

## How to get to it

In a terminal or through an agent, with the [commands and tools](contacts.md#commands-and-tools) of every record and those below. In the app **Deals** stands in the CRM below **Contacts**, with the number of open deals beside it. Cmd+K and `deals` leads there too, and so does the card on Home.

| Tab | Address | In it |
| --- | --- | --- |
| **Pipeline** | `?page=crm-deals` | [A board](#the-board) of the open deals by their stage |
| **Open deals** | `?page=crm-deals-open` | Neither won nor lost, the next expected close first |
| **Renewals** | `?page=crm-deals-renewals` | The open ones of a type that means renewal |
| **Won** | `?page=crm-deals-won` | The last one closed first |
| **Lost** | `?page=crm-deals-lost` | The last one closed first, with why and in which stage |

A deal has the address `?page=record-deal-<ID>`, and beside a table it is `&peek=record-deal-<ID>` after the address of the tab.

## Commands and tools

| Command | Tool |
| --- | --- |
| `pipeline show` | `pipeline_show` |
| `pipeline move` | `pipeline_move` |
| `option add` | `option_add` |
| `option edit` | `option_edit` |
| `option remove` | `option_remove` |

## Driving it

`just fresh` puts 38 deals into Tidewell and two into Oatfield Bakery, and their days count from today. Each belongs to Nora, Félix or Adam, who also did everything that happened to it. Among them are:

| Deal | Shows |
| --- | --- |
| Tarn Outdoor, climbing halls | Lost 150 days ago and opened again |
| Larkspur Garden Centres, weekend staff | Longer in Proposal than the target of 21 days |
| Solvang Fisk, export team | Paused |
| Stonewold Homes, shared staff pool | Open, in pounds |
| Corran Marine, ferry crews | Won in pounds, with the rate of 1.17 that it kept. The rate of now is 1.15 |
| Marivela Limpieza, holiday homes | Lost with a reason, a note and a day to try again |
| Bread for the mill café, at the bakery | Should have closed six days ago |
| Cakes for a wedding in May, at the bakery | With a contact only, and worth nothing yet |

### From a terminal

```sh
DEAL=$(just snowblocks record add deal name=Pilot new_company=Fjellpost new_contact='{"contact":"Ines Moreau","role":"Decides"}' expected_close=2030-05-31 type="New business" -w Tidewell --as felix | jq -r '.records[0].id')
just snowblocks record list deal --search "ines moreau" -w Tidewell --as mia
MOVE=$(just snowblocks record edit "$DEAL" --version 1 stage=Proposal -w Tidewell --as nora | jq -r .change)
just snowblocks record edit "$DEAL" --version 1 stage=Meeting -w Tidewell --as adam
just snowblocks record undo "$MOVE" -w Tidewell --as nora
just snowblocks record remove "$DEAL" -w Tidewell --as nora
just snowblocks record restore "$DEAL" -w Tidewell --as nora
just snowblocks record history "$DEAL" -w Tidewell --as mia
```

The first answer has Fjellpost and Ines Moreau under `also`. Mia finds Pilot by the name of its contact, in the stage New. Adam is refused with `records_refused` and the reason `changed`: he wants `Meeting`, it says `Proposal`, and `changed` names Nora. The history has five entries, and the one with the move says `taken_back`.

```sh
just snowblocks record add deal name=Nobody -w Tidewell --as nora
just snowblocks record edit "$DEAL" stage=Lost -w Tidewell --as nora
just snowblocks record edit "$DEAL" stage=Offer -w Tidewell --as nora
just snowblocks record edit "$DEAL" company= -w Tidewell --as nora
just snowblocks record edit "$DEAL" contacts-="Ines Moreau" -w Tidewell --as nora
just snowblocks record edit "$DEAL" stage=Meeting -w Tidewell --as mia
```

All but the fourth are refused: with `Choose a company or a contact.`, because a lost deal needs a reason, with the six stages under `choices`, because Ines is the last one, and with `forbidden`, because Mia is a Viewer. Afterwards Pilot, Fjellpost and Ines Moreau stay. Move them to the trash with `record remove`.

### What a deal is worth

```sh
just snowblocks record add deal name="Trial year" new_company=Birkvik stage=Meeting value="10,000 a year" -w Tidewell --as felix
just snowblocks record add deal name="Trial both" new_company=Solund stage=Proposal value="1.500,50 + 600/month for 24 months" -w Tidewell --as felix
just snowblocks record list deal --search trial --where "value more than 9k" --sort "value desc" -w Tidewell --as mia
just snowblocks record edit "Trial year" value='{"monthly":"833.333333","months":12,"currency":"EUR"}' -w Tidewell --as felix
just snowblocks record edit "Trial year" value="0,125" -w Tidewell --as felix
just snowblocks record edit "Trial year" value="1,000,000,000,000" -w Tidewell --as felix
just snowblocks record edit "Trial year" value="CHF 5" -w Tidewell --as felix
```

The list has Trial both with a `total` of 15900.50 before Trial year with 10000, and `sums` say 25900.50 with 10950.25 expected. The first edit writes what the deal has already, so its version stays 1. The last three are refused in words: not an amount, too much, and a currency that the workspace does not have. In a terminal the list ends with "2 deals, €25,900.50, €10,950.25 expected".

On the page of a deal, its value is the whole amount, and a click opens its four fields.

### Currencies and rates

A workspace has up to 20 currencies beside its own. The Owner and Admins add them in a terminal or through an agent, and everyone sees them with their rates in `crm show`. The first one makes the server ask the European Central Bank, and nobody waits for it.

```sh
just snowblocks crm edit --currency GBP --rate daily -w Tidewell --as nora
just snowblocks record add deal name="Trial pounds" new_company=Solund value="£6,600" -w Tidewell --as felix
just snowblocks record show "Trial pounds" -w Tidewell --as mia
just snowblocks crm edit --currency GBP --rate 1.2 -w Tidewell --as nora
just snowblocks record list deal --search "trial pounds" -w Tidewell --as mia
just snowblocks crm edit --currency GBP --rate 1.3 -w Tidewell --as mia
```

The value has `total` 6600 and `currency` GBP, with what that is `worth_in` EUR. With the typed rate the sum is 7920, on every open page as well. Mia is a Viewer and refused.

```sh
just snowblocks crm edit --currency KWD --rate daily -w Tidewell --as nora
just snowblocks record add deal name="Trial dinar" new_company=Solund value="1000 KWD" -w Tidewell --as felix
just snowblocks record list deal --search trial -w Tidewell --as mia
just snowblocks crm edit --currency KWD --rate none -w Tidewell --as nora
just snowblocks workspace edit --currency KWD -w Tidewell --as nora
```

The bank has no dinar. The deal is saved, and `without_rate` is 1. The last two are refused, with `currency_used` and "1 open deal uses it", and with `no_rate`. The page in Settings refuses that currency too, and says what to type. `workspace edit --currency USD` works once dollars have a rate, changes no deal, and the way back gives the first sums.

To see it without the internet, run `just stop`, and then `SNOWBLOCKS_RATES=http://10.255.255.1/ just dev`, which nobody answers. With `off` in its place `crm show` says that this server does not ask the bank.

### Won, lost, open again and paused

```sh
just snowblocks record add deal name="Trial end" new_company=Marlund stage=Proposal value=6,600 -w Tidewell --as felix
just snowblocks record edit "Trial end" paused_until=2040-01-11 -w Tidewell --as felix
just snowblocks record edit "Trial end" stage=Lost -w Tidewell --as felix
just snowblocks record edit "Trial end" stage=Lost lost_because=Price lost_note="Too expensive" try_again_on=2040-03-01 -w Tidewell --as felix
just snowblocks record edit "Trial end" lost_because= -w Tidewell --as felix
just snowblocks record edit "Trial end" stage= -w Tidewell --as felix
WIN=$(just snowblocks record edit "Trial end" stage=Won -w Tidewell --as felix | jq -r .change)
just snowblocks record show "Trial end" -w Tidewell --as mia
```

The third and the fifth are refused with "A lost deal needs a reason" and the reasons under `choices`. The loss fills `closed` with today and `lost_in` with Proposal, and ends the pause. `stage=` puts the deal back into Proposal and empties all of that. The win has Marlund under `also`, with its status from Prospect to Customer.

```sh
just snowblocks record add deal name="Trial second" company=Marlund stage=Won -w Tidewell --as felix
just snowblocks record undo "$WIN" -w Tidewell --as felix
just snowblocks record edit "Trial end" lost_note=No -w Tidewell --as felix
just snowblocks record edit "Trial second" closed=2040-01-01 -w Tidewell --as felix
just snowblocks crm edit --won-makes-customer off -w Tidewell --as nora
```

The undo puts Trial end back into Proposal. Marlund stays a customer, with `because` `holds` and the words that another deal of it is won. Without Trial second it would be a prospect again. The next two are refused: only a lost deal says why it was lost, and no deal closed on a day that lies ahead. With the setting off, a win leaves its company alone. Turn it on again.

- **A closed deal keeps its rate.** Win one in pounds, type another rate, and `sums` stay the same. An open deal follows. One that closed without a rate takes the first that somebody types or the bank gives.
- **A pause** ends by itself on its day, in the time zone of the workspace, and nothing is written for it.
- **A deal that was lost and is open again** has `lost_before`, the day, `lost_before_because` and `lost_before_note`. An undo of the opening empties all three.
- **An amount each month** gives a won deal `runs_until`, that many months after `closed`.

### The pipeline in one answer

```sh
just snowblocks record add deal name="Row one" new_company=Vestby value=4000 -w Tidewell --as felix
just snowblocks record add deal name="Row two" company=Vestby value=2500 -w Tidewell --as felix
just snowblocks record add deal name="Row three" company=Vestby value=900 stage=Meeting -w Tidewell --as felix
just snowblocks pipeline show --search vestby -w Tidewell --as mia
just snowblocks record list deal --search vestby --where "stage is New" -w Tidewell --as mia
just snowblocks pipeline move "Row one" --below "Row two" -w Tidewell --as felix
MOVE=$(just snowblocks pipeline move "Row one" --to Meeting --below "Row three" -w Tidewell --as felix | jq -r .change)
just snowblocks record undo "$MOVE" -w Tidewell --as nora
just snowblocks pipeline show --search vestby -w Tidewell --as mia
```

`count` and `sums` of New are those of the list: 2 deals, 6500, and 650 expected. A drop within a column has no `change`, because it is in no history, and `stood` says beside which deal it was. After the undo Row one stands below Row two again.

```sh
just snowblocks pipeline move "Row one" --above "Row three" -w Tidewell --as felix
just snowblocks pipeline move "Row one" --to Lost -w Tidewell --as felix
just snowblocks pipeline move "Row one" --to Won --below "Row two" -w Tidewell --as felix
just snowblocks pipeline move "Row oen" --to Meeting -w Tidewell --as felix
just snowblocks pipeline move "Row one" --to Offer -w Tidewell --as felix
just snowblocks pipeline move "Row one" --to Meeting -w Tidewell --as mia
just snowblocks pipeline move "Row one" --to Lost --lost-because Price -w Tidewell --as felix
```

The first one puts Row one on top of its own column, and `note` says that the other deal is not in this stage. The next five are refused: with the reasons there are, because nobody gives a place in Won and Lost, with the closest names, with the stages, and because Mia is a Viewer. After the last one Lost says 1 because of Price.

A page asks for more than a command shows: the first 20 cards of each stage, and then the IDs of all, up to 10,000 at once.

```sh
STAGE=$(just snowblocks api readPipeline -w Tidewell --as mia | jq -r '.stages[0].stage')
just snowblocks api listPipelineStage --stage "$STAGE" -w Tidewell --as mia
```

- **Without a hand** a column has paused deals last, then those added today first, then the expected close, then the name. Placed ones come below those that nobody placed.
- **Won and Lost** have the number and the sum of this month and of the last 91 days, the newest first. `--where "stage is not Won"` leaves both as they are.
- **Two who drop into one column** at the same moment both count. Of two who move one deal to two stages the second is refused, with who was first.
- **A name that fits several deals** is answered with the ID and the company of each.

### Many deals

Nothing here yet.

### Options of a field

The Owner and Admins change industry, status, source, type, role, stage and reason. Editors can also change the choices of fields the team added. Use the field key or a qualified name. A source is shared by contacts, companies and deals.

```sh
ADDED=$(just snowblocks option add industry Logistics -w Tidewell --as nora | jq -r .change)
just snowblocks record undo "$ADDED" -w Tidewell --as nora
just snowblocks field add company Tier choice --options 'Silver, Gold' -w Tidewell --as felix
just snowblocks record add company name=Solby Tier=Silver -w Tidewell --as felix
MOVED=$(just snowblocks option remove company.Tier Silver --to Gold -w Tidewell --as felix | jq -r .change)
just snowblocks record undo "$MOVED" -w Tidewell --as felix
just snowblocks record edit Solby Tier=new:Bronze -w Tidewell --as felix
just snowblocks option edit company.Tier Bronze --name Copper --colour grey --before Gold -w Tidewell --as felix
```

Check Solby gets Gold and then Silver again. Without `--to` the refusal counts the records that would move, including those in the trash. `--to none` clears an optional field. Add an option with `new:NAME` in a value and undo both together. Try the same with `option_add`, `option_edit`, `option_remove` and `record_undo`. Félix cannot add an industry and Mia cannot change either field.

With more than 500 records, including the trash, the removal returns a job. Give Forum to contacts, companies and deals and add Fairground as another source. Keep a contact open on a second screen.

```sh
just snowblocks option remove source Forum --to Fairground --no-wait -w Tidewell --as nora
just snowblocks record list contact --where "source is Forum" -w Tidewell --as felix
just snowblocks record add contact first_name=Ada source=Forum -w Tidewell --as felix
just snowblocks job stop JOB_ID -w Tidewell --as nora
just snowblocks option remove source Forum --to Fairground --wait -w Tidewell --as nora
just snowblocks record undo RUN --wait -w Tidewell --as nora
```

The filter finds the contacts still to move. The new contact is refused. After Stop, Forum is available again. Check how many moved across all three kinds. If more than 500 remain, use the second job's `run` for the undo. It brings Forum back first, then its records. Félix cannot undo this removal. On the other screen the contact follows each change without a reload.

### Stages and reasons

The Owner and Admins change them. `--before last` is the end of the list, for a stage the last open place.

```sh
just snowblocks option add stage Demo --before Proposal --chance 40 --days 10 -w Tidewell --as nora
RENAME=$(just snowblocks option edit stage Demo --name Trial -w Tidewell --as nora | jq -r .change)
just snowblocks option remove stage Meeting -w Tidewell --as nora
GONE=$(just snowblocks option remove stage Meeting --to Trial -w Tidewell --as nora | jq -r .change)
just snowblocks record history -w Tidewell --as mia
just snowblocks record edit "Kestrel Payments, team plan" stage=Negotiation -w Tidewell --as felix
just snowblocks record undo "$GONE" -w Tidewell --as felix
just snowblocks record undo "$GONE" -w Tidewell --as nora
just snowblocks option edit stage Trial --name Pilot -w Tidewell --as nora
just snowblocks record undo "$RENAME" -w Tidewell --as nora
```

Without `--to` the removal says that 6 deals are in Meeting, and offers New. The history says "removed the stage Meeting and moved its 6 deals to Trial". Félix is an Editor, so that undo is refused. The one of Nora brings Meeting back with 5 deals and names the one that Félix moved on. The last undo leaves the name Pilot. The table of the deals and the page of one of them, open on another screen, show each of these names and colours without a reload.

- **Refused, each with what to do:** the last open stage and the last reason, a 21st open stage, a name of more than 60 characters, a second stage of one name, a chance above 100, a colour that is not there, and any change of Won and Lost but their name.
- **Won under another name** is called that in every answer, and still wins a deal.
- **Reasons** work the same way: `option remove reason Price --to Timing`.
- **In the app** nobody can change them yet. **Recent changes** has the deals of a removal, and says nothing about a change that touched no deal.

### The tables of deals

They do what the [tables of contacts](contacts.md) do, with the same keys. What is different:

- **The tabs** stand above the row with **Filter**. Left and Right go from one to the next once one has the keyboard, and Enter opens it. When they do not fit, they scroll, and **All 5 views** at the end lists them. Each keeps its own order and columns on the device. A search goes along to the next tab, filters do not, and a reload ends both.
- **The condition of a tab** is its first chip. It holds whatever somebody adds, also with **or** between their own chips. Its × takes it away until a reload, and **Remove the filters** brings it back.
- **The foot** has **Count**, and below **Value** what all deals of the list are worth in the currency of the workspace. It is rounded, and the exact sum is its hint. The server adds it up, so it is right before all rows are there.
- **A value** stands in the currency of the deal. Its hint has the amounts by the month and once, and what it is worth to the team.
- **Late:** an expected close that has passed is red, and days in a stage beyond what the stage allows are amber, with the reason as a hint. Neither shows on a deal that is won or lost.
- **Back:** **Deals** in the list and Esc on the page of a deal lead to the tab in which somebody was. The arrows on the page go through that tab and say `3 of 11 in Won`.
- **On a phone** a deal is two lines: its name with the date by which the tab is ordered, and below them two more values. Where the tab has the column **Next step**, that is a third line.

To prove a number, ask for the same in a terminal. The tab, the count and the sum have to agree:

```sh
just snowblocks record list deal --where "stage is Won" --sort "closed desc" -w Tidewell --as mia
```

To see something late, set the expected close of an open deal to a day that has passed. The table follows at once.

### The board

The tab **Pipeline** has a column for each open stage, with Won and Lost at the right edge. **As a table** and **As a board** above it turn any tab of deals into the other, with the same filter, search and ticks.

- **Over a column** stand its number, its sum and what is expected of it, in the currency of the workspace. They count every deal that fits, also those that nobody scrolled to, and the hint has the exact sum or the chance.
- **A search with Cmd+F and a filter** hide the cards that do not fit, and the numbers of Won and Lost follow. When no open deal is left, a line over the columns says so and offers the way back.
- **Won and Lost** say what closed this month. A press opens a column with the last three months, and its foot leads to the tab with all of them.
- **More for New** folds the column into a strip, and ticks its cards for whoever can edit. What is folded or open is so in every tab of deals, and the device keeps it.
- **The keys:** J, K and the arrows go from card to card, Space opens the side view and Enter the page. Esc on the page leads back to the same card at the same height, also after a reload.
- **On a phone** one column fills the screen, and the next one snaps into place.

To prove the numbers, ask for the same in a terminal, with `--where`, `--any`, `--search` or `--sort` as on the board:

```sh
just snowblocks pipeline show --where "owner is felix" -w Tidewell --as nora
```

To see somebody else at work, leave the board open and run `record edit "Tarn Outdoor, climbing halls" stage=Meeting` as Félix, with its version. Within a few seconds the card and both sums follow. For a long column, `just snowblocks dev fill` adds the workspace Large, with 2,000 deals in New. It belongs to Adam.

### A card

A card says the company with the rest of the deal's name below it, the value, the [next step](#the-next-step), the contacts, the owner, the expected close and the days in the stage.

- **The names:** "Halden Robotics, pilot" is Halden Robotics with Pilot below it. If the deal's name does not begin with the company's, all of it stands below. Without a company, or with one in the trash, the deal's name is the title.
- **Paused** cards are paler and say until when. **Lost before** stands on one that was opened again, with the reason if it has one. Both show whatever somebody chose.
- **Late** is a red expected close, also while it is paused. **Too long in its stage** is an amber clock, and its hint has the target.
- **Won and Lost** cards say when it was won, by the present name of the stage, or why it was lost, with the day to try again or else the day it closed.
- **What a card shows** above the board lists the fields to tick. An added one stands on every card with its name, also where it is empty. Every field of the team is among them, and one that is deleted comes back to the cards with its field. The device keeps the choice for each tab, and **Reset the fields** takes it back. A phone does not have it.
- **The menu** is behind the three dots and a right press: **Open**, **Open in new tab** and **Open beside**, then **Move to** and **Owner**, and for an open deal **Pause**, **Won** and **Lost**. A phone has no **Open beside**. Esc gives the keyboard back to the card.

```sh
just snowblocks record edit "Kestrel Payments, team plan" --version 2 paused_until=2040-01-11 expected_close=2026-01-05 -w Tidewell --as felix
just snowblocks option edit stage Proposal --name Offer --days 40 -w Tidewell --as nora
```

On an open board the first card turns paler, with "Paused until 11 Jan 2040" and a red close. The hint of the clock on the cards in Proposal says Offer, and only what is there for more than 40 days is amber.

### The next step

The open task with the earliest day is the next step of a deal. It stands on the card, in the column **Next step** of **Open deals**, on the deal's page, and after the stage in the lines of deals on a company or a contact. All of them show the same one.

- **Finish** is the round box, on a card and in a cell. The next task takes its place. After the last one a card asks **What comes next?**, with the keyboard in the line. Enter or leaving it adds the answer for the owner of the deal. Esc leaves **No next step**, and the page of the deal goes on asking. A cell only says **No next step**.
- **Press the words** on a card for a line with the title and the day, such as `Send the contract, Friday`. What it understood stands below. Enter and leaving save it, Esc drops it, and an empty line keeps the step. **No next step** opens the same line. The card's menu has **Change the next step** or **Add the next step**, also where the cards hide it.
- **A cell** opens like any other: Enter, F2 or a second press. Typing over it starts a new text, and one without a day takes the day off. The cell is not emptied, filled or pasted into, and says so. A copy has the title alone.
- **Sort** with **Due soonest first** and **Due latest first** in the head of the column. Deals without a step are last in both. **Filter** has **is empty** and **is filled in**.
- **A paused deal** says **Paused until** on its card, and its task everywhere else. Won and lost deals show none.
- **Lost with a day to try again** adds a second line to the message: **A task to try again is due 3 Mar**. Undo takes the task back too.
- **A Viewer** reads the step, without a box, a line or an item in the menu.

To see two people at once, open the board as Nora and as Félix. Press the words of a step as Félix and type, and finish the same step as Nora. His line stays with his words, which go to the task that Nora finished, and her card asks what comes next. `just journey next-step-browser` does that, and the same in a table.

```sh
just snowblocks record list deal --where "next_step is empty" --where "closed is empty" -w Tidewell --as nora
```

### Changing deals in a table

The keys are those of the [tables of contacts](contacts.md): letters type over a cell, Enter opens it and Enter again goes down, Tab goes on to the side, and Escape gives up. Contacts are the exception, as each tick stays. The same controls open on the page of a deal.

- **A value** opens its four fields: one-off, monthly, for how many months, and the currency. Below is the sum, and at which rate it is worth what to the team. Typed over the cell, `600 a month` means the same as in a terminal.
- **A day** takes `Friday`, `in 2 weeks` and `20 Jan`, and is red while nobody can understand it. It has the usual days, a month and **No date**. The day on which a deal closed never lies ahead, and a pause begins with tomorrow. Every date in the app opens this.
- **Contacts** are a list to tick, with **New contact “…”**. The cell shows the first one and `+2`.
- **A stage** offers all six. [Lost asks why](#winning-losing-and-pausing-in-the-app), also where it was pasted. A row stays where it is until **Update rows**.
- **Why it was lost** and when to try again open only on a lost deal, **Paused until** only on an open one.
- **Paste** takes what a spreadsheet has, for one cell, such as `18k USD`, `3 March` or the name of a stage. It says **1 cell pasted** with an Undo, or **Nothing was pasted** and why. A copied value keeps its months in the CRM and is a plain number outside.
- **Several rows:** tick them, then **Edit a field** or **Assign**. Up to 500 change as one, all or none, with one Undo. More are [a large change](contacts.md#a-large-change-on-the-page). The rows stay ticked. Every [field of a deal](contacts.md) is there. Why a deal was lost is changed only for the lost ones, and the message says how many stayed the same. **Lost** asks for one reason for all of them.
- **A Viewer** has no boxes, and a cell opens nothing.

To see two people at once, open the table as Nora and as Félix. Change the value of a deal in one and its expected close in the other: both stay. Change the same day in both, and the second one chooses between **Use saved** and **Keep mine**.

```sh
just snowblocks option add stage Trial --before Won -w Tidewell --as nora
just snowblocks option edit stage Trial --name Pilot -w Tidewell --as nora
just snowblocks option remove stage Pilot -w Tidewell --as nora
```

A list of stages that is open in a cell or above ticked rows follows each of these. Whoever chose Pilot while they were offline reads **This stage was removed. Choose another one.**

### Moving cards

Drag a card, press Shift with an arrow, or choose **Move to** in its menu or under a right press. A finger rests on the card for a moment first. Whoever only looks hears which role they need.

- **At once and in order:** the card is there before the server answers. Moves without a connection stay with the mark Not saved, are sent later in their order, and a reload asks first.
- **While somebody drags** nothing on the board moves. If somebody else moved the card meanwhile, a message says who and where to, and offers the move once more. If the stage was removed, the card goes back.
- **Several:** X ticks a card, and a drag, Shift with an arrow or the menu of a ticked one moves them all as one change, up to 500.
- **Undo** with Cmd+Z, one move at a time. Another place in the same column is said to nobody and is in no history, but Cmd+Z takes it back too.
- **A sorted board** keeps its order, so there a card only changes its column. On a filtered one it stands beside the visible card, and the message says when the filter hides it.
- **Won and Lost** take a card in their boxes at the right. When the board is wider than its place, both come to its lower edge while a card is held. Shift with an arrow goes on into them. One that is dragged out of them is open again.

To see two people at once, hold a card and run `pipeline move` for the same one in a terminal, then let go. `just journey converge-board` does that and more, on a bad network, with other sequences for `SNOWBLOCKS_SEEDS=10-40`.

### Winning, losing and pausing in the app

It is the same from everywhere: a drop, Shift with an arrow, the menu of a card, the bar and the two buttons on the page, the field in the details, a cell, a pasted cell, and **Edit a field** for several.

- **Won** is saved at once. A card at the corner says who said yes, how much, after how many days, and that the company is a customer now if this save made it one. It stays 12 seconds, or as long as somebody points at it, and has **Undo**. Several say `2 deals won` with their sum in the currency of the workspace, as the server added it up.
- **Lost** asks first: a reason, and if somebody likes a note and a day to try again. Without a reason it says "Choose a reason." Cancel, Esc and a press beside the window leave the deal, and the card, where it was. Several share one answer.
- **Change** opens the same window with what was given, for a deal that is lost already.
- **Reopen** leads to the stage it was lost in, and a won deal to the last open one. A press on any part of the bar opens it there instead. The deal goes on saying "Lost before".
- **Pause** is in the menu of a card and of the page: until a day from tomorrow on, a month from now unless somebody says otherwise. **Resume** stands on the card, on the page and in both menus.
- **When somebody else is faster** while the window is open, it says so and asks to confirm. If they are faster than the save, the message says who and where to, and nothing of theirs is lost.
- **Without a connection** a loss waits with its reason and is sent later. If the server refuses it, **Edit** opens the window with what was typed.
- **A Viewer** has none of the buttons.

```sh
just snowblocks record list deal --search Kestrel -w Tidewell --as mia
just snowblocks pipeline move "Kestrel Payments, team plan" --to Lost --lost-because Price -w Tidewell --as felix
just snowblocks record edit "Kestrel Payments, team plan" stage= -w Tidewell --as felix
```

Win Kestrel Payments on the board: "€7,200", "After 5 days. Kestrel Payments is a customer now." Undo it, and the company is a prospect again. If somebody changed the status of the company in between, the undo leaves that and says so. The first command then has what the page says. The other two are a loss and an opening from a terminal, and the tab **Activity** tells both, as "moved this deal from Meeting to Lost, reason Price".

### The page of a deal

It opens from a card, a table or `?page=record-deal-<ID>`, and beside a table as well. A page of 700 px and more has the details at its side. Beside a table and on a phone they are a tab.

- **The head** has the name, which can be changed, and the company below it. Whoever empties the name gets the old one back. A deal without a company has nothing below its name.
- **The bar** has every open stage with the days that the deal was there, or its chance. The present one counts from the last entry and is amber once it is over its target. The ones before it add up all their stays. The first day is **Today**. Under 416 px the parts have no names, and the stage stands below them.
- **A press on a stage** moves the deal, also back, and opens a closed one again. The bar is one stop of Tab, the arrows go from stage to stage, and Enter moves the deal. A move that somebody else was faster with is asked about in the details, or below the bar where those are not on screen.
- **Below the bar** stands `50% chance, €9,000 expected` in the currency of the deal, and `3 days over the target`. A paused deal says until when, with **Resume**. A closed one has **Reopen**, a lost one also **Change**, and says `Won 12 Oct after 72 days` or `Lost 22 Nov: price` with the note. One that was lost before says that too.
- **The details** always have stage, value, expected close, owner, company and contacts. Others without a value are behind **2 empty fields**, where one goes that was just emptied. What only a lost or closed deal says is there for no other one. Contacts stand on one line, as `Ines Castell +1`. What each one does in the deal is in [the tab Contacts](#contacts-with-roles-and-the-deals-of-a-company-or-a-contact).
- **The arrows** go through the list or the board that it was opened from. Otherwise an open deal is among **Open deals**, and a closed one among all.

To see it, open these from the table above: Larkspur is over its target, Solvang is paused, Corran is won, Marivela is lost, Tarn was lost before and Stonewold is in pounds. As Mia, a Viewer, nothing on the page opens, and an empty field says **None**.

```sh
just snowblocks record show "Halden Robotics, pilot" -w Tidewell --as mia
just snowblocks pipeline move "Halden Robotics, pilot" --to Negotiation -w Tidewell --as felix
just snowblocks option edit stage Meeting --name "First call" -w Tidewell --as nora
```

`days_in_stage` is the number on the bar, on the card and in the table, and `days_before` has the stages before it, New 8 and Meeting 8. With the page open, the second command moves the bar to **Negotiation, Today**, and the third renames a part of it. Give Meeting its name back.

### Contacts with roles, and the deals of a company or a contact

A deal, a company and a contact open on **Overview**. It has figures first, then the contacts, the deals and what happened last. A part without anything is not there.

- **The figures of a deal** are its value and its expected close. Below the value stands `One-off`, `€240 a month, 12 months`, or for a deal in another currency what it is worth here, as `€7,590 for us`. Below the day stands `Proposal for 6 days`, and a day that has passed is red. A closed deal has **Won** or **Lost** there, with the day and the reason.
- **Open deals** of a company or a contact is their sum in the currency of the workspace, and how many they are. Without one it says **None**, and what was won before. A press opens the tab **Deals**.
- **Up to three** contacts and three open deals stand there, and closed deals only where none is open. **All 5** leads to the tab, and **All** at the last six changes to **Activity**.
- **The tab Contacts of a deal** has everybody in it with their job title, address and role. **Add a contact** is a list to tick, and somebody it does not find can be added as **New contact “…”**. The list saves once it closes.
- **A role** is chosen at the right of the line, and **Add a role** shows there under the pointer. It saves without a message, and the change is in Activity with its **Undo**. A role that the team removed stays readable where it was, and is not offered any more.
- **Taking somebody out** is the × of the line, or **Remove from the deal** in its menu. The message has **Undo**. The last one of a deal without a company stays, with `Choose a company or a contact.`
- **The tab Deals** of a company or a contact has the open ones by their expected close, then the closed ones, the last first. Above them stands `1 open, €14,400`. A deal without a rate is not in the sum, and the line says so.
- **Activity** of a company has the changes of its contacts and of its deals, each with a link to the one that it is about, and that of a contact those of the deals that they are in. A move that closes a deal is one sentence with the day and the reason. A deal that goes to another company takes what happened to it along.

The tables of companies and contacts have the column **Open deals** too, see [contacts.md](contacts.md). Compare the figure with the same question in a terminal:

```sh
just snowblocks record list deal --where "company is Halden Robotics" --where "closed is empty" -w Tidewell --as mia
just snowblocks pipeline move "Halden Robotics, pilot" --to Negotiation -w Tidewell --as felix
```

With the page of Halden Robotics open as Nora, the second command has to show in its figures, its deals and its activity by itself.

### Adding a deal in the app

**In a column of the board:** the plus in its head, "New deal here" in its menu, and the dashed place in an empty one open a small form above the cards.

1. Type `hal`. Up to four companies and contacts are offered by the beginnings of their words, companies first. Below them stands "New company" with what you typed, once both searches answered and nobody has exactly that name.
2. Choose with the arrows and Enter or Tab. A contact brings their company along. "Already open" names up to three open deals with them, and a press opens one beside while the form stays as it is.
3. Say what it is about, Tab, and an amount such as `600 a month`. The line below says what that comes to. A typed currency such as `18k GBP` wins over the one beside it.
4. Press Enter. The card is on top of the column, the form is empty and has the keyboard, and Undo takes back a new company too. Esc closes the form.

An amount that is none turns red, and nothing is added. What the server did not take stays in the form of the next column that somebody opens, with **Try again** or **Edit**.

**In a window:** "New deal" on every tab of deals, N, the plus beside CRM, Cmd+K, the tab Deals of a company or a contact, and **More** in the form. It opens with what is known there: the values that the filters ask for alone, the company or contact of the page, or what the form has. Only here a deal can start as Won or Lost. Then it asks for the day on which it closed, and a lost one for the reason. **Next step** at its end adds a [task](tasks.md#adding-and-changing-a-task) with the deal.

Cmd+K offers "New deal" with a typed text only when no place, command or record has that text, below a new company and a new contact with it.

A Viewer sees none of these. While there is no deal at all, the page says so in place of its tabs and its table.

### The options of every list

One editor has the options wherever somebody changes them: **Statuses**, **Pipeline** for the stages and the reasons, **Fields** for industry, source, type and the roles of contacts, at their line with **…** and **Edit options** or **Edit roles**, and the form of a field of the team. Editors and Viewers read those lists in the settings. Editors change the options of the team's own fields at the heading of a column.

- **Enter** goes on to a new line, **Backspace** in an empty one takes it away, and the grip moves with the arrow keys. Several pasted lines become one option each. A line without a name is not saved.
- **From eight options on** there is a search. While it finds something, the grips are gone.
- **A name that is there already** is refused below the line, also in other capitals or accents. The number is how many records have the option.
- **×** removes an unused option at once. Otherwise it asks what its records get, and says how many are in the trash. **Leave it empty** is among the choices where a record can do without. **Customer** stays, and × says why.
- **Above 500 records** the option stands there as **Being removed** and no list offers it. The message shows how far it is, and one undo brings back all of it.
- **Somebody else changes the list** while it is open: their change comes in, and a line that is being typed in stays.

### The settings of the pipeline

**Settings**, **CRM**, **Pipeline** has the stages and the reasons for losing. On the board the same stands in a window, **Stages and reasons**, under **More for deals** and under **More** of a column, which marks the name of that stage. Cmd+K has it as **Change the pipeline**. An Editor and a Viewer see the page locked, with one sentence that says who can change it, and have neither the menu entries nor the command.

- **A field** is saved with Enter or when somebody leaves it, and every open board follows. An emptied name comes back, a chance over 100 becomes 100, and no days show as `–`.
- **The grip** is dragged, or moved with the arrow up and down, which says `New is 2 of 3` to a screen reader.
- **Won and Lost** only have a name. It reaches the buttons, the menus, the messages and the foot, such as `All 11 signed`.
- **×** removes a stage that no deal has at once. Otherwise it asks where its deals go. The message says how many moved, with **Undo**. The last open stage and the last reason cannot go.
- **Two people who change one field:** the second reads who was first and what it says now, with **Keep mine** and **Discard**.
- **Cmd+Z** also works inside the settings, and takes back a currency or a switch there too.

**General** has the currency of the workspace, the others with their rates, and **Won makes the company a customer**. A currency that has no rate asks for one before the workspace changes to it. One that the bank does not list says `No rate` until somebody types one, and cannot go while an open deal has it.

To see it, open the board as Félix and the page as Nora. Rename a stage, add one, remove Meeting and take that back. Félix sees each of them within a second.

### What an agent changed

Connect an agent as Nora, as [Agents](agents.md) says, and let it move a deal and change its close date. Open the deal as Nora, as Félix and as Mia.

- Under the head stands `Claude Code changed 2 values here`, for Félix and Mia with `for Nora Berg`. Mia has no **Undo**.
- **Show** has the stage and the date, before and after. Undo the stage alone: the deal is back in its stage with the days that it had there, and the date stays. A reason that came with a stage goes back with it.
- Only Nora has a line over the pages, which the page of a record leaves out. Put it away with ×, and the lines on the deals are gone for all three.

### Erasing somebody who is in a deal

Erasing takes a contact out of every deal that they are or were in, also those in the trash. Their whole name, also an earlier one, their addresses and their numbers become `Removed contact` in the name and the note of the deal, in its history and in what an undo could bring back. A first or a last name alone can be anybody's, so **Erase now** lists these texts first, each with a link to its deal. An earlier loss that nobody can edit loses a name alone regardless of capitals. **Contact details elsewhere** also lists names, email addresses, phone numbers and profile links in unrelated deals and their earlier losses. Those stay. Where a text is too full for `Removed contact`, `…` stands there and nothing else is cut.

```sh
ID=$(just snowblocks record add contact name="Ludmila Varnas" emails=ludmila@varnas.example phones="+420 731 666 028" -w Tidewell --as nora | jq -r '.records[0].id')
just snowblocks record add deal name="Ludmila Varnas, rollout" contacts=$ID -w Tidewell --as nora
just snowblocks record add deal name="Pilot with Ludmila" contacts=$ID stage=Lost lost_because=Price lost_note="ludmila varnas said no, call 731666028" -w Tidewell --as nora
just snowblocks record remove "$ID" -w Tidewell --as nora
```

- The message in the app says `Their 1 open deal stays.` Both deals show nobody and keep their names. **Restore** brings Ludmila back into both.
- Above the page of the deleted contact, and in **Trash**, **Erase now** lists `Pilot with Ludmila`. A press on it leads to the deal. Once the name there is another one, the list is gone. `record erase` in a terminal says the same before it asks for the name.
- After it the first deal is `Removed contact, rollout`, and the note says `Removed contact said no, call Removed contact`. **Recent changes** has `erased a contact for good and changed 2 other records`. What was erased since has no **Undo**, and of a change with something left **Undo the other 1** takes back that.
- Félix has **Restore** alone, and Mia neither. No agent erases.
- To see that nothing is left, search every table: `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`, and in each one `t::text ILIKE '%varnas%'`. Only the company Varnas is left, which came with the address. It is a record of its own, and somebody erases it too if it says who that was.
- **In the trash** a deal has its own line, `Deal, 30 days left`, and comes back into its stage. A company or a contact in the trash has no tab **Deals** or **Contacts**, because no list finds anybody by it. It keeps **Notes**, **Tasks** and **Files**, to read.

## Gotchas

- A deal that is called like its company makes that name fit two records. `record show Fjellpost` then answers with both IDs. A company in a field, such as `company=Fjellpost`, is not in doubt.
- A deal keeps its name after a company with that name was erased. After a contact was, it says `Removed contact`.
- **Known gap:** whoever is erased by the server after 30 days can still stand in a deal by their first or last name alone, because nobody sees the list then. Other cases of a name, as in Czech, stay too.
- A deal in which somebody was only once gets a new text without a new version, so a page that was open shows the old note of an earlier loss until a reload.
