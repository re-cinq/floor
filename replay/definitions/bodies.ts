// The agent definition bodies the model names, as the floor is given them. The one that is accepted has one of everything a definition holds.
const SETTINGS = { model: "claude-sonnet-5-6", prompt: "Write it.", image: "agent:1", timeoutMinutes: 10 };

const withSettings = (changes: object) => ({ settings: { ...SETTINGS, ...changes } });

const withConfig = (config: object) => withSettings({ config });

const withServer = (server: object) => withConfig({ mcp_servers: [server] });

const without = (key: keyof typeof SETTINGS) => ({ settings: Object.fromEntries(Object.entries(SETTINGS).filter(([name]) => name !== key)) });

const PRICE = { inputPerMillion: 1, outputPerMillion: 2 };

const SEARCH = { name: "search", transport: "http", url: "https://search.example.com/mcp" };

const VISIT_TOKEN = { audience: "search", scopes: ["read"] };

const SECRET = { name: "API_TOKEN", ref: "token" };

export const POSTED_BODIES: Record<string, object> = {
  full: withSettings({ tags: ["gpu"], config: { mcp_servers: [SEARCH], secrets: [SECRET], pod_resources: { requests: { memory: "2Gi" } } }, prices: { [SETTINGS.model]: PRICE } }),
  noPrompt: without("prompt"),
  noImage: without("image"),
  noTimeout: without("timeoutMinutes"),
  stdioNoCommand: withServer({ name: "files", transport: "stdio" }),
  serverNoUrl: withServer({ name: "search", transport: "http" }),
  twoAuthorizations: withServer({ ...SEARCH, visit_token: VISIT_TOKEN, headers_secret: "header" }),
  stdioVisitToken: withServer({ name: "files", transport: "stdio", command: "files", visit_token: VISIT_TOKEN }),
  secretExtraField: withConfig({ secrets: [{ ...SECRET, value: "plain" }] }),
  secretNameTwice: withConfig({ secrets: [SECRET, SECRET] }),
  secretBadName: withConfig({ secrets: [{ ...SECRET, name: "1-token" }] }),
  badQuantity: withConfig({ pod_resources: { requests: { memory: "lots" } } }),
  unknownConfigKey: withConfig({ warm_pool: 2 }),
  unknownKey: { ...withSettings({}), owner: "ana" },
  unknownResourceKey: withConfig({ pod_resources: { requests: { gpu: "1" } } }),
  zeroTimeout: withSettings({ timeoutMinutes: 0 }),
  negativePrice: withSettings({ prices: { [SETTINGS.model]: { ...PRICE, inputPerMillion: -1 } } }),
};
