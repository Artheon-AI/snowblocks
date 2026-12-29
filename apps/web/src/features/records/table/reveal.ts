/** How much of the table the names above and the count below lie over. */
export const coveredIn = (table: HTMLElement, foot: HTMLElement) => ({
  above: table.querySelector<HTMLElement>("[role=row]")!.offsetHeight,
  below: foot.offsetHeight,
});

/** Scroll no further than it takes to see this cell. */
export function revealIn(
  table: HTMLElement,
  foot: HTMLElement,
  cell: { row: number; column: number; height: number; lead: number },
) {
  const { above, below } = coveredIn(table, foot);
  const top = cell.row * cell.height;
  const least = top + cell.height + above + below - table.clientHeight;
  if (cell.row >= 0 && top < table.scrollTop) table.scrollTop = top;
  else if (cell.row >= 0 && least > table.scrollTop) table.scrollTop = least;
  // The names lie over the first columns, where there is room for them.
  const headings = table.querySelectorAll<HTMLElement>("[data-column]");
  const [name, heading] = [headings[0], headings[cell.column]];
  if (cell.column <= 0 || !name || !heading) return;
  const from = heading.offsetLeft - cell.lead - name.offsetWidth;
  const end = heading.offsetLeft + heading.offsetWidth - table.clientWidth;
  if (from < table.scrollLeft) table.scrollLeft = from;
  else if (end > table.scrollLeft) table.scrollLeft = Math.min(end, from);
}
