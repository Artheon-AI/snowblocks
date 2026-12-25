# Adding apps

One window lists the apps that Snowblocks knows. People tick what they use, and one button adds all of it to the rail.

## Sub-features

- **Several at once**, for everyone or for oneself. The Owner and Admins choose, Editors and Viewers add only for themselves.
- **An address of their own:** Salesforce, Confluence, Jira, n8n and Make ask for it before they are ticked.
- **Another one** of an app that is here already, under a name of its own.
- **Their own app**, with a name, an address, an icon and a colour.
- **Off your rail:** blocks that this person took off, to be ticked like the rest.
- **What went wrong:** the window stays open with what is left and says what became of each.

## How to get to it

- The plus at the end of the rail. For the Owner and Admins it is **Add a block**, for everyone else **Add to your rail**. On a narrow screen it is behind **Open navigation**.
- The same words in search, with Cmd+K or Ctrl+K.
- **Add an app** in **Get started**.

The command line adds one app at a time. See [Blocks and personal layouts](blocks-and-layouts.md).

## Driving it

Sign in as `adam` and choose the plus. Tick **Clay**, then **Salesforce**. It asks for the **Domain** and shows the address that it opens. Type `acme` and choose **Continue**. Choose **Add your own app**, name it Folk with the address `folk.example`, and continue. The button now says **Add 3 apps**. Choose it. The window closes, the page stays, and:

```sh
just snowblocks block list -w Tidewell --as mia
```

Mia has Clay, Salesforce and Folk at the end, in this order, whatever the order of ticking.

Open the window again. **Clay** has a grey tick and turns into a plus under the pointer. Choose it: the name is **Clay 2**. **Back** leads to the list as it was. Search for something that is not there, and the window offers to add what you typed.

Sign in as `felix`, an Editor. His plus is **Add to your rail**, and nothing asks him who it is for. **Off your rail** has Stripe and Xero. Tick **Stripe** and **Attio**, and choose **Add 2 blocks**. Stripe stands on his rail before Attio, and only he has either change:

```sh
just snowblocks block list -w Tidewell --as felix
just snowblocks block list -w Tidewell --as adam
```

To lose an answer, let the request through and drop the reply, as `apps/web/test/adding.mts` does with `**/blocks/add`. The window names the app and offers **Try again**. After it the app is there once.

Put it back:

```sh
just snowblocks block arrange Stripe --off -w Tidewell --as felix
just snowblocks block remove Attio -w Tidewell --as felix
just snowblocks block remove Clay -w Tidewell --as adam
just snowblocks block remove Salesforce -w Tidewell --as adam
just snowblocks block remove Folk -w Tidewell --as adam
```

## Gotchas

- An app stands in the list by its short name. **Google Calendar** is **Calendar** there, and search finds both.
- The seed has two blocks for Notion, **Wiki** and **Client wiki**. Neither is called Notion, so the next one is.
- After two requests in a row without an answer the rest is not asked for. The window says which, and they stay ticked.
