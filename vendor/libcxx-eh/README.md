# Modified LLVM libraries

`libc++.a`, `libc++abi.a` and `libunwind.a` are a **modified** version of [LLVM](https://github.com/llvm/llvm-project)'s C++ libraries, release 19.1.5: `llvm-wasm-eh.patch` is applied to the source, and they are built with WebAssembly exception handling by `scripts/build-eh-runtime.sh`. They keep LLVM's license, Apache-2.0 WITH LLVM-exception: see `libcxx-LICENSE.txt`, `libcxxabi-LICENSE.txt` and `libunwind-LICENSE.txt` in [`public/licenses/`](../../public/licenses/).

`libarena.a` (from `uncaught.cpp`) is C/C++ Arena's own.
