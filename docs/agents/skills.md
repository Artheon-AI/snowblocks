# Agent skills

They live in `.agents/skills`, and Claude Code reads the same folder through the `.claude/skills` link. Formatting and lint checks skip it.

| Skill | Use it for | From |
| --- | --- | --- |
| `snowblocks-review` | Reviewing a finished spec or a branch, using the app and fixing what matters | Us |
| `verify-snowblocks` | Using the running app, with a page for each feature | Us |
| [`block-icon`](../../.agents/skills/block-icon/SKILL.md) | Drawing or reviewing a native or custom block icon in the Snowblocks style | Us |
| `icon-design` | Constructing SVGs, comparing them at display size and auditing the files | [Jaksenc/icon-design](https://github.com/Jaksenc/icon-design) |
| `shadcn` | Adding, composing and fixing shadcn/ui components | [shadcn-ui/ui](https://github.com/shadcn-ui/ui) |
| `impeccable` | Designing, reviewing and polishing screens. On first use it downloads its engine and compares the checksum | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) |
| `frontend-design` | Choosing a visual direction for a new screen | [anthropics/skills](https://github.com/anthropics/skills) |
| `correct` | Making a repeated mistake impossible | [pstack](https://github.com/cursor/plugins/tree/main/pstack) |
| `maintain-verification-skill` | Bringing `verify-snowblocks` back in line with the app, after a large spec | pstack |
| `create-verification-skill` | Making such a skill for another app | pstack |

Those from pstack start only when someone names them. Where they say `.cursor/skills`, it is `.agents/skills` here.

## Change one from another project

[skills-lock.json](../../skills-lock.json) pins the version of each, and `npx skills install` restores them. Their licenses are in [NOTICE.md](../../.agents/skills/NOTICE.md). Add or replace one from the root, and read the diff before you commit:

```sh
npx skills add <owner/repo> -s <skill> -a codex -a claude-code -p -y --no-gitignore
```

For pstack, give `https://github.com/cursor/plugins/tree/main/pstack/skills` in place of `<owner/repo>`. Otherwise the CLI takes a variant for Claude Code whose links break here.
