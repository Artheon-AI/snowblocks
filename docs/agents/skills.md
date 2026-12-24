# Agent skills

Skills that ship with the repository live in `.agents/skills`. Claude Code reads the same folder through the `.claude/skills` link.

## Our own skills

| Skill | Use it for |
| --- | --- |
| `snowblocks-review` | Reviewing an integrated draft, using it as its people would, and fixing what matters |
| `verify-snowblocks` | Checking a feature in the running app. Its [feature map](../../.agents/skills/verify-snowblocks/features/README.md) has a page for each feature |

## Third-party design skills

These come from other projects. They are installed with the [skills CLI](https://skills.sh) and pinned in [skills-lock.json](../../skills-lock.json). Formatting and lint checks skip `.agents/skills`.

| Skill | Use it for | Source | License |
| --- | --- | --- | --- |
| `shadcn` | Adding, composing and fixing shadcn/ui components | [shadcn-ui/ui](https://github.com/shadcn-ui/ui) at `b19754f` | MIT |
| `impeccable` | Designing, reviewing and polishing product screens | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) at `c4e8ace` | Apache-2.0 |
| `frontend-design` | Choosing a deliberate visual direction for new screens | [anthropics/skills](https://github.com/anthropics/skills) at `c82f95b` | Apache-2.0 |

`impeccable` includes a launcher that downloads its engine binary from the project's GitHub releases on first use and checks it against `scripts/engine-checksums.txt`. The other two contain instructions and reference files only.

Restore the pinned copies with `npx skills install`. Add or replace one from the repository root, then review the diff before committing.

```sh
npx skills add <owner/repo> -s <skill> -a codex -a claude-code -p -y --no-gitignore
```

## Third-party workflow skills

Installed and pinned the same way, from [poteto's pstack](https://github.com/cursor/plugins/tree/main/pstack) at `200f831`, MIT.

| Skill | Use it for |
| --- | --- |
| `correct` | Making a repeated mistake impossible through design, types or a check |
| `create-verification-skill` | Generating a skill that drives the running app, with a feature map |
| `maintain-verification-skill` | Bringing that skill and its feature map back in line with the app |

They start only when someone names them. They write to `.cursor/skills`. Here that means `.agents/skills`. The skills CLI prefers a variant for Claude Code whose links break in this repository, so install from the folder:

```sh
npx skills add https://github.com/cursor/plugins/tree/main/pstack/skills -s <skill> -a codex -a claude-code -p -y --no-gitignore
```

## License notices

`impeccable` and `frontend-design` are licensed under the Apache License, Version 2.0. The full text is in [.agents/skills/frontend-design/LICENSE.txt](../../.agents/skills/frontend-design/LICENSE.txt).

`shadcn` and the pstack skills are licensed under the MIT License. The notice below applies to both, with their own copyright lines.

```text
MIT License

Copyright (c) 2023 shadcn
Copyright (c) 2026 Lauren Tan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
