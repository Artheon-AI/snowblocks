# Administrators

Several people can look after an instance, so that one who is locked out is helped by another.

## Sub-features

- **See** who is an administrator.
- **Make** someone one, and **remove** them again. Both ask for your own password.
- **Stop** being one yourself. The last one has to stay.
- **Help each other**: an administrator makes a link for a new password for another one too.

## How to get to it

- As `adam` or `felix`, **Settings**, then **Snowblocks instance**. Each row under **Accounts** has a menu, **More for** and the person. An administrator without a workspace has **Account** on the first page.
- In the desktop app the same place leads to the browser.
- In a terminal: `just snowblocks admin --help`.

## Commands and tools

| Command | Tool |
| --- | --- |
| `admin add` | None. It asks for the password of the person, which belongs in no conversation with an agent. |
| `admin remove` | None. It asks for the password of the person, which belongs in no conversation with an agent. |

## Driving it

Everyone has the password that `password` in [SKILL.md](../SKILL.md) prints.

```sh
just snowblocks admin list --as felix
just snowblocks workspace list --as felix
just snowblocks admin add mia --as mia
echo wrong | just snowblocks admin add mia - --as adam
password | just snowblocks admin add mia - --as adam
just snowblocks admin list --as mia
just snowblocks workspace list --as mia
```

The list says who is an administrator. Felix is one and still has only Tidewell, not the bakery. Mia is refused with `forbidden`, and the wrong password with `wrong_password`. After that she sees all accounts, and still only Tidewell.

```sh
password | just snowblocks admin link adam - --as mia
just snowblocks account show --as adam
password | just snowblocks admin remove mia - --as felix
just snowblocks admin list --as adam
just snowblocks account show --as mia
```

Adam finds `link_made` by mia among his events. When Felix removes Mia, the link she made ends too: `link_until` of Adam is null again. Mia finds who made and who removed her.

```sh
password | just snowblocks admin remove felix - --as felix
password | just snowblocks admin remove adam - --as adam
password | just snowblocks admin add felix - --as adam
```

Felix stops. Adam is refused with `last_administrator`. The last command puts Felix back.

In browsers, sign in as `adam` and as `mia` in separate sessions, and open **Snowblocks instance** in both. As Adam choose **More for Mia Lindqvist (mia)**, then **Make administrator**, and enter Adam's password. Mia's page says **You’re an administrator** and shows **Accounts** without a reload. As Adam choose **Remove as administrator** in the same menu, and hers has neither any more. When Adam is the only one, his row has no menu.

## Gotchas

- `admin link` for yourself is refused with `forbidden`. Your own password changes with `account password`.
- An Admin of a workspace is something else. Nora is one and no administrator.
