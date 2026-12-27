// YouTube is asked for nothing before the click.
for (const b of document.querySelectorAll("button[data-video]")) b.onclick = () => {
  const f = Object.assign(document.createElement("iframe"), { src: `https://www.youtube-nocookie.com/embed/${b.dataset.video}?autoplay=1`, title: b.dataset.title, allow: "autoplay; fullscreen; encrypted-media", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" });
  b.replaceWith(f); f.focus();
};
