// Unreal 5.5 embeds Chromium 90. Install the few newer collection methods
// used by the shared UI and its dependencies before importing the workbench.
function addMethod(target: object, key: string, value: Function) {
  if (!(key in target)) {
    Object.defineProperty(target, key, {value, writable: true, configurable: true});
  }
}

function lengthOf(value: { length: number }) {
  if (value == null) throw new TypeError('A collection receiver is required');
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.trunc(Number(value.length) || 0)));
}

addMethod(Object, 'hasOwn', (value: object, key: PropertyKey) =>
  Object.prototype.hasOwnProperty.call(value, key));

addMethod(Array.prototype, 'at', function(this: ArrayLike<unknown>, index: number) {
  const length = lengthOf(this);
  const offset = Math.trunc(Number(index) || 0);
  const position = offset < 0 ? length + offset : offset;
  return position >= 0 && position < length ? this[position] : undefined;
});

addMethod(Array.prototype, 'findLast', function(
  this: ArrayLike<unknown>,
  predicate: (item: unknown, index: number, source: ArrayLike<unknown>) => boolean,
  receiver?: unknown,
) {
  const length = lengthOf(this);
  if (typeof predicate !== 'function') throw new TypeError('A predicate is required');
  for (let index = length - 1; index >= 0; index--) {
    const item = this[index];
    if (predicate.call(receiver, item, index, this)) return item;
  }
});
