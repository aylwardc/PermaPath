@README.md

## Rules for this repo

- `resolver/index.html` is frozen once QR codes are printed: every code embeds its TX. Treat changes to it as a new resolver, and ask the maintainer first.
- The resolver must stay a single file with no external scripts, fonts or CDNs.
- The served editor's source is no longer this repo's `editor/` (that is the earlier copy; the editor now lives at https://tools.christopheraylward.com/permapath/). `deploy:editor` is retired: don't revive it.
- The editor is static files with no build step and no runtime dependencies beyond `editor/vendor/`.
- Nothing here uses AO or HyperBEAM. Don't reintroduce them.
- Deploys upload to Arweave permanently and publicly. Only deploy when asked.
