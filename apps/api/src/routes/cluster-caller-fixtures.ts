// A cluster registered with its own token, and an agent visit for it to claim.
import { askDispatched } from "../gateway-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

export const TAGS = ["kind:agent"];

export type Headers = Record<string, string>;

export function clusterTestServer() {
  const floor = setupTestServer();
  const { server, deps, loop } = floor;

  return {
    ...floor,
    async clusterHeaders(clusterId: string): Promise<Headers> {
      const { result } = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: clusterId, tags: TAGS } });

      return { authorization: `Bearer ${result.token}` };
    },
    openAgentVisit: () => askDispatched({ deps: deps(), loop: loop() }, "r", []),
  };
}
