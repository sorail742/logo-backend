import type { Server } from 'node:http';

/**
 * Délais du serveur HTTP, explicites plutôt que les défauts Node.
 *
 * `keepAliveTimeout` par défaut (5 s) est plus court que celui des proxys
 * placés devant l'API (Render) : le proxy peut réutiliser une connexion que
 * Node vient de fermer et renvoyer un 502 au visiteur. 65 s laisse le proxy
 * fermer en premier. `headersTimeout` doit rester supérieur au keep-alive
 * pour ne pas couper une requête légitime sur une connexion réutilisée.
 *
 * `requestTimeout` n'est volontairement pas touché : le flux SSE des jobs
 * (`jobs/:jid/events`) est une réponse longue, et le défaut Node (300 s)
 * laisse le front basculer sur son interrogation périodique à la coupure.
 */
export const HTTP_KEEP_ALIVE_TIMEOUT_MS = 65_000;
export const HTTP_HEADERS_TIMEOUT_MS = 66_000;

export function applyHttpServerTimeouts(
  server: Pick<Server, 'keepAliveTimeout' | 'headersTimeout'>,
): void {
  server.keepAliveTimeout = HTTP_KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HTTP_HEADERS_TIMEOUT_MS;
}
