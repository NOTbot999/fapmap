// A part of the catalogue of »Predmeti 3D«: its files are served while this mod is on (mod.json "files", docs/EXTENSIONS.md).
import { part } from "/ext/predmeti-3d/terrain3d/parts.js";

const own = part("predmet-soncna-elektrarna", {"items": ["soncna-elektrarna"]});
export const attach = own.attach, detach = own.detach;
