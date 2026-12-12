# Metabase Representation Format

Metabase represents user-created content as a tree of YAML files. Each file represents one entity (a collection, card, dashboard, etc.). The format is designed to be **portable** across Metabase instances: numeric database IDs are replaced with human-readable names and entity IDs.

This repository contains the specification and examples for the Metabase Representation Format.

## Contents

- **[core-spec/v1/spec.md](core-spec/v1/spec.md)** — Full specification (v1.0.0) covering entity keys, folder structure, MBQL and native queries, parameters, and all entity types.
- **[core-spec/v1/schemas/](core-spec/v1/schemas/)** — YAML schemas (JSON Schema format) for each entity type.
- **[examples/v1/](examples/v1/)** — Complete examples using the Sample Database.
- **[CONTRIBUTING.md](https://github.com/metabase/representations/blob/main/CONTRIBUTING.md)** — How releases and alpha builds from a pull request are published.

## Entity Types

| Entity          | Description                                                                                                                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Collection      | Folder-like container for organizing content                                                                                                                                                                                                                |
| Card            | Question, model, or metric — holds an MBQL or native query                                                                                                                                                                                                  |
| Action          | A parameterized native SQL write, an implicit row action that creates, updates or deletes rows of a table (the only kind a data app's collection holds), or an HTTP call to an external API through a service. Attaching an action to a model is deprecated |
| Service         | The setup that every HTTP action of one backend shares: URL root, headers, timeout, identity, response handling and cache, and details of its secrets and variables                                                                                         |
| Dashboard       | Grid layout of cards with filter parameters and tabs                                                                                                                                                                                                        |
| Segment         | Saved filter definition scoped to a table                                                                                                                                                                                                                   |
| Measure         | Saved aggregation definition scoped to a table                                                                                                                                                                                                              |
| Snippet         | Reusable SQL fragment for native queries                                                                                                                                                                                                                    |
| Transform       | Materializes query or Python script results into a database table                                                                                                                                                                                           |
| TransformTag    | Label for categorizing transforms (built-in or custom)                                                                                                                                                                                                      |
| TransformJob    | Scheduled job that executes tagged transforms                                                                                                                                                                                                               |
| TransformTest   | Test data for a transform's input tables and checks on its output                                                                                                                                                                                           |
| PythonLibrary   | Shared Python source file available to Python transforms                                                                                                                                                                                                    |
| CustomVizPlugin | Installed custom visualization: a built bundle cards render with `display: custom:<identifier>`                                                                                                                                                             |

## Schema Validation

### CLI

Validate a folder of YAML files against the schemas:

```sh
npx @metabase/representations validate-schema --folder ./my-export
```

Omit `--folder` to validate the current directory.

### Extracting the spec

Copy the bundled `spec.md` to a target file:

```sh
npx @metabase/representations extract-spec --file ./spec.md
```

Omit `--file` to write `spec.md` into the current directory.

### Extracting schemas

Copy the bundled schemas (preserving folder structure) into a target directory:

```sh
npx @metabase/representations extract-schema --folder ./schemas
```

Omit `--folder` to extract into the current directory.

### Generating entity IDs

Print one or more 21-character NanoID entity IDs (one per line):

```sh
npx @metabase/representations generate-entity-id
npx @metabase/representations generate-entity-id --count 5
```

### Generating UUIDs

Print one or more v4 UUIDs (one per line):

```sh
npx @metabase/representations generate-uuid
npx @metabase/representations generate-uuid --count 5
```

### Programmatic

```js
import {
  generateEntityId,
  generateUuid,
  validateSchema,
} from "@metabase/representations";

const { results, passed, failed, warned } = validateSchema({
  folder: "./my-export",
});

for (const result of results) {
  if (result.status === "fail") {
    console.log(result.file, result.errors);
  }
  // Warnings flag what Metabase imports but would not export as written.
  if (result.warnings.length > 0) {
    console.log(result.file, result.warnings);
  }
}

const entityId = generateEntityId(); // "LZfXLFzPPR4NNrgjlWDxn"
const uuid = generateUuid(); // "1d4e9fdf-49ae-4fbe-ae27-05e7c6a5cfe8"
```
