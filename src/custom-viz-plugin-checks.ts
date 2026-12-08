// The checks of a Custom Viz Plugin that reach outside its entity's YAML:
// its directory, and the bundle files beside it. The path helpers mirror the
// Metabase rules they're named after, so the validator fails what an import
// would refuse.
import { existsSync, readFileSync } from "fs";
import { basename, dirname, resolve } from "path";
import type { ValidationError } from "./validation-types.js";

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

// Warns about a plugin directory that isn't its slugified identifier.
export function warnCustomVizPlugin(
  doc: any,
  fullPath: string,
): ValidationError[] {
  if (typeof doc.identifier !== "string") {
    return [];
  }
  const directory = basename(dirname(fullPath));
  const slug = slugify(doc.identifier);
  // An export adds `_2`, `_3`, ... when two plugins' slugs coincide.
  if (
    directory.startsWith(slug) &&
    /^(_\d+)?$/.test(directory.slice(slug.length))
  ) {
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
}

const MANIFEST = "metabase-plugin.json";
const INDEX = "dist/index.js";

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

// Mirrors `resource-path?` in Metabase's serialization storage: a path
// relative to the entity's directory that stays inside it. Metabase aborts
// the whole import on any other path.
function isResourcePath(path: string): boolean {
  if (path.startsWith("/") || path.includes("\\")) {
    return false;
  }
  const segments = path.split("/").filter((segment) => segment !== ".");
  return (
    segments.length > 0 &&
    !segments.some((segment) => segment === "" || segment === "..")
  );
}

// Mirrors `safe-relative-path?` in Metabase's custom viz plugin manifest:
// Metabase serves, and so exports, only an icon that stays under
// `dist/assets/`.
function isSafeRelativePath(path: string): boolean {
  const normalized = normalizePath(path);
  return (
    !path.startsWith("/") &&
    normalized !== "" &&
    normalized.split("/")[0] !== ".."
  );
}

// Checks the plugin's bundle files and manifest beside its entity.
export function checkCustomVizPlugin(
  doc: any,
  fullPath: string,
): ValidationError[] {
  const dir = dirname(fullPath);
  // Metabase reads only the files `files` lists: one it doesn't list is
  // left out of the bundle, and one it lists but can't find is read as
  // missing. The schema reports a missing or malformed list.
  const files: string[] | null = Array.isArray(doc.files)
    ? doc.files.filter((f: unknown) => typeof f === "string")
    : null;
  return [
    ...(files ? checkFiles(files, dir) : []),
    ...checkManifest(doc, dir, files),
  ];
}

function checkFiles(files: string[], dir: string): ValidationError[] {
  const errors: ValidationError[] = [];
  for (const required of [MANIFEST, INDEX]) {
    if (!files.includes(required)) {
      errors.push({
        path: "/files",
        message: `must list ${JSON.stringify(required)}`,
      });
    }
  }
  files.forEach((file, i) => {
    // Checked first, so the validator never looks outside the plugin's
    // directory.
    if (!isResourcePath(file)) {
      errors.push({
        path: `/files/${i}`,
        message: `${JSON.stringify(file)} is not a path inside the plugin's directory: Metabase refuses to import it`,
      });
    } else if (!existsSync(resolve(dir, file))) {
      errors.push({
        path: `/files/${i}`,
        message: `${JSON.stringify(file)} is missing beside the entity`,
      });
    }
  });
  return errors;
}

// `files` is null when the entity has no list of files.
function checkManifest(
  doc: any,
  dir: string,
  files: string[] | null,
): ValidationError[] {
  const manifestPath = resolve(dir, MANIFEST);
  if (!existsSync(manifestPath)) {
    // A listed manifest is already reported missing by `checkFiles`.
    return files?.includes(MANIFEST)
      ? []
      : [{ path: "/", message: `missing ${MANIFEST} beside the entity` }];
  }
  let name: unknown;
  let icon: unknown;
  try {
    ({ name, icon } = JSON.parse(readFileSync(manifestPath, "utf8")));
  } catch (e: any) {
    return [{ path: "/", message: `invalid ${MANIFEST}: ${e.message}` }];
  }
  const errors: ValidationError[] = [];
  if (name === undefined) {
    errors.push({ path: "/", message: `${MANIFEST} has no name` });
  } else if (name !== doc.identifier) {
    errors.push({
      path: "/identifier",
      message: `must equal the manifest's name ${JSON.stringify(name)}`,
    });
  }
  if (typeof icon !== "string") {
    return errors;
  }
  // The icon is the one asset an instance serves, and Metabase accepts it
  // only as an SVG file: it refuses the upload and fails the import
  // otherwise.
  if (!icon.toLowerCase().endsWith(".svg")) {
    errors.push({
      path: "/",
      message: `manifest icon ${JSON.stringify(icon)} must be an SVG file`,
    });
    return errors;
  }
  // Metabase exports only an icon it serves: an SVG file whose path
  // stays under `dist/assets/`.
  const iconFile = `dist/assets/${normalizePath(icon)}`;
  if (files && isSafeRelativePath(icon) && !files.includes(iconFile)) {
    errors.push({
      path: "/files",
      message: `must list the manifest's icon ${JSON.stringify(iconFile)}`,
    });
  }
  return errors;
}
