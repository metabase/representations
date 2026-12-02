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
