# Third-party notices

C/C++ Arena serves the software below, which other people wrote and which keeps its own licenses. The license texts are in `public/licenses/` and are published at https://cpparena.com/licenses/<file name>. These notices are published at https://cpparena.com/licenses/third-party-notices.txt.

C/C++ Arena is an independent project. It isn't affiliated with or endorsed by the LLVM Foundation, the Standard C++ Foundation or any other organization named here.

## The compiler (`toolchain/`, downloaded by the browser)

| Component | Where it is | License |
|---|---|---|
| [LLVM](https://github.com/llvm/llvm-project) Clang and LLD 20, built by browsercc | `clang.wasm`, `lld.wasm` | Apache-2.0 WITH LLVM-exception (`LLVM-LICENSE.txt`) |
| LLVM libc++, libc++abi and libunwind 19.1.5, **modified** (see below) | `sysroot.tar`, `stdc++.h.pch` | Apache-2.0 WITH LLVM-exception, older parts also University of Illinois/NCSA and MIT (`libcxx-LICENSE.txt`, `libcxxabi-LICENSE.txt`, `libunwind-LICENSE.txt`) |
| LLVM compiler-rt builtins and Clang's own headers | `sysroot.tar`, `stdc++.h.pch` | Apache-2.0 WITH LLVM-exception, older parts also University of Illinois/NCSA and MIT (`compiler-rt-LICENSE.txt`, `LLVM-LICENSE.txt`) |
| [wasi-libc](https://github.com/WebAssembly/wasi-libc), with parts of musl (MIT), musl-fts (BSD-3-Clause), cloudlibc (BSD-2-Clause) and dlmalloc (public domain, CC0) | `sysroot.tar`, `stdc++.h.pch` | Apache-2.0 WITH LLVM-exception, Apache-2.0 or MIT (`wasi-libc-LICENSE.txt` and the files it names, `musl-COPYRIGHT.txt`, `musl-fts-COPYING.txt`, `cloudlibc-LICENSE.txt`) |
| [browsercc](https://github.com/BertalanD/browsercc) 0.1.1 | the packaging and the loaders | MIT (`browsercc-LICENSE.txt`) |
| [Emscripten](https://github.com/emscripten-core/emscripten) runtime, part of browsercc's build | `clang.wasm`, `lld.wasm` and their loaders in the site's scripts | MIT or University of Illinois/NCSA (`emscripten-LICENSE.txt`) |
| [@bjorn3/browser_wasi_shim](https://github.com/bjorn3/browser_wasi_shim) 0.4.2 | the site's scripts | MIT or Apache-2.0, used here under MIT (`browser_wasi_shim-LICENSE-MIT.txt`) |

### Changes to LLVM

`vendor/libcxx-eh/` holds a modified version of LLVM's C++ libraries (release 19.1.5). `llvm-wasm-eh.patch` changes `libunwind/src/CMakeLists.txt` and `libunwind/src/config.h`, and `scripts/build-eh-runtime.sh` builds libc++, libc++abi and libunwind with WebAssembly exception handling. `scripts/copy-toolchain.mjs` puts them in the place of browsercc's copies and builds the precompiled header `stdc++.h.pch` again. `libarena.a`, from `uncaught.cpp` in the same folder, is C/C++ Arena's own.

## Libraries and fonts in the site's pages

React, React DOM and React Router, CodeMirror 6 and Lezer, @uiw/react-codemirror, marked and qrcode-generator (MIT), Lucide icons (ISC), and the Inter and JetBrains Mono fonts (SIL Open Font License 1.1). The build writes every package's license text to `licenses/npm-packages.txt`, published with the site: https://cpparena.com/licenses/npm-packages.txt.
