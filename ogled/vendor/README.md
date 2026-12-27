# Vendored libraries (fixed versions, no internet needed)

| Library | Version | Files | Licence | Changes |
|---|---|---|---|---|
| three.js | r160 | `three/build/three.module.js`, `three/examples/jsm/controls/OrbitControls.js` | MIT | OrbitControls imports `../../../build/three.module.js` instead of the bare name `three` (the page's security policy allows no inline import map). |

Copied from the old app (`FAP3DMapCave\sections\cave_mapper\site_creta\vendor\three`), the same files it runs today.
| Leaflet | 1.9.4 | `leaflet/leaflet.js`, `leaflet/leaflet.css`, `leaflet/images/*` | BSD-2-Clause (`leaflet/LICENSE`) | none (loaded as a classic script, it sets `window.L`) |

Leaflet was copied from the old app (`FAP3DMapCave\sections\fapmap\web\vendor\leaflet`), the same file the old map runs.
