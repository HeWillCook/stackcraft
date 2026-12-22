# Stackcraft

A browser-local memory-safety learning game with 12 missions, a C editor, a modeled 32-bit x86 stack, byte-by-byte stepping, a rewindable trace, repair checks, comprehension questions, and saved XP.

## Run locally

Use Node.js 26 or newer (the current test DOM dependency requires a recent Node release).

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. To start learning, run `HELLO` in the first mission, reset and step through the copy, apply the repair, verify it, and answer the comprehension question. All missions are available from the sidebar. Progress is saved in browser local storage.

```sh
npm test
npm run build
npm run preview
```

The production build is in `dist/` and can be deployed to static hosting. No backend or credentials are required.

## Curriculum and model

The missions cover stack layout, adjacent-data corruption, saved return addresses, off-by-one terminators, overreads, canaries, injected instruction bytes, NX, ROP, unsigned allocation overflow, use-after-free, and a combined capstone. The field guide connects these exercises to safer C practices, sanitizers, and compiler hardening.

This is a template-based model, **not a C compiler or full x86 emulator**. Supported edits are the supplied original/repair templates, whitespace and comments, and `name` capacities of 8–32 bytes. Other edits produce an explicit error. The instruction decoder recognizes a harmless badge sequence; ROP uses two fixed toy gadgets. Nothing executes as host machine code.

Real C out-of-bounds and lifetime violations have undefined behavior. The chosen frame layouts and allocator reuse illustrate possible effects, not guaranteed outcomes. Addresses and canaries are visible and fixed; ASLR, real ABI variations, and arbitrary C execution are outside the model. The course does not cover every memory vulnerability.

## Verification

42 tests cover mission objectives, repairs, byte and register semantics, parsing boundaries, and application workflows. UI interaction tests use a DOM environment and replace CodeMirror with a controlled text input; they do not verify the real editor's browser layout or rendering. The production build passes. The current dependency audit reports zero known vulnerabilities.
