// Runs before anything is drawn, so that a page never flashes in the other theme.
{
  const page = document.documentElement;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const follow = () => page.classList.toggle("system-dark", dark.matches);
  follow();
  dark.addEventListener("change", follow);
  try {
    // See `useTheme`. Whoever signs in may have chosen another one.
    const last = localStorage.getItem("snowblocks:theme");
    if (last === "light" || last === "dark") page.dataset.theme = last;
  } catch {
    // The browser blocks it.
  }
}
