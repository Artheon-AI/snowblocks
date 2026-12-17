# Agent skills

Skills that ship with the repository live in `.agents/skills`. Claude Code reads the same folder through the `.claude/skills` link.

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

## License notices

`impeccable` and `frontend-design` are licensed under the Apache License, Version 2.0. The full text is in [.agents/skills/frontend-design/LICENSE.txt](../../.agents/skills/frontend-design/LICENSE.txt).

`shadcn` is licensed under the MIT License.

```text
MIT License

Copyright (c) 2023 shadcn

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
