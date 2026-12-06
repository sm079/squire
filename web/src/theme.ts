/** Light and dark themes. Follows the system until the user picks one with the header button. */
const KEY = "tracker.theme";
const root = document.documentElement;
const SUN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>';
const MOON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M13.5 9.6A5.5 5.5 0 0 1 6.4 2.5a5.5 5.5 0 1 0 7.1 7.1Z"/></svg>';

const system = matchMedia("(prefers-color-scheme: light)");

function apply(theme: "light" | "dark") {
  root.dataset.theme = theme;
  const b = document.getElementById("theme")!;
  // the button shows what you'd switch to
  b.innerHTML = theme === "dark" ? SUN : MOON;
  b.title = theme === "dark" ? "Light mode" : "Dark mode";
}

export function initTheme() {
  apply(root.dataset.theme === "light" ? "light" : "dark");
  document.getElementById("theme")!.addEventListener("click", () => {
    const next = root.dataset.theme === "light" ? "dark" : "light";
    localStorage.setItem(KEY, next);
    apply(next);
  });
  system.addEventListener("change", (e) => {
    if (!localStorage.getItem(KEY)) apply(e.matches ? "light" : "dark");
  });
}
