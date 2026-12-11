// Every route in the real app, found by walking Express's own router, so a route added later is covered without anyone remembering to list it.
const listRoutes = (app) => {
  const out = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) { for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: prefix + layer.route.path }); }
      else if (layer.name === 'router' && layer.handle.stack) {
        const src = layer.regexp.source;
        const seg = src === '^\\/?(?=\\/|$)' ? '' : src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/').replace(/\(\?:\(\[\^\/\]\+\?\)\)/g, ':p');
        walk(layer.handle.stack, prefix + seg);
      }
    }
  };
  walk(app._router.stack, '');
  return out;
};

module.exports = { listRoutes };
