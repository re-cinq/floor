import { describe, expect, it } from "vitest";
import { localAgentsSettingsFrom } from "./local-agents-settings.js";

const cwd = "/work";
const requiredEnv = {
  FLOOR_API_URL: "http://floor.test",
  FLOOR_CLUSTER_AGENT_TOKEN: "secret",
};

describe("localAgentsSettingsFrom", () => {
  it.each([
    { name: "FLOOR_API_URL", given: "unset", value: undefined },
    { name: "FLOOR_API_URL", given: "empty", value: "" },
    { name: "FLOOR_CLUSTER_AGENT_TOKEN", given: "unset", value: undefined },
    { name: "FLOOR_CLUSTER_AGENT_TOKEN", given: "empty", value: "" },
  ])("throws missing required environment variable $name when it is $given", ({ name, value }) => {
    const env = { ...requiredEnv, [name]: value };

    expect(() => localAgentsSettingsFrom(env, cwd)).toThrow(
      new Error(`missing required environment variable ${name}`),
    );
  });

  it('throws when FLOOR_LOCAL_AGENTS_PERMISSION is "yolo"', () => {
    const env = { ...requiredEnv, FLOOR_LOCAL_AGENTS_PERMISSION: "yolo" };

    expect(() => localAgentsSettingsFrom(env, cwd)).toThrow(
      new Error('FLOOR_LOCAL_AGENTS_PERMISSION must be acceptEdits or bypass, got "yolo"'),
    );
  });

  it('throws when FLOOR_LOCAL_AGENTS_GIT_AND_GH is "yes"', () => {
    const env = { ...requiredEnv, FLOOR_LOCAL_AGENTS_GIT_AND_GH: "yes" };

    expect(() => localAgentsSettingsFrom(env, cwd)).toThrow(
      new Error('FLOOR_LOCAL_AGENTS_GIT_AND_GH must be 1 or 0, got "yes"'),
    );
  });

  it.each([
    { given: "1", value: "1", gitAndGh: true },
    { given: "0", value: "0", gitAndGh: false },
    { given: "empty", value: "", gitAndGh: false },
    { given: "unset", value: undefined, gitAndGh: false },
  ])("returns gitAndGh $gitAndGh when FLOOR_LOCAL_AGENTS_GIT_AND_GH is $given", ({ value, gitAndGh }) => {
    const env = { ...requiredEnv, FLOOR_LOCAL_AGENTS_GIT_AND_GH: value };

    expect(localAgentsSettingsFrom(env, cwd).gitAndGh).toEqual(gitAndGh);
  });

  it.each(["nourl", "=/x", "https://github.com/acme/app="])(
    'throws when FLOOR_LOCAL_CHECKOUTS entry is "%s"',
    (entry) => {
      const env = { ...requiredEnv, FLOOR_LOCAL_CHECKOUTS: entry };

      expect(() => localAgentsSettingsFrom(env, cwd)).toThrow(
        new Error(`FLOOR_LOCAL_CHECKOUTS entry "${entry}" must be <repoUrl>=<folder>`),
      );
    },
  );

  it("returns defaults when only the two required variables are set", () => {
    expect(localAgentsSettingsFrom(requiredEnv, cwd)).toEqual({
      floorUrl: "http://floor.test",
      token: "secret",
      clusterId: "local",
      root: "/work/.floor-agents",
      permission: "acceptEdits",
      checkouts: {},
      gitAndGh: false,
    });
  });

  it("returns defaults when the four optional variables are empty", () => {
    const env = {
      ...requiredEnv,
      FLOOR_CLUSTER_ID: "",
      FLOOR_LOCAL_AGENTS_ROOT: "",
      FLOOR_LOCAL_AGENTS_PERMISSION: "",
      FLOOR_LOCAL_CHECKOUTS: "",
    };

    expect(localAgentsSettingsFrom(env, cwd)).toEqual({
      floorUrl: "http://floor.test",
      token: "secret",
      clusterId: "local",
      root: "/work/.floor-agents",
      permission: "acceptEdits",
      checkouts: {},
      gitAndGh: false,
    });
  });

  it("returns every setting when all variables are set", () => {
    const env = {
      ...requiredEnv,
      FLOOR_CLUSTER_ID: "laptop",
      FLOOR_LOCAL_AGENTS_ROOT: "agents",
      FLOOR_LOCAL_AGENTS_PERMISSION: "bypass",
      FLOOR_LOCAL_AGENTS_GIT_AND_GH: "1",
      FLOOR_LOCAL_CHECKOUTS:
        " https://github.com/acme/app=/srv/app , https://github.com/acme/lib=code/lib ,",
    };

    expect(localAgentsSettingsFrom(env, cwd)).toEqual({
      floorUrl: "http://floor.test",
      token: "secret",
      clusterId: "laptop",
      root: "/work/agents",
      permission: "bypass",
      checkouts: {
        "https://github.com/acme/app": "/srv/app",
        "https://github.com/acme/lib": "/work/code/lib",
      },
      gitAndGh: true,
    });
  });

  it("splits a checkouts entry at the first = when its folder holds =", () => {
    const env = { ...requiredEnv, FLOOR_LOCAL_CHECKOUTS: "https://github.com/acme/app=/srv/a=b" };

    expect(localAgentsSettingsFrom(env, cwd).checkouts).toEqual({ "https://github.com/acme/app": "/srv/a=b" });
  });
});
