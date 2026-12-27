---
name: block-icon
description: Draw, revise or review the SVG that identifies a native Snowblocks block, or give a custom block a matching icon.
---

# Block icons

A block should be recognizable by its silhouette when the rail has no labels. The plate gives it a second cue, colour. The same mark also has to work in a tab and in a list of blocks.

## Choose a silhouette

1. Read the block's name and principal job. Find its nearest neighbour in the rail. Name the visible feature that will distinguish them even if both use the same colour. Keep a supplied app logo or a person's chosen picture. For a block without artwork, preserve the existing letter or glyph fallback.
2. Open the [approved signs](../../../apps/web/src/assets/marks). Use CRM, Booking and Advertising as examples of separated figures, a cutout and a directional silhouette. Use [icon-design](../icon-design/SKILL.md) for drawing and optical checks. When the subject is open, try two or three different objects for the job. Compare their silhouettes without labels before choosing one. For a revision, include the current icon beside the candidates.

## Draw the sign

- Make one editable, transparent SVG per mark with `viewBox="0 0 32 32"`. Start with a solid black silhouette spanning about 30 units on its longer axis. Round exposed corners and balance the visible mass around the centre. Match the examples at actual size.
- Put the identifying detail in a broad cutout or a separate shape. Booking cuts a date out of the calendar. CRM leaves air between the figures. Start with gaps around three units. Use real holes, for example `fill-rule="evenodd"`, so the background comes through on any surface.
- Keep the mark independent of its container. The host paints it white, centred at 60% of the tile width on a solid Station palette colour, with the tile's standard radius and raised edge. Keep that treatment in small rows and tabs. A fixed navigation control can reuse the silhouette in the surrounding text colour on a bare button.
- Use the host's block identifier for the filename and its existing asset location when available. Put studies under `.scratch/` until chosen. Keep the visible name or accessible label on the host control and treat the accompanying mark as decorative.

## Verify the result

From the repository root, set `mark` to the candidate SVG path and run the following. Choose a fresh gallery filename for each pass.

```sh
mkdir -p .scratch
tool=.agents/skills/icon-design/scripts/icon_tool.py
examples=apps/web/src/assets/marks
python3 "$tool" audit "$mark" --neighbors "$examples" --use-size 10 --strict
python3 "$tool" gallery "$mark" --neighbors "$examples" --sizes 10,19,24,96 --out .scratch/block-icons.html
```

Open the gallery and inspect each contour enlarged. Then check each candidate in light and dark beside its nearest neighbour and an external app logo. Use 40 px and 32 px rail tiles and a 16 px tab tile. If the surface is unavailable, reproduce those plates locally and say which checks used a mockup. Redraw any detail that closes up, shifts the apparent centre or makes two blocks look alike. Repeat the checks on the final SVG.

Return the SVG path, the cue that distinguishes the block, and any size or theme that still needs a decision.
