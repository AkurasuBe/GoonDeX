// Ne jamais mettre en cache les médias, les sessions ou les réponses Supabase.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.mode !== 'navigate' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
    <html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>GOON-DEX · Hors connexion</title>
    <body style="background:#070709;color:white;font:16px system-ui;text-align:center;padding:15vh 1rem">
    <h1>GOON-DEX</h1><p>Connexion indisponible. Reconnecte-toi pour ouvrir le catalogue.</p>
    <a style="color:#F43F5E" href="">Réessayer</a></body></html>`,
    {headers:{'Content-Type':'text/html;charset=utf-8'}})));
});
