import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { globSync } from "glob";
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
      ["actions", ["actions"], "broken.yaml"],
    ])("validates %s", (_, dirs, file) => {
      mkdirSync(join(workdir, ...dirs), { recursive: true });
      writeFileSync(join(workdir, ...dirs, file), "name: Broken\n");

      const { failed, results } = validateSchema({ folder: workdir });
      expect(failed).toBe(1);
      expect(results[0].file).toBe(join(...dirs, file));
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
      const httpExample = (file: string): Record<string, unknown> =>
        yaml.load(
          readFileSync(join(EXAMPLES, "actions", file), "utf8"),
        ) as Record<string, unknown>; // Example actions are YAML maps.

      const validateAction = (action: Record<string, unknown>) => {
        mkdirSync(join(workdir, "actions"), { recursive: true });
        writeFileSync(
          join(workdir, "actions", "action.yaml"),
          yaml.dump(action),
        );
        return validateSchema({ folder: workdir });
      };

      const without = (action: Record<string, unknown>, key: string) => {
        const { [key]: _removed, ...rest } = action;
        return rest;
      };

      it.each(
        globSync("*.yaml", { cwd: join(EXAMPLES, "actions") }).map((file) => [
          file,
        ]),
      )("accepts the example %s", (file) => {
        expect(validateAction(httpExample(file)).failed).toBe(0);
      });

      it.each([
        ["a null collection", { collection_id: null }],
        ["a creator", { creator_id: "admin@example.com" }],
        ["empty top-level parameters", { parameters: [] }],
      ])("accepts an http_action with %s", (_, extra) => {
        expect(
          validateAction({ ...httpExample("request_discount.yaml"), ...extra })
            .failed,
        ).toBe(0);
      });

      const withResponse = (response: Record<string, unknown>) => {
        const action = httpExample("request_discount.yaml");
        return {
          ...action,
          http_action: {
            ...(action.http_action as Record<string, unknown>),
            response,
          },
        };
      };

      const withRequest = (request: Record<string, unknown>, response = {}) => {
        const action = httpExample("whoami.yaml");
        return {
          ...action,
          http_action: {
            ...(action.http_action as Record<string, unknown>),
            request,
            response,
          },
        };
      };

      const graphql = (body: Record<string, unknown>) =>
        withRequest({
          method: "POST",
          url: "http://x",
          body: { type: "graphql", ...body },
        });

      const withProviderCache = (cache: unknown) => ({
        ...httpExample("post_to_slack.yaml"),
        http_action_provider: { template: "slack/post_message", cache },
      });

      function invalidResponseAndBodyCases(): [string, Record<string, any>][] {
        return [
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
          ["cache: false on an http_action", withResponse({ cache: false })],
          ...["PUT", "PATCH", "DELETE"].map(
            (method): [string, Record<string, any>] => [
              `a cache on ${method}`,
              withRequest(
                { method, url: "http://x" },
                { cache: { ttl_seconds: 60 } },
              ),
            ],
          ),
          ["cache: true on a template", withProviderCache(true)],
          [
            "a template cache over an hour",
            withProviderCache({ ttl_seconds: 3601 }),
          ],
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
          ["a graphql body with an empty query", graphql({ query: "" })],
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
            "graphql variables that are a string",
            graphql({ query: "{ a }", variables: "x" }),
          ],
          [
            "a GET with a graphql body",
            withRequest({
              method: "GET",
              url: "http://x",
              body: { type: "graphql", query: "{ a }" },
            }),
          ],
          [
            "a GET with a json body",
            withRequest({
              method: "GET",
              url: "http://x",
              body: { type: "json", content: {} },
            }),
          ],
        ];
      }

      it.each([
        ["a cache", withResponse({ cache: { ttl_seconds: 3600 } })],
        ["the lowest cache", withResponse({ cache: { ttl_seconds: 1 } })],
        [
          "a cache on a POST",
          withRequest(
            { method: "POST", url: "http://x" },
            { cache: { ttl_seconds: 60 } },
          ),
        ],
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
          withRequest({
            method: "GET",
            url: "http://x",
            body: { type: "none" },
          }),
        ],
        [
          "a list parameter with limits and an array default",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                {
                  slug: "a",
                  type: "list",
                  items: { type: "integer", min: 1, max: 9 },
                  min_items: 0,
                  max_items: 1000,
                  default: [1, 2],
                },
                {
                  slug: "b",
                  type: "list",
                  items: { type: "enum", values: ["x"] },
                },
                {
                  slug: "c",
                  type: "list",
                  items: { type: "string", max_length: 5 },
                },
                { slug: "d", type: "list", items: { type: "datetime" } },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a template list override",
          {
            ...httpExample("post_to_slack.yaml"),
            http_action_provider: {
              template: "slack/post_message",
              parameters: {
                ids: {
                  min_items: 1,
                  max_items: 5,
                  items: { max_length: 3, min: 1, max: 2, values: ["a"] },
                  default: ["a"],
                },
              },
            },
          },
        ],
        ["a template with cache: false", withProviderCache(false)],
        [
          "a template with a lower cache",
          withProviderCache({ ttl_seconds: 30 }),
        ],
      ])("accepts an http action with %s", (_, action) => {
        expect(validateAction(action).failed).toBe(0);
      });

      it.each([
        [
          "the removed http type",
          { ...httpExample("request_discount.yaml"), type: "http" },
        ],
        [
          "a collection",
          {
            ...httpExample("request_discount.yaml"),
            collection_id: "cOlQuErIeS0ExAmPlE2x1",
          },
        ],
        [
          "top-level parameters",
          {
            ...httpExample("request_discount.yaml"),
            parameters: [{ id: "deal_id", type: "number/=" }],
          },
        ],
        [
          "a template action without its http_action_provider key",
          without(httpExample("post_to_slack.yaml"), "http_action_provider"),
        ],
        [
          "an http_action without its http_action key",
          without(httpExample("request_discount.yaml"), "http_action"),
        ],
        [
          "a request without a url",
          {
            ...httpExample("whoami.yaml"),
            http_action: { request: { method: "GET" } },
          },
        ],
        [
          "an unknown method",
          {
            ...httpExample("whoami.yaml"),
            http_action: { request: { method: "TRACE", url: "http://x" } },
          },
        ],
        [
          "a parameter of an unknown type",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [{ slug: "a", type: "uuid" }],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "an enum parameter without values",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [{ slug: "a", type: "enum" }],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list parameter without items",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [{ slug: "a", type: "list" }],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list of booleans",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                { slug: "a", type: "list", items: { type: "boolean" } },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list of lists",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                {
                  slug: "a",
                  type: "list",
                  items: { type: "list", items: { type: "string" } },
                },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list of enums without values",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                { slug: "a", type: "list", items: { type: "enum" } },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list item with a default",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                {
                  slug: "a",
                  type: "list",
                  items: { type: "string", default: "x" },
                },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list with max_items over 1000",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                {
                  slug: "a",
                  type: "list",
                  items: { type: "string" },
                  max_items: 1001,
                },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list with a negative min_items",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                {
                  slug: "a",
                  type: "list",
                  items: { type: "string" },
                  min_items: -1,
                },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list with a scalar default",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                {
                  slug: "a",
                  type: "list",
                  items: { type: "string" },
                  default: "x",
                },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "max_items on a string parameter",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [{ slug: "a", type: "string", max_items: 3 }],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a string list item with a numeric limit",
          {
            ...httpExample("whoami.yaml"),
            http_action: {
              parameters: [
                { slug: "a", type: "list", items: { type: "string", min: 1 } },
              ],
              request: { method: "GET", url: "http://x" },
            },
          },
        ],
        [
          "a list config entry in a template action",
          {
            ...httpExample("post_to_slack.yaml"),
            http_action_provider: {
              template: "slack/post_message",
              config: { ids: ["a"] },
            },
          },
        ],
        [
          "a list override items with a type",
          {
            ...httpExample("post_to_slack.yaml"),
            http_action_provider: {
              template: "slack/post_message",
              parameters: { ids: { items: { type: "string" } } },
            },
          },
        ],
        [
          "a template that isn't provider/template",
          {
            ...httpExample("post_to_slack.yaml"),
            http_action_provider: { template: "post_message" },
          },
        ],
        [
          "a timeout over 30 seconds",
          {
            ...httpExample("post_to_slack.yaml"),
            http_action_provider: {
              template: "slack/post_message",
              timeout_ms: 30001,
            },
          },
        ],
        ...invalidResponseAndBodyCases(),
      ])("rejects an action with %s", (_, action) => {
        expect(validateAction(action).failed).toBe(1);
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
