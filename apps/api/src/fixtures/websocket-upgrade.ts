import { IncomingMessage } from "node:http";
import type { Socket } from "node:net";

// injectWS spreads the upgrade context onto a plain object. Bind the Node
// request methods Fastify uses to register and remove abort listeners.
export function wsUpgradeContext(socket: Socket): Partial<IncomingMessage> {
  const request = new IncomingMessage(socket);
  return {
    socket,
    on: request.on.bind(request),
    removeListener: request.removeListener.bind(request),
  };
}
