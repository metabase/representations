import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { readFileSync } from "fs";
import { globSync } from "glob";
import yaml from "js-yaml";
import { createRequire } from "node:module";
import { resolve } from "path";
import {
  checkCustomVizPlugin,
  warnCustomVizPlugin,
} from "./custom-viz-plugin-checks.js";
import type { Check, ValidationError } from "./validation-types.js";

export type { ValidationError } from "./validation-types.js";

const addFormats: FormatsPlugin = createRequire(import.meta.url)("ajv-formats");

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");

const IMPORT_PATHS = [
  "actions/**/*.yaml",
  "channels/**/*.yaml",
  "collections/**/*.yaml",
  "custom_viz_plugins/*/custom_viz_plugin.yaml",
  "data_apps/*/data_app.yaml",
  "data_test_fixtures/**/*.yaml",
  "databases/**/segments/**/*.yaml",
  "databases/**/measures/**/*.yaml",
  "metabots/**/*.yaml",
  "python_libraries/**/*.yaml",
  "python-libraries/**/*.yaml",
  "test_suites/**/*.yaml",
  "transforms/**/*.yaml",
];

export type ValidateSchemaOptions = {
  folder: string;
};

// Warnings flag what Metabase imports but would not export as written; they
// never fail a file.
export type ValidationResult =
  | {
      file: string;
      model: string;
      status: "ok";
      warnings: ValidationError[];
    }
  | {
      file: string;
      model?: string;
      status: "fail";
      errors: ValidationError[];
      warnings: ValidationError[];
    };

export type ValidateSchemaResult = {
  results: ValidationResult[];
  passed: number;
  failed: number;
  warned: number;
};

// Keyed by model, like the validators.
const WARNINGS: Record<string, Check> = {
  CustomVizPlugin: warnCustomVizPlugin,
};

const CHECKS: Record<string, Check> = {
  CustomVizPlugin: checkCustomVizPlugin,
};

function extractModel(schema: any): string | null {
  const items = schema?.properties?.["serdes/meta"]?.items;
  const props = items?.properties ?? items?.items?.properties;
  return props?.model?.const ?? null;
}

function getModel(doc: any): string | null {
  const meta = doc?.["serdes/meta"];
  if (!Array.isArray(meta) || meta.length === 0) {
    return null;
  }
  return meta[meta.length - 1]?.model ?? null;
}

export function validateSchema({
  folder,
}: ValidateSchemaOptions): ValidateSchemaResult {
  const schemasDir = resolve(PACKAGE_ROOT, "core-spec/v1/schemas");

  const ajv = new Ajv2020({
    allErrors: true,
    strictTuples: false,
    allowUnionTypes: true,
  });
  addFormats(ajv);

  for (const file of globSync("common/*.yaml", { cwd: schemasDir })) {
    const raw = yaml.load(
      readFileSync(resolve(schemasDir, file), "utf8"),
    ) as any;
    const { $schema: _$schema, ...body } = raw;
    ajv.addSchema(body, file);
  }

  const schemas: Record<string, any> = {};
  for (const file of globSync("*.yaml", { cwd: schemasDir })) {
    const raw = yaml.load(
      readFileSync(resolve(schemasDir, file), "utf8"),
    ) as any;
    const { $schema: _$schema, ...body } = raw;
    const model = extractModel(raw);
    if (model) {
      schemas[model] = body;
    } else {
      ajv.addSchema(body, file);
    }
  }

  const validators: Record<string, ValidateFunction> = {};
  for (const [model, schema] of Object.entries(schemas)) {
    validators[model] = ajv.compile(schema);
  }

  const files = globSync(IMPORT_PATHS, { cwd: folder });

  if (files.length === 0) {
    return { results: [], passed: 0, failed: 0, warned: 0 };
  }

  const results: ValidationResult[] = [];

  for (const file of files.sort()) {
    const fullPath = resolve(folder, file);

    let doc: any;
    try {
      doc = yaml.load(readFileSync(fullPath, "utf8"));
    } catch (e: any) {
      results.push({
        file,
        status: "fail",
        errors: [{ path: "/", message: `invalid YAML: ${e.message}` }],
        warnings: [],
      });
      continue;
    }

    const model = getModel(doc);
    if (!model) {
      results.push({
        file,
        status: "fail",
        errors: [{ path: "/", message: "missing serdes/meta or model" }],
        warnings: [],
      });
      continue;
    }

    const validate = validators[model];
    if (!Object.hasOwn(validators, model)) {
      results.push({
        file,
        status: "fail",
        errors: [{ path: "/", message: `unknown model "${model}"` }],
        warnings: [],
      });
      continue;
    }

    const errors: ValidationError[] = validate(doc)
      ? []
      : (validate.errors ?? []).map((e) => ({
          path: e.instancePath || "/",
          message: e.message ?? "",
        }));
    errors.push(...(CHECKS[model]?.(doc, fullPath) ?? []));
    const warnings = WARNINGS[model]?.(doc, fullPath) ?? [];

    results.push(
      errors.length === 0
        ? { file, model, status: "ok", warnings }
        : { file, model, status: "fail", errors, warnings },
    );
  }

  return {
    results,
    passed: results.filter((r) => r.status === "ok").length,
    failed: results.filter((r) => r.status === "fail").length,
    warned: results.filter((r) => r.warnings.length > 0).length,
  };
}
