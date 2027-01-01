// A promise and the call that resolves it.
export function deferred<Value = void>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}
