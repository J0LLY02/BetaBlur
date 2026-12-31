// Stands in for @litertjs/wasm-utils, whose loader does not work in module workers.
export async function createWasmLib(Lib, script) {
  const { default: make } = await import(script);
  const quiet = () => {};
  return new Lib(await make({ locateFile: (f) => new URL(f, script).href, print: quiet, printErr: quiet }));
}
