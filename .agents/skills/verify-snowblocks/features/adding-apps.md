# Adding apps

One window lists the apps that Snowblocks knows. People tick what they use, and one button adds all of it to the rail.

## Sub-features

- **Several at once**, for everyone or for oneself. The Owner and Admins choose, Editors and Viewers add only for themselves.
- **An address of their own:** Salesforce, Confluence, Jira, n8n and Make ask for it before they are ticked.
- **Another one** of an app that is here already, under a name of its own.
- **Their own app**, with a name, an address, an icon and a colour.
- **Off your rail:** blocks that this person took off, to be ticked like the rest.
- **First step of a workspace:** it is done once everyone has an app. One just for oneself does not count.
- **What went wrong:** the window stays open with what is left and says what became of each.

## How to get to it

- The plus at the end of the rail. For the Owner and Admins it is **Add a block**, for everyone else **Add to your rail**. On a narrow screen it is behind **Open navigation**.
- The same words in search, with Cmd+K or Ctrl+K.
- **Browse apps** under **Add the apps you use** in **Get started**. The window has the name of the step there.
- **Add a block** in **Settings**, then **Workspace**, then **Blocks**. The window takes the place of Settings, and closing it leads back.

The command line adds one app at a time. See [Blocks and personal layouts](blocks-and-layouts.md).

## Commands and tools

| Command | Tool |
| --- | --- |
| `block apps` | `block_apps` |

The others for blocks are under [Blocks and personal layouts](blocks-and-layouts.md#commands-and-tools).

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

In a new workspace, the first step of **Get started** opens the same window:

```sh
just snowblocks workspace create Depot --as adam
```

As `adam`, switch to Depot, choose **Get started** at the top of the rail, then **Browse apps**. Tick **Gmail**, choose **Just me** and add it. The step is still to do, and `block list` as Adam has Gmail as personal. Open the window again, tick **HubSpot** and **Slack** and add them for everyone. The step is done and says **2 apps are on the rail.**

```sh
just snowblocks block list -w Depot --as adam
just snowblocks workspace delete -w Depot --confirm Depot --as adam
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
- An app without an answer stays ticked, and who gets the apps cannot be changed until it has one.
- A suggested name or colour for everyone comes only from what everyone has. For **Just me** the person's own blocks count too, so the name in a form and in the list can change with that choice. A suggested address is never one of their own blocks.
