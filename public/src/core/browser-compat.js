// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Older Android Chromium builds support the workspace syntax but lack these
// array methods. Install them before constructing decks, in pages and workers.
if (!Array.prototype.at) Object.defineProperty(Array.prototype, 'at', {
  configurable: true, writable: true,
  value: function at(index) {
    const length = this.length >>> 0;
    const number = Number(index);
    const offset = Number.isNaN(number) ? 0 : Math.trunc(number);
    const position = offset < 0 ? length + offset : offset;
    return position >= 0 && position < length ? this[position] : undefined;
  },
});
if (!Array.prototype.findLast) Object.defineProperty(Array.prototype, 'findLast', {
  configurable: true, writable: true,
  value: function findLast(predicate, thisArg) {
    if (typeof predicate !== 'function') throw new TypeError('Predicate must be a function');
    for (let index = (this.length >>> 0) - 1; index >= 0; index--) {
      const value = this[index];
      if (predicate.call(thisArg, value, index, this)) return value;
    }
  },
});
