// Latest-wins tokens for the async loads of Slovenija 3D. A load (or a move) takes a token for its key before it
// waits for the server; when it comes back it only adds or removes meshes while its token is still current. So an
// older load that finishes after a newer reload (cave:saved, the self-saving position editor, a workshop install …)
// never removes or replaces what the newer one shows; it frees what it built instead. Pure code (no scene, no DOM):
// used by caves3d.js, tested in node (tests/test_tokens.py).
//
// Contract:
//   const T = new Tokens()
//   T.take(key) -> token     a new token for key; every earlier token of that key is stale from now on
//   T.isCurrent(token)       true while no newer take(key), drop(key) or reset() came (false for null / undefined)
//   T.drop(key)              the key's token is stale and nothing replaces it
//   T.reset()                every token taken so far is stale (a full reload)
//   token.n                  a serial, unique over the Tokens object's life (for cache keys)

export class Tokens {
  constructor() {
    this._keys = new Map();
    this._n = 0;
  }

  take(key) {
    const tok = { key, n: ++this._n };
    this._keys.set(key, tok);
    return tok;
  }

  isCurrent(tok) {
    return !!tok && this._keys.get(tok.key) === tok;
  }

  drop(key) { this._keys.delete(key); }

  reset() { this._keys.clear(); }
}
