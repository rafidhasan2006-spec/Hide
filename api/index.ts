import { createAppServer } from '../server.ts';

// Vercel Functions can serve a Node HTTP server directly (including WebSocket
// upgrades). Top-level await guarantees Express routes and the WebSocketServer
// are attached before Vercel hands any request to the server.
const server = await createAppServer();

export default server;
