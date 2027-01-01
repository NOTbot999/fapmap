// The style sheet of the mod, once for both views.
export function style() {
  if (document.querySelector("link[data-bloki]")) return;
  document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL("../bloki.css", import.meta.url).href }));
  document.head.lastElementChild.dataset.bloki = "1";
}
