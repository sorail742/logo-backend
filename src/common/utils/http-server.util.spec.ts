import { createServer } from 'node:http';
import {
  applyHttpServerTimeouts,
  HTTP_HEADERS_TIMEOUT_MS,
  HTTP_KEEP_ALIVE_TIMEOUT_MS,
} from './http-server.util';

describe('applyHttpServerTimeouts', () => {
  it('pose un keep-alive plus long que celui des proxys, headers au-dessus', () => {
    const server = createServer();
    const requestTimeoutBefore = server.requestTimeout;
    applyHttpServerTimeouts(server);
    expect(server.keepAliveTimeout).toBe(HTTP_KEEP_ALIVE_TIMEOUT_MS);
    expect(server.headersTimeout).toBe(HTTP_HEADERS_TIMEOUT_MS);
    expect(HTTP_HEADERS_TIMEOUT_MS).toBeGreaterThan(HTTP_KEEP_ALIVE_TIMEOUT_MS);
    // Le flux SSE des jobs est une réponse longue : délai total inchangé.
    expect(server.requestTimeout).toBe(requestTimeoutBefore);
  });
});
