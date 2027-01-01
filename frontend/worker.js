// Cloudflare serves the built app; API and WebSocket requests are passed on to the backend on Render.
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/ws')
      return fetch(new Request(env.BACKEND_URL + url.pathname + url.search, request));
    return env.ASSETS.fetch(request);
  },
};
