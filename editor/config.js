// Arweave TX of resolver/index.html. Every QR code embeds this, so once codes
// are printed it must never change. Set by `npm run deploy:resolver`.
export const RESOLVER_TX = 'u3gO3Oo3P-loxIOdLUlnUgflSqEovH6YIkrJBLLRfhE';
export const RESOLVER_BASE = `https://arweave.net/${RESOLVER_TX}`;

// The editor's home on the web.
export const HOME = 'https://tools.christopheraylward.com/permapath/';
// Where this copy of the editor is served (the folder holding this file), so
// draft links, setup links and the prompt for AI assistants point back at the
// same copy, on a preview address as much as live. Outside a web page (tests in
// Node) it is HOME.
export const EDITOR_BASE = /^https?:$/.test(new URL(import.meta.url).protocol) ? new URL('./', import.meta.url).href : HOME;
