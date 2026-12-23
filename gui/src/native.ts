// sensação de app nativo: sem Ctrl+A de página nem menu do WebKit fora de campos/terminal
const inField = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest("input, textarea, [contenteditable=''], [contenteditable='true'], .xterm");
window.addEventListener(
  "keydown",
  (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a" && !inField(e.target))
      e.preventDefault(); // não impede os handlers da tela (ex.: selecionar tudo nos arquivos)
  },
  true,
);
window.addEventListener("contextmenu", (e) => {
  if (!inField(e.target)) e.preventDefault();
});
document.addEventListener("dragstart", (e) => {
  if (!inField(e.target) && !(e.target as Element | null)?.closest?.("[draggable='true']")) e.preventDefault();
});
