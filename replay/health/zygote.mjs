// A process that has loaded what apps/api imports and waits for its environment; then it runs the real entry of apps/api, dist/index.js, as `node dist/index.js` would.
await Promise.all(["@floor/store", "../../apps/api/dist/deps.js", "../../apps/api/dist/start-floor.js", "../../apps/api/dist/config.js"].map((name) => import(name)));

process.once("message", async (environment) => {
  process.disconnect();
  Object.assign(process.env, environment);
  await import("../../apps/api/dist/index.js");
});
process.send("warm");
