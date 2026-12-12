import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "fs";
import yaml from "js-yaml";
import { tmpdir } from "os";
import { join, resolve } from "path";

import { validateSchema } from "./validate-schema.js";

const EXAMPLES = resolve(import.meta.dirname, "..", "examples", "v1");

describe("validateSchema", () => {
  it("validates all bundled example files", () => {
    const { results, passed, failed } = validateSchema({ folder: EXAMPLES });
    expect(results.length).toBeGreaterThan(0);
    expect(failed).toBe(0);
    expect(passed).toBe(results.length);
  });

  describe("with an ad-hoc folder", () => {
    let workdir: string;

    beforeEach(() => {
      workdir = mkdtempSync(join(tmpdir(), "representations-validate-"));
    });

    afterEach(() => {
      rmSync(workdir, { recursive: true, force: true });
    });

    it("returns zero results when no YAML files are present", () => {
      const { results, passed, failed } = validateSchema({ folder: workdir });
      expect(results).toEqual([]);
      expect(passed).toBe(0);
      expect(failed).toBe(0);
    });

    it("fails files missing serdes/meta", () => {
      mkdirSync(join(workdir, "collections", "main"), { recursive: true });
      writeFileSync(
        join(workdir, "collections", "main", "broken.yaml"),
        "name: Broken\n",
      );

      const { passed, failed, results } = validateSchema({ folder: workdir });
      expect(passed).toBe(0);
      expect(failed).toBe(1);
      expect(results[0].status).toBe("fail");
      if (results[0].status === "fail") {
        expect(results[0].errors[0].message).toMatch(/serdes\/meta/);
      }
    });

    it.each([
      [
        "a data app's collection",
        ["collections", "data_apps", "data_app__shop"],
        "broken.yaml",
      ],
      ["a data app's manifest", ["data_apps", "shop"], "data_app.yaml"],
      [
        "a custom viz plugin's entity",
        ["custom_viz_plugins", "thumbs"],
        "custom_viz_plugin.yaml",
      ],
      ["actions", ["actions"], "broken.yaml"],
    ])("validates %s", (_, dirs, file) => {
      mkdirSync(join(workdir, ...dirs), { recursive: true });
      writeFileSync(join(workdir, ...dirs, file), "name: Broken\n");

      const { failed, results } = validateSchema({ folder: workdir });
      expect(failed).toBe(1);
      expect(results[0].file).toBe(join(...dirs, file));
    });

    describe("custom viz plugins", () => {
      const PLUGIN = join("custom_viz_plugins", "thumbs");
      const ENTITY = join(PLUGIN, "custom_viz_plugin.yaml");
      const MANIFEST = join(PLUGIN, "metabase-plugin.json");

      // The thumbs example, copied whole so the manifest comes along.
      beforeEach(() => {
        cpSync(join(EXAMPLES, PLUGIN), join(workdir, PLUGIN), {
          recursive: true,
        });
      });

      const messages = () => {
        const { results } = validateSchema({ folder: workdir });
        const [result] = results;
        return result.status === "fail"
          ? result.errors.map((e) => e.message)
          : [];
      };

      const warnings = () => {
        const [result] = validateSchema({ folder: workdir }).results;
        return result.warnings.map((w) => w.message);
      };

      const moveTo = (directory: string) =>
        renameSync(
          join(workdir, PLUGIN),
          join(workdir, "custom_viz_plugins", directory),
        );

      const FILES = [
        "dist/assets/icon.svg",
        "dist/index.js",
        "metabase-plugin.json",
      ];

      // Rewrites the plugin's entity; `files: null` leaves the list out.
      const writeEntity = ({
        files = FILES,
        identifier = "thumbs",
      }: { files?: string[] | null; identifier?: string } = {}) =>
        writeFileSync(
          join(workdir, ENTITY),
          yaml.dump({
            ...(files && { files }),
            identifier,
            "serdes/meta": [{ model: "CustomVizPlugin" }],
          }),
        );

      const renameIdentifier = (identifier: string) => {
        writeEntity({
          files: ["dist/index.js", "metabase-plugin.json"],
          identifier,
        });
        writeFileSync(
          join(workdir, MANIFEST),
          JSON.stringify({ name: identifier }),
        );
      };

      it("passes when the identifier and manifest agree", () => {
        const { passed, failed } = validateSchema({ folder: workdir });
        expect(passed).toBe(1);
        expect(failed).toBe(0);
      });

      it("passes without an entity_id, which a plugin doesn't have", () => {
        const entity = readFileSync(join(workdir, ENTITY), "utf8");
        expect(entity).not.toContain("entity_id");

        expect(messages()).toEqual([]);
      });

      it("fails when the entity doesn't list its files", () => {
        writeEntity({ files: null });

        expect(messages()).toEqual(["must have required property 'files'"]);
      });

      it.each([["dist/index.js"], ["metabase-plugin.json"]])(
        "fails when files doesn't list %s",
        (file) => {
          writeEntity({ files: FILES.filter((f) => f !== file) });

          expect(messages()).toEqual([`must list ${JSON.stringify(file)}`]);
        },
      );

      it("fails when files doesn't list the manifest's icon", () => {
        writeEntity({ files: ["dist/index.js", "metabase-plugin.json"] });

        expect(messages()).toEqual([
          'must list the manifest\'s icon "dist/assets/icon.svg"',
        ]);
      });

      it.each([
        ["an absolute path", "/etc/hosts"],
        ["a path out of the directory", "../thumbs/dist/index.js"],
        ["a .. segment inside the path", "dist/../dist/index.js"],
        ["a backslash", "dist\\index.js"],
        ["an empty segment", "dist//index.js"],
        ["a trailing slash", "dist/"],
        ["only a .", "."],
      ])("fails a listed file with %s, which Metabase refuses", (_, file) => {
        writeEntity({ files: [...FILES, file] });

        expect(messages()).toEqual([
          `${JSON.stringify(file)} is not a path inside the plugin's directory: Metabase refuses to import it`,
        ]);
      });

      it("accepts a listed file with a . segment, as Metabase does", () => {
        writeEntity({ files: [...FILES, "./dist/index.js"] });

        expect(messages()).toEqual([]);
      });

      it.each([["../icon.svg"], ["/icon.svg"], ["assets/../../icon.svg"]])(
        "doesn't require an icon at %s, which Metabase doesn't serve",
        (icon) => {
          writeFileSync(
            join(workdir, MANIFEST),
            JSON.stringify({ name: "thumbs", icon }),
          );
          writeEntity({ files: ["dist/index.js", "metabase-plugin.json"] });

          expect(messages()).toEqual([]);
        },
      );

      it("fails when a listed file is missing", () => {
        rmSync(join(workdir, PLUGIN, "dist", "assets", "icon.svg"));

        expect(messages()).toEqual([
          '"dist/assets/icon.svg" is missing beside the entity',
        ]);
      });

      it("passes without warnings when the directory is the slugified identifier", () => {
        expect(warnings()).toEqual([]);
      });

      it("passes whatever the directory is called, warning when it isn't the slug", () => {
        moveTo("Thumbs Up");

        const { passed, failed, warned } = validateSchema({ folder: workdir });
        expect([passed, failed, warned]).toEqual([1, 0, 1]);
        expect(warnings()).toEqual([
          'directory "Thumbs Up" is not the slugified identifier "thumbs": an export moves the plugin\'s YAML and bundle there and leaves other files behind',
        ]);
      });

      it.each([
        ["thumbs-up", "thumbs_up"],
        ["Thumbs Up", "thumbs_up"],
        ["Thumbs.Up", "thumbs.up"],
      ])("accepts %s in a directory named %s", (identifier, directory) => {
        renameIdentifier(identifier);
        moveTo(directory);

        expect(messages()).toEqual([]);
        expect(warnings()).toEqual([]);
      });

      it("accepts the suffix an export adds when slugs coincide", () => {
        moveTo("thumbs_2");

        expect(warnings()).toEqual([]);
      });

      it.each([["thumbs-up"], ["thumbs_x"], ["thumbs_"], ["thumbsup"]])(
        "warns about a directory named %s",
        (directory) => {
          moveTo(directory);

          expect(warnings()).toHaveLength(1);
        },
      );

      it("fails when the manifest's name differs", () => {
        writeFileSync(join(workdir, MANIFEST), '{ "name": "thumbs-up" }\n');

        expect(messages()).toEqual([
          'must equal the manifest\'s name "thumbs-up"',
        ]);
      });

      it("fails when the manifest has no name", () => {
        writeFileSync(join(workdir, MANIFEST), '{ "icon": "icon.svg" }\n');

        expect(messages()).toEqual(["metabase-plugin.json has no name"]);
      });

      it("fails when the manifest's icon is not an SVG file", () => {
        writeFileSync(
          join(workdir, MANIFEST),
          '{ "name": "thumbs", "icon": "icon.png" }\n',
        );

        expect(messages()).toEqual([
          'manifest icon "icon.png" must be an SVG file',
        ]);
      });

      it("accepts an SVG icon whatever the case of its extension", () => {
        renameSync(
          join(workdir, PLUGIN, "dist", "assets", "icon.svg"),
          join(workdir, PLUGIN, "dist", "assets", "Icon.SVG"),
        );
        writeEntity({
          files: [
            "dist/assets/Icon.SVG",
            "dist/index.js",
            "metabase-plugin.json",
          ],
        });
        writeFileSync(
          join(workdir, MANIFEST),
          '{ "name": "thumbs", "icon": "./Icon.SVG" }\n',
        );

        expect(messages()).toEqual([]);
      });

      it("fails when the bundle is missing", () => {
        rmSync(join(workdir, PLUGIN, "dist", "index.js"));

        expect(messages()).toEqual([
          '"dist/index.js" is missing beside the entity',
        ]);
      });

      it("fails when the manifest is missing", () => {
        rmSync(join(workdir, MANIFEST));

        expect(messages()).toEqual([
          '"metabase-plugin.json" is missing beside the entity',
        ]);
      });

      it("fails when the manifest isn't JSON", () => {
        writeFileSync(join(workdir, MANIFEST), "name: thumbs\n");

        expect(messages()).toEqual([
          expect.stringMatching(/^invalid metabase-plugin\.json: /),
        ]);
      });

      it("reports schema errors and identifier errors together", () => {
        writeEntity({ files: null, identifier: "thumbs-up" });
        writeFileSync(join(workdir, MANIFEST), '{ "name": "thumbs-down" }\n');

        expect(messages()).toEqual([
          "must have required property 'files'",
          'must equal the manifest\'s name "thumbs-down"',
        ]);
      });
    });

    describe("actions", () => {
      const example = (file: string): Record<string, unknown> =>
        yaml.load(
          readFileSync(
            file === "apply_discount.yaml"
              ? join(EXAMPLES, "collections", "data_actions", file)
              : join(EXAMPLES, "collections", "main", "queries", file),
            "utf8",
          ),
        ) as Record<string, unknown>; // Example actions are YAML maps.

      const validateAction = (action: Record<string, unknown>) => {
        mkdirSync(join(workdir, "actions"), { recursive: true });
        writeFileSync(
          join(workdir, "actions", "action.yaml"),
          yaml.dump(action),
        );
        return validateSchema({ folder: workdir });
      };

      it.each([
        ["an unknown type", { ...example("create_order.yaml"), type: "magic" }],
        [
          "the removed http type",
          { ...example("apply_discount.yaml"), type: "http" },
        ],
        [
          "an implicit type but no model",
          (({ model_id: _modelId, ...action }) => action)(
            example("create_order.yaml"),
          ),
        ],
        [
          "an unknown implicit kind",
          {
            ...example("create_order.yaml"),
            implicit: [{ kind: "row/upsert" }],
          },
        ],
        [
          "a query action without its query",
          { ...example("apply_discount.yaml"), query: [] },
        ],
        [
          "a query action with an HTTP action's definition",
          {
            ...example("apply_discount.yaml"),
            http_action: {
              service: "cRmSeRvIcE0ExAmPlE0x1",
              request: { method: "GET" },
            },
          },
        ],
      ])("rejects an action with %s", (_, action) => {
        expect(validateAction(action).failed).toBe(1);
      });

      it.each([
        ["a query action without a model", example("apply_discount.yaml")],
        [
          "a query action with a null model",
          { ...example("apply_discount.yaml"), model_id: null },
        ],
        [
          "a query action still on a model",
          {
            ...example("apply_discount.yaml"),
            model_id: "4eroqa4ZYl4WkNjP8XTvu",
          },
        ],
      ])("accepts %s", (_, action) => {
        expect(validateAction(action).failed).toBe(0);
      });
    });

    describe("HTTP actions", () => {
      type Action = Record<string, unknown>;

      const CRM = "cRmSeRvIcE0ExAmPlE0x1";

      const APP_COLLECTION = [
        "collections",
        "data_apps",
        "data_app__order_desk",
      ];

      const example = (file: string): Action =>
        yaml.load(
          readFileSync(join(EXAMPLES, ...APP_COLLECTION, file), "utf8"),
        ) as Action; // Example actions are YAML maps.

      const validateAction = (action: Action) => {
        mkdirSync(join(workdir, ...APP_COLLECTION), { recursive: true });
        writeFileSync(
          join(workdir, ...APP_COLLECTION, "action.yaml"),
          yaml.dump(action),
        );
        return validateSchema({ folder: workdir });
      };

      const without = (action: Action, key: string): Action => {
        const { [key]: _removed, ...rest } = action;
        return rest;
      };

      const withKeys = (keys: Action): Action => ({
        ...example("requestdiscount.yaml"),
        ...keys,
      });

      const withDefinition = (definition: Action): Action => {
        const action = example("requestdiscount.yaml");
        return {
          ...action,
          http_action: { ...(action.http_action as Action), ...definition },
        };
      };

      const withResponse = (response: Action): Action =>
        withDefinition({ response });

      const withRequest = (request: Action, response = {}): Action => {
        const action = example("whoami.yaml");
        return {
          ...action,
          http_action: { ...(action.http_action as Action), request, response },
        };
      };

      const withParameters = (parameters: Action[]): Action => ({
        ...example("whoami.yaml"),
        http_action: { service: CRM, parameters, request: { method: "GET" } },
      });

      const graphql = (body: Action) =>
        withRequest({ method: "POST", body: { type: "graphql", ...body } });

      it.each([
        ["a creator", withKeys({ creator_id: "admin@example.com" })],
        [
          "the keys it has no use for, null",
          withKeys({
            model_id: null,
            public_uuid: null,
            parameter_mappings: null,
            visualization_settings: null,
          }),
        ],
        ["no path", withRequest({ method: "GET" })],
        ["an empty path", withRequest({ method: "GET", path: "" })],
        [
          "a path with placeholders",
          withRequest({ method: "GET", path: "/deals/{{params.id}}/@x" }),
        ],
        ["its own timeout", withRequest({ method: "GET", timeout_ms: 30000 })],
        [
          "a hidden parameter with a default",
          withParameters([
            { slug: "a", type: "string", hidden: true, default: "x" },
          ]),
        ],
        [
          "each kind of response path",
          withResponse({
            error_message: "errors[0]['detail.text']",
            failure_when: [{ path: "[0].ok" }],
            result: { a: { type: "json", path: "data['x.y'][2].z_1" } },
          }),
        ],
        ["a cache", withResponse({ cache: { ttl_seconds: 3600 } })],
        ["the lowest cache", withResponse({ cache: { ttl_seconds: 1 } })],
        ["cache: false", withResponse({ cache: false })],
        [
          "a cache on a POST",
          withRequest({ method: "POST" }, { cache: { ttl_seconds: 60 } }),
        ],
        ...["PUT", "PATCH", "DELETE"].map((method): [string, Action] => [
          `cache: false on ${method}`,
          withRequest({ method }, { cache: false }),
        ]),
        ["an empty failure_when", withResponse({ failure_when: [] })],
        [
          "every kind of failure condition",
          withResponse({
            failure_when: [
              { path: "errors" },
              { path: "ok", equals: false },
              { path: "data", equals: { a: [1, "b", null] } },
              { path: "data.x", equals: 0 },
              { path: "data.projects", absent: true },
            ],
          }),
        ],
        ["a graphql body", graphql({ query: "{ a }" })],
        [
          "a graphql body with variables",
          graphql({ query: "{ a }", variables: { n: "{{params.n}}" } }),
        ],
        [
          "a graphql query with braces and escapes as text",
          graphql({ query: "{ a(b: [[1]]) { c }}} \\{{x}}" }),
        ],
        [
          "a GET with a none body",
          withRequest({ method: "GET", body: { type: "none" } }),
        ],
        [
          "list parameters with limits and an array default",
          withParameters([
            {
              slug: "a",
              type: "list",
              items: { type: "integer", min: 1, max: 9 },
              min_items: 0,
              max_items: 1000,
              default: [1, 2],
            },
            { slug: "b", type: "list", items: { type: "enum", values: ["x"] } },
            {
              slug: "c",
              type: "list",
              items: { type: "string", max_length: 5 },
            },
            { slug: "d", type: "list", items: { type: "datetime" } },
          ]),
        ],
      ])("accepts an HTTP action with %s", (_, action) => {
        expect(validateAction(action).failed).toBe(0);
      });

      it.each([
        [
          "top-level parameters",
          withKeys({ parameters: [{ id: "deal_id", type: "number/=" }] }),
        ],
        ["empty top-level parameters", withKeys({ parameters: [] })],
        ["empty parameter_mappings", withKeys({ parameter_mappings: [] })],
        ["visualization_settings", withKeys({ visualization_settings: {} })],
        ["a query", withKeys({ query: [] })],
        ["an implicit definition", withKeys({ implicit: [] })],
        [
          "no collection",
          without(example("requestdiscount.yaml"), "collection_id"),
        ],
        ["a null collection", withKeys({ collection_id: null })],
        ["a model", withKeys({ model_id: "4eroqa4ZYl4WkNjP8XTvu" })],
        [
          "a public link",
          withKeys({ public_uuid: "1d4e9fdf-49ae-4fbe-ae27-05e7c6a5cfe8" }),
        ],
        ["a name with a space", withKeys({ name: "Request discount" })],
        ["a name that starts with a digit", withKeys({ name: "2fast" })],
        [
          "no service",
          (() => {
            const action = example("requestdiscount.yaml");
            return {
              ...action,
              http_action: without(action.http_action as Action, "service"),
            };
          })(),
        ],
        [
          "a service that isn't an entity id",
          withDefinition({ service: "crm" }),
        ],
        ["secrets of its own", withDefinition({ secrets: ["crm_api_token"] })],
        [
          "variables of its own",
          withDefinition({ variables: ["crm_base_url"] }),
        ],
        [
          "a url, which its service has",
          withRequest({ method: "GET", url: "https://x.example" }),
        ],
        [
          "the identity, which only its service sets",
          withRequest({ method: "GET", sign_identity: false }),
        ],
        ["a path without a slash", withRequest({ method: "GET", path: "x" })],
        [
          "a path that names another host",
          withRequest({ method: "GET", path: "//evil.example/x" }),
        ],
        ["a path with a query", withRequest({ method: "GET", path: "/x?a=1" })],
        [
          "a path with a fragment",
          withRequest({ method: "GET", path: "/x#a" }),
        ],
        [
          "a hidden parameter without a default",
          withParameters([{ slug: "a", type: "string", hidden: true }]),
        ],
        [
          "a header name that isn't an HTTP token",
          withRequest({ method: "GET", headers: { "X A": "a" } }),
        ],
        [
          "a header value with a line break",
          withRequest({ method: "GET", headers: { "X-A": "a\r\nX-B: b" } }),
        ],
        [
          "a list default with a boolean item",
          withParameters([
            {
              slug: "a",
              type: "list",
              items: { type: "string" },
              default: [true],
            },
          ]),
        ],
        [
          "a response path with a dotted index",
          withResponse({ error_message: "errors.0.message" }),
        ],
        [
          "a response path with a wildcard",
          withResponse({ result: { a: { type: "json", path: "a[*]" } } }),
        ],
        [
          "a response path that starts with a dot",
          withResponse({ failure_when: [{ path: ".ok" }] }),
        ],
        [
          "an http_action without its http_action key",
          without(example("requestdiscount.yaml"), "http_action"),
        ],
        [
          "the removed http_action_provider type",
          {
            ...without(example("posttoslack.yaml"), "http_action"),
            type: "http_action_provider",
            http_action_provider: { template: "slack/post_message" },
          },
        ],
        ["no method", withRequest({ path: "/x" })],
        ["an unknown method", withRequest({ method: "TRACE" })],
        [
          "a parameter of an unknown type",
          withParameters([{ slug: "a", type: "uuid" }]),
        ],
        [
          "an enum parameter without values",
          withParameters([{ slug: "a", type: "enum" }]),
        ],
        [
          "a list parameter without items",
          withParameters([{ slug: "a", type: "list" }]),
        ],
        [
          "a list of booleans",
          withParameters([
            { slug: "a", type: "list", items: { type: "boolean" } },
          ]),
        ],
        [
          "a list of lists",
          withParameters([
            {
              slug: "a",
              type: "list",
              items: { type: "list", items: { type: "string" } },
            },
          ]),
        ],
        [
          "a list of enums without values",
          withParameters([
            { slug: "a", type: "list", items: { type: "enum" } },
          ]),
        ],
        [
          "a list item with a default",
          withParameters([
            {
              slug: "a",
              type: "list",
              items: { type: "string", default: "x" },
            },
          ]),
        ],
        [
          "a list with max_items over 1000",
          withParameters([
            {
              slug: "a",
              type: "list",
              items: { type: "string" },
              max_items: 1001,
            },
          ]),
        ],
        [
          "a list with a negative min_items",
          withParameters([
            {
              slug: "a",
              type: "list",
              items: { type: "string" },
              min_items: -1,
            },
          ]),
        ],
        [
          "a list with a scalar default",
          withParameters([
            {
              slug: "a",
              type: "list",
              items: { type: "string" },
              default: "x",
            },
          ]),
        ],
        [
          "max_items on a string parameter",
          withParameters([{ slug: "a", type: "string", max_items: 3 }]),
        ],
        [
          "a string list item with a numeric limit",
          withParameters([
            { slug: "a", type: "list", items: { type: "string", min: 1 } },
          ]),
        ],
        [
          "a timeout over 30 seconds",
          withRequest({ method: "GET", timeout_ms: 30001 }),
        ],
        ["a ttl_seconds of 0", withResponse({ cache: { ttl_seconds: 0 } })],
        [
          "a ttl_seconds of 3601",
          withResponse({ cache: { ttl_seconds: 3601 } }),
        ],
        [
          "a string ttl_seconds",
          withResponse({ cache: { ttl_seconds: "300" } }),
        ],
        [
          "another key in cache",
          withResponse({ cache: { ttl_seconds: 60, stale: true } }),
        ],
        ["an empty cache", withResponse({ cache: {} })],
        ["cache: true", withResponse({ cache: true })],
        ...["PUT", "PATCH", "DELETE"].map((method): [string, Action] => [
          `a cache on ${method}`,
          withRequest({ method }, { cache: { ttl_seconds: 60 } }),
        ]),
        [
          "a failure_when that isn't a list",
          withResponse({ failure_when: { path: "ok" } }),
        ],
        [
          "a failure_when path that isn't a string",
          withResponse({ failure_when: [{ path: 1 }] }),
        ],
        [
          "a failure_when path that is empty",
          withResponse({ failure_when: [{ path: "" }] }),
        ],
        [
          "a failure_when without a path",
          withResponse({ failure_when: [{ equals: false }] }),
        ],
        [
          "another key in a failure_when entry",
          withResponse({ failure_when: [{ path: "ok", not: true }] }),
        ],
        [
          "failure_when equals null",
          withResponse({ failure_when: [{ path: "ok", equals: null }] }),
        ],
        [
          "failure_when absent false",
          withResponse({ failure_when: [{ path: "ok", absent: false }] }),
        ],
        [
          "failure_when with equals and absent",
          withResponse({
            failure_when: [{ path: "ok", equals: 1, absent: true }],
          }),
        ],
        ["a graphql body without a query", graphql({})],
        ["a graphql body with a blank query", graphql({ query: "  " })],
        [
          "a graphql body with a non-string query",
          graphql({ query: { a: 1 } }),
        ],
        [
          "a graphql body with content",
          graphql({ query: "{ a }", content: "x" }),
        ],
        [
          "graphql variables that aren't an object",
          graphql({ query: "{ a }", variables: [1] }),
        ],
        [
          "a GET with a graphql body",
          withRequest({
            method: "GET",
            body: { type: "graphql", query: "{ a }" },
          }),
        ],
        [
          "a GET with a json body",
          withRequest({ method: "GET", body: { type: "json", content: {} } }),
        ],
      ])("rejects an HTTP action with %s", (_, action) => {
        expect(validateAction(action).failed).toBe(1);
      });
    });

    describe("services", () => {
      type Service = Record<string, unknown>;

      const example = (): Service =>
        yaml.load(
          readFileSync(join(EXAMPLES, "services", "crm.yaml"), "utf8"),
        ) as Service; // The example service is a YAML map.

      const validateService = (service: Service) => {
        mkdirSync(join(workdir, "services"), { recursive: true });
        writeFileSync(
          join(workdir, "services", "service.yaml"),
          yaml.dump(service),
        );
        return validateSchema({ folder: workdir });
      };

      const withRequest = (request: Service): Service => ({
        ...example(),
        request,
      });

      it("validates a service file as an HttpService", () => {
        expect(validateService(example()).results).toEqual([
          {
            file: "services/service.yaml",
            model: "HttpService",
            status: "ok",
            warnings: [],
          },
        ]);
      });

      it.each([
        [
          "only a name, an entity id and a URL",
          {
            name: "Echo",
            entity_id: "eChOsErViCe0ExAmPlE01",
            request: { url: "https://echo.example" },
            "serdes/meta": [{ model: "HttpService" }],
          },
        ],
        [
          "null details",
          {
            ...example(),
            description: null,
            secrets: null,
            variables: null,
            response: null,
          },
        ],
        [
          "a secret without origins and a variable without a default",
          {
            ...example(),
            secrets: [{ name: "a" }],
            variables: [{ name: "b" }],
          },
        ],
        [
          "every key of a response",
          {
            ...example(),
            response: {
              success_status: [200, 201],
              error_message: "errors[0].message",
              failure_when: [{ path: "errors" }],
              result: {
                id: "string",
                name: { path: "data.name", type: "string" },
              },
              cache: { ttl_seconds: 300 },
            },
          },
        ],
        [
          "headers, a timeout and the identity",
          withRequest({
            url: "{{variables.crm_base_url}}/api",
            headers: { "X-Key": "{{secrets.crm_api_token}}" },
            timeout_ms: 5000,
            sign_identity: true,
          }),
        ],
      ])("accepts a service with %s", (_, service) => {
        expect(validateService(service).failed).toBe(0);
      });

      it.each([
        ["an unknown key", { ...example(), parameters: [] }],
        ["no name", (({ name: _name, ...service }) => service)(example())],
        ["an empty name", { ...example(), name: "" }],
        [
          "no request",
          (({ request: _request, ...service }) => service)(example()),
        ],
        ["a request without a url", withRequest({ headers: {} })],
        ["a blank url", withRequest({ url: " " })],
        ["a url with a query", withRequest({ url: "https://x.example/?a=1" })],
        ["a url with a fragment", withRequest({ url: "https://x.example/#a" })],
        ["a method", withRequest({ url: "https://x.example", method: "GET" })],
        ["a path", withRequest({ url: "https://x.example", path: "/x" })],
        [
          "a query",
          withRequest({ url: "https://x.example", query: { a: "b" } }),
        ],
        [
          "a body",
          withRequest({ url: "https://x.example", body: { type: "none" } }),
        ],
        [
          "a header value with a line break",
          withRequest({ url: "https://x.example", headers: { "X-A": "a\nb" } }),
        ],
        [
          "a secrets entry without a name",
          { ...example(), secrets: [{ description: "A token" }] },
        ],
        [
          "a secrets entry with a slot",
          { ...example(), secrets: [{ name: "a", slot: "b" }] },
        ],
        [
          "a secret name that isn't an identifier",
          { ...example(), secrets: [{ name: "crm token" }] },
        ],
        [
          "a secret origin with a path",
          {
            ...example(),
            secrets: [{ name: "a", allowed_hosts: ["https://x.example/api"] }],
          },
        ],
        [
          "no secret origins",
          { ...example(), secrets: [{ name: "a", allowed_hosts: [] }] },
        ],
        [
          "a variable default that isn't text",
          { ...example(), variables: [{ name: "a", default: 1 }] },
        ],
        [
          "a variable with allowed origins",
          {
            ...example(),
            variables: [{ name: "a", allowed_hosts: ["https://x.example"] }],
          },
        ],
        ["cache: false", { ...example(), response: { cache: false } }],
        ["an unknown response key", { ...example(), response: { retries: 3 } }],
      ])("rejects a service with %s", (_, service) => {
        expect(validateService(service).failed).toBe(1);
      });
    });

    describe("transform tests", () => {
      const example = yaml.load(
        readFileSync(
          join(
            EXAMPLES,
            "collections",
            "transforms",
            "native_transform",
            "product_revenue_report__category_totals.yaml",
          ),
          "utf8",
        ),
      ) as Record<string, any>; // The example transform test is a YAML map.

      const validateTransformTest = (transformTest: Record<string, any>) => {
        mkdirSync(join(workdir, "collections", "transforms"), {
          recursive: true,
        });
        writeFileSync(
          join(workdir, "collections", "transforms", "test.yaml"),
          yaml.dump(transformTest),
        );
        return validateSchema({ folder: workdir });
      };

      const [rowsInput, sqlInput] = example.inputs;
      const [equals, empty] = example.expectations;

      it("accepts the example", () => {
        expect(validateTransformTest(example).failed).toBe(0);
      });

      it.each([
        [
          "no transform",
          (({ transform_id: _transformId, ...test }) => test)(example),
        ],
        [
          "an unknown input format",
          { ...example, inputs: [{ ...sqlInput, format: "csv" }] },
        ],
        [
          "a rows input without columns",
          {
            ...example,
            inputs: [(({ columns: _columns, ...input }) => input)(rowsInput)],
          },
        ],
        [
          "a sql input with rows",
          { ...example, inputs: [{ ...sqlInput, rows: [] }] },
        ],
        [
          "a column without a cast type",
          {
            ...example,
            inputs: [{ ...rowsInput, columns: [{ name: "ID" }] }],
          },
        ],
        [
          "a table with an unknown key",
          {
            ...example,
            inputs: [{ ...sqlInput, table: { name: "ORDERS", db: "x" } }],
          },
        ],
        [
          "an unknown expectation type",
          { ...example, expectations: [{ ...empty, type: "contains" }] },
        ],
        [
          "an empty expectation with a format",
          { ...example, expectations: [{ ...empty, format: "sql" }] },
        ],
        [
          "an equals expectation without a format",
          {
            ...example,
            expectations: [(({ format: _format, ...e }) => e)(equals)],
          },
        ],
        [
          "an expectation without a name",
          {
            ...example,
            expectations: [(({ name: _name, ...e }) => e)(empty)],
          },
        ],
      ])("rejects a transform test with %s", (_, transformTest) => {
        expect(validateTransformTest(transformTest).failed).toBe(1);
      });

      it("accepts an equals expectation over a SQL query", () => {
        expect(
          validateTransformTest({
            ...example,
            expectations: [
              {
                type: "equals",
                name: "same as the query",
                format: "sql",
                sql: "SELECT 'Gadget' AS CATEGORY",
              },
            ],
          }).failed,
        ).toBe(0);
      });
    });

    describe("serdes/meta", () => {
      const collection = {
        name: "Reports",
        entity_id: "cOlRePorTs000ExAmPlx2",
      };

      it.each([
        ["only the model", [{ model: "Collection" }]],
        [
          "the full identity path of older exports",
          [
            {
              id: "cOlRePorTs000ExAmPlx2",
              label: "reports",
              model: "Collection",
            },
          ],
        ],
      ])("accepts %s", (_, serdesMeta) => {
        mkdirSync(join(workdir, "collections", "main"), { recursive: true });
        writeFileSync(
          join(workdir, "collections", "main", "reports.yaml"),
          yaml.dump({ ...collection, "serdes/meta": serdesMeta }),
        );

        expect(validateSchema({ folder: workdir }).failed).toBe(0);
      });

      it("rejects an entry without a model", () => {
        mkdirSync(join(workdir, "collections", "main"), { recursive: true });
        writeFileSync(
          join(workdir, "collections", "main", "reports.yaml"),
          yaml.dump({
            ...collection,
            "serdes/meta": [{ model: "Collection" }, { id: "x" }],
          }),
        );

        expect(validateSchema({ folder: workdir }).failed).toBe(1);
      });
    });

    describe("collection namespace", () => {
      const validateCollection = (namespace: string) => {
        mkdirSync(join(workdir, "collections", "main"), { recursive: true });
        writeFileSync(
          join(workdir, "collections", "main", "reports.yaml"),
          yaml.dump({
            name: "Reports",
            entity_id: "cOlRePorTs000ExAmPlx2",
            namespace,
            "serdes/meta": [{ model: "Collection" }],
          }),
        );
        return validateSchema({ folder: workdir });
      };

      it("accepts data-actions", () => {
        expect(validateCollection("data-actions").failed).toBe(0);
      });

      it("rejects an unknown namespace", () => {
        expect(validateCollection("data_actions").failed).toBe(1);
      });
    });

    it("fails files with an unknown model", () => {
      mkdirSync(join(workdir, "collections", "main"), { recursive: true });
      writeFileSync(
        join(workdir, "collections", "main", "unknown.yaml"),
        [
          "name: Unknown",
          "serdes/meta:",
          "- id: abc",
          "  model: NotARealModel",
          "",
        ].join("\n"),
      );

      const { failed, results } = validateSchema({ folder: workdir });
      expect(failed).toBe(1);
      if (results[0].status === "fail") {
        expect(results[0].errors[0].message).toMatch(/unknown model/);
      }
    });
  });
});
