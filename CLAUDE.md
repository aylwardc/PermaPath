@README.md

## Rules for this repo

- `resolver/index.html` is frozen once QR codes are printed: every code embeds its TX. Treat changes to it as a new resolver, and ask the maintainer first.
- The resolver must stay a single file with no external scripts, fonts or CDNs.
- `editor/` is a copy of the editor served at https://tools.christopheraylward.com/permapath/, as of the 0.1.6 packages (the library builds on its protocol modules). The served site's own repository is the editor's source: don't make editor changes here. `deploy:editor` is retired: don't revive it.
- The npm packages `permapath` and `permapath-mcp` are no longer maintained; 0.1.6 is their last version. Nothing in them may contact permapath.link or write `Count` (`test/no-permapath-link.test.mjs`).
- The editor is static files with no build step and no runtime dependencies beyond `editor/vendor/`.
- Nothing here uses AO or HyperBEAM. Don't reintroduce them.
- Deploys upload to Arweave permanently and publicly. Only deploy when asked.
