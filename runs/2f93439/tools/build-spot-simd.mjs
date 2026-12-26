// Requires clang with wasm32 support and wasm-ld. No libc, fast-math or FMA.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const src = fileURLToPath(new URL('spot-simd.c', import.meta.url));
const dest = new URL('../js/spot-simd.wasm', import.meta.url);
const bytes = execFileSync('clang', ['--target=wasm32', '-msimd128', '-O3', '-ffp-contract=off',
  '-nostdlib', '-Wl,--no-entry,--strip-all,--export=trace,--export=__heap_base', src, '-o', '-']);
if (!WebAssembly.validate(bytes)) throw Error('Invalid SIMD module or unsupported Node runtime');
if (process.argv.includes('--check')) {
  if (!bytes.equals(readFileSync(dest))) throw Error('Wasm differs; check the LLVM version and rebuild');
} else writeFileSync(dest, bytes);
console.log(`spot-simd.wasm: ${bytes.length} bytes`);
