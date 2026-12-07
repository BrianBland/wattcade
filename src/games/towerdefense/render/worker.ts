// Live game versions can be served by a different origin from the riding page.
// A same-origin bootstrap lets a module worker import that version with CORS.
export function openWorker(path: string): Worker {
  const url = new URL(path, import.meta.url);
  if (url.origin === location.origin) return new Worker(url, { type: 'module' });
  const bootstrap = URL.createObjectURL(new Blob([`import ${JSON.stringify(url.href)};`], { type: 'text/javascript' }));
  try { return new Worker(bootstrap, { type: 'module' }); }
  finally { URL.revokeObjectURL(bootstrap); }
}
