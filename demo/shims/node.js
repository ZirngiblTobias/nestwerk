'use strict';
// Ersatz für Node-Module, die src/ importiert, die im Browser aber nicht gebraucht werden.
module.exports = {
  mkdirSync() {},
  dirname: () => '.',
  join: (...parts) => parts.join('/'),
  randomUUID: () =>
    globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`
};
