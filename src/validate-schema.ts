import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { existsSync, readFileSync } from "fs";
import { globSync } from "glob";
import yaml from "js-yaml";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "path";

const addFormats: FormatsPlugin = createRequire(import.meta.url)("ajv-formats");

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");

const IMPORT_PATHS = [
  "actions/**/*.yaml",
  "channels/**/*.yaml",
  "collections/**/*.yaml",
  "custom_viz_plugins/*/custom_viz_plugin.yaml",
  "data_apps/*/data_app.yaml",
  "databases/**/segments/**/*.yaml",
  "databases/**/measures/**/*.yaml",
  "metabots/**/*.yaml",
  "python_libraries/**/*.yaml",
  "python-libraries/**/*.yaml",
  "transforms/**/*.yaml",
];

export type ValidateSchemaOptions = {
  folder: string;
};

export type ValidationError = {
  path: string;
  message: string;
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

// Rules a schema can't express because they reach outside the file: its
// path, or a sibling file. Keyed by model, like the validators.
type Check = (doc: any, fullPath: string) => ValidationError[];

// Mirrors `slugify-name` in Metabase's
// `metabase-enterprise.serialization.v2.storage.util`, which names the
// directory an export writes a plugin to. Valid identifiers are ASCII, so its
// byte and character limits are the same 100-character cap.
function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_.]/gu, "_")
    .slice(0, 100);
}

const WARNINGS: Record<string, Check> = {
  CustomVizPlugin(doc, fullPath) {
    if (typeof doc.identifier !== "string") {
      return [];
    }
    const directory = basename(dirname(fullPath));
    const slug = slugify(doc.identifier);
    // An export adds `_2`, `_3`, ... when two plugins' slugs coincide.
    const suffix = directory.startsWith(slug)
      ? directory.slice(slug.length)
      : null;
    if (suffix === "" || (suffix !== null && /^_\d+$/.test(suffix))) {
      return [];
    }
    return [
      {
        path: "/",
        message:
          `directory ${JSON.stringify(directory)} is not the slugified identifier ` +
          `${JSON.stringify(slug)}: an export moves the plugin's YAML and bundle there ` +
          `and leaves other files behind`,
      },
    ];
  },
};

const MANIFEST = "metabase-plugin.json";

// Mirrors `normalize-path` in Metabase's custom viz plugin manifest: drops
// empty and `.` segments and resolves `..`.
function normalizePath(path: string): string {
  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (
      segment === ".." &&
      segments.length > 0 &&
      segments[segments.length - 1] !== ".."
    ) {
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join("/");
}
const INDEX = "dist/index.js";

const CHECKS: Record<string, Check> = {
  CustomVizPlugin(doc, fullPath) {
    const errors: ValidationError[] = [];
    const dir = dirname(fullPath);
    // Metabase reads only the files `files` lists: one it doesn't list is
    // left out of the bundle, and one it lists but can't find is read as
    // missing. The schema reports a missing or malformed list.
    const files: string[] = Array.isArray(doc.files)
      ? doc.files.filter((f: unknown) => typeof f === "string")
      : [];
    const listed = (path: string) => files.includes(path);
    if (Array.isArray(doc.files)) {
      for (const required of [MANIFEST, INDEX]) {
        if (!listed(required)) {
          errors.push({ path: "/files", message: `must list ${required}` });
        }
      }
      files.forEach((file, i) => {
        if (!existsSync(resolve(dir, file))) {
          errors.push({
            path: `/files/${i}`,
            message: `${JSON.stringify(file)} is missing beside the entity`,
          });
        }
      });
    }

    const manifestPath = resolve(dir, MANIFEST);
    if (!existsSync(manifestPath)) {
      if (!listed(MANIFEST)) {
        errors.push({
          path: "/",
          message: `missing ${MANIFEST} beside the entity`,
        });
      }
      return errors;
    }
    let name: unknown;
    let icon: unknown;
    try {
      ({ name, icon } = JSON.parse(readFileSync(manifestPath, "utf8")));
    } catch (e: any) {
      errors.push({
        path: "/",
        message: `invalid ${MANIFEST}: ${e.message}`,
      });
      return errors;
    }
    if (name === undefined) {
      errors.push({ path: "/", message: `${MANIFEST} has no name` });
    } else if (name !== doc.identifier) {
      errors.push({
        path: "/identifier",
        message: `must equal the manifest's name ${JSON.stringify(name)}`,
      });
    }
    if (typeof icon === "string") {
      // The icon is the one asset an instance serves, and Metabase accepts it
      // only as an SVG file: it refuses the upload and fails the import
      // otherwise.
      if (!icon.toLowerCase().endsWith(".svg")) {
        errors.push({
          path: "/",
          message: `manifest icon ${JSON.stringify(icon)} must be an SVG file`,
        });
      }
      const iconFile = `dist/assets/${normalizePath(icon)}`;
      if (
        Array.isArray(doc.files) &&
        icon.toLowerCase().endsWith(".svg") &&
        !listed(iconFile)
      ) {
        errors.push({
          path: "/files",
          message: `must list the manifest's icon ${iconFile}`,
        });
      }
    }
    return errors;
  },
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
    if (!validate) {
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
