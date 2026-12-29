// »3D-tisk« of the poster is made by the mod »Hrib na polici«. The person does not have to find it (user 29. 12. 2026: »to naj bo vse avtomatsko v razglednici«): the press switches it on,
// by the same way as every other switch of a mod (web/shared/extensions.js), so there is one tool, one window and one switch, however it came.
//
// Contract, the api and the module of the extensions come from outside (tests/test_razglednica.py):
//   bring(api, X) -> "on" (it was switched on now) | "old" (it runs, but it is a version that does not know the square of a poster) | "off" (it could not be brought: its switch is as it was)
//        throws when the server or the net does not answer; the switch is then as it was too
export const ID = "hrib-na-polici";
export async function bring(api, X) {
  if (X.extensionNow(ID)) return "old";                            // it was asked before this and did not answer
  const url = `/api/workshop/installed/${ID}`, before = (await api.get("/api/core/extensions"))?.extensions?.find((x) => x.id === ID)?.ticked === true;
  const turn = async (enabled) => { const rec = await api.put(url, { enabled }); await X.modsChanged([{ id: ID, version: rec.version, enabled, type: "extension" }]); };
  let failed = null;
  try { await turn(true); } catch (e) { failed = e; }
  if (!failed && X.extensionNow(ID)) return "on";
  if (!before) await turn(false).catch(() => {});                  // a switch that the person had on stays on
  if (failed) throw failed;
  return "off";
}
