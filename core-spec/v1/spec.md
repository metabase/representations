# Metabase Representation Format

**Version:** 1.9.0

## Overview

Metabase represents user-created content as a tree of YAML files. Each file represents one entity (a collection, card, dashboard, etc.). The format is designed to be **portable** across Metabase instances: numeric database IDs are replaced with human-readable names and entity IDs.

This specification covers user-created content entities. Database metadata entities (Database, Table, Field) are synced from connected databases and are outside the scope of this specification; they appear here only as foreign key references within user content.

## Table of Contents

1. [Entity Keys](#entity-keys)
2. [Folder Structure](#folder-structure)
3. [MBQL Query](#mbql-query)
4. [Native Query](#native-query)
5. [Visualization Settings](#visualization-settings)
6. [Click Behavior](#click-behavior)
7. [Parameter](#parameter)
8. [Collection](#collection)
9. [Card](#card)
10. [Action](#action)
11. [Service](#service)
12. [Dashboard](#dashboard)
13. [Document](#document)
14. [Segment](#segment)
15. [Measure](#measure)
16. [Snippet](#snippet)
17. [Transform](#transform)
18. [Data Tests](#data-tests)
19. [Data App](#data-app)
20. [Custom Viz Plugin](#custom-viz-plugin)

---

## Entity Keys

Metabase uses two ways of identifying entities: `entity_id` (NanoID) and natural entity keys.

### NanoID

`entity_id` is a 21-character [NanoID](https://github.com/ai/nanoid) string (alphabet: `A-Za-z0-9_-`). It is the primary portable identifier used in cross-references. Every entity carries one except a [Custom Viz Plugin](#custom-viz-plugin), whose `identifier` is its identity. Once assigned, it does not change — the entity can be renamed or moved, but the `entity_id` remains stable. Entity IDs must be **unique per entity type** within an instance — no two entities of the same type may share the same `entity_id`.

Generate a NanoID with the `nanoid` CLI:

```sh
npx nanoid
# → LZfXLFzPPR4NNrgjlWDxn
```

Or in Bash:

```bash
head -c 21 /dev/urandom | base64 | tr -dc 'A-Za-z0-9_-' | head -c 21
# → LZfXLFzPPR4NNrgjlWDxn
```

### Foreign Key References

User content entities reference database objects using natural keys:

| Reference         | Format                                                     | Example                                            |
| ----------------- | ---------------------------------------------------------- | -------------------------------------------------- |
| Database FK       | database name                                              | `"Sample Database"`                                |
| Table FK          | `[database, schema, table]`                                | `["Sample Database", "PUBLIC", "ORDERS"]`          |
| Field FK          | `[database, schema, table, field, ...]`                    | `["Sample Database", "PUBLIC", "ORDERS", "TOTAL"]` |
| Collection FK     | entity_id of collection                                    | `"M-Q4pcV0qkiyJ0kiSWECl"`                          |
| Card FK           | entity_id of card                                          | `"f1C68pznmrpN1F5xFDj6d"`                          |
| Dashboard FK      | entity_id of dashboard                                     | `"Q_jD-f-9clKLFZ2TfUG2h"`                          |
| User FK           | email address                                              | `"internal@metabase.com"`                          |
| Custom Viz Plugin | identifier, in a card's `display` as `custom:<identifier>` | `"custom:thumbs"`                                  |

For schemaless databases, the schema component is `null` (e.g., `["My Database", null, "my_table"]`).

For JSON-unfolded fields, the Field FK extends beyond 4 elements with the nested path: `["Sample Database", "PUBLIC", "EVENTS", "DATA", "user", "name"]` represents the JSON path `DATA.user.name`.

### SerDes Meta

Every entity includes a `serdes/meta` array with a single entry naming its `model`. Metabase derives the entity's identity from its own fields, such as `entity_id`, or `name` and `table_id` for a Field. Entities nested inside another entity's file, such as dashboard cards, don't include `serdes/meta`.

```yaml
serdes/meta:
- model: Card
```

Older exports store the entity's full identity path instead, with an `id` (and an optional `label`) on each entry. Metabase still imports that form.

```yaml
serdes/meta:
- id: NDzkGoTCdRcaRyt7GOepg
  label: my_entity_name
  model: Card
```

---

## Folder Structure

**Important:** Metabase ignores directory structure when importing — all collection relationships are determined solely by each entity's `collection_id` field. The layout below is how Metabase represents user content when exporting; it mirrors the collection hierarchy on disk for readability, but only `collection_id` is authoritative.

Metabase only checks for importable YAML files in these top-level directories: `actions/`, `collections/`, `databases/` (segments and measures and their tests, plus each Library-published table's metadata, which this spec doesn't cover), `data_test_fixtures/`, `python_libraries/` (also accepted as `python-libraries/`), `services/`, `test_suites/`, `transforms/`, and `glossary/` (glossary terms, which this spec doesn't cover), plus each data app's `data_apps/<slug>/data_app.yaml` and each custom viz plugin's `custom_viz_plugins/<directory>/custom_viz_plugin.yaml`. It also reads `channels/`, `embedding_themes/`, `metabots/`, `osi_ai_context/` and `snippets/`, whose files this spec doesn't cover. Files outside these directories are ignored during import. Under `collections/` and `services/`, files that aren't YAML are ignored too.

Collections are organized by namespace. The `main` namespace holds regular content (cards, dashboards, etc.), `snippets` holds SQL snippet collections, `transforms` holds transform entities, `data_actions` holds the `data-actions` namespace, its root and collections of query and HTTP actions without a model (see Action), and `data_apps` holds the `data-apps` namespace, the collections of data apps (see Data App). Subcollections must set `parent_id` to the entity_id of their parent collection. All entity types within a collection are stored flat in the same folder — there are no `cards/`, `dashboards/` subdirectories.

```
export-root/
├── settings.yaml
├── actions/                                # Read on import only: older exports kept actions here
├── data_apps/                              # Data apps (see Data App)
│   └── {app_slug}/
│       ├── data_app.yaml                   # Manifest
│       └── dist/index.js                   # Built bundle, at the manifest's `path`
├── custom_viz_plugins/                     # Custom viz plugins (see Custom Viz Plugin)
│   └── {directory}/
│       ├── custom_viz_plugin.yaml          # The plugin's entity
│       ├── metabase-plugin.json            # The bundle's manifest
│       └── dist/
│           ├── index.js                    # Built bundle
│           └── assets/                     # The SVG icon the manifest names
├── collections/
│   ├── data_apps/                          # `data-apps` namespace: each data app's collection
│   │   ├── {collection_slug}.yaml          # The app's collection (sibling of its folder)
│   │   └── {collection_slug}/              # The saved questions and query actions it runs
│   │       └── {slug}.yaml
│   ├── data_actions/                       # `data-actions` namespace: query and HTTP actions without a model
│   │   ├── {slug}.yaml                     # Actions at the data actions root
│   │   ├── {slug}/                         # A query action's tests (see Data Tests)
│   │   │   └── {test_slug}.yaml
│   │   ├── {collection_slug}.yaml          # A data actions collection (sibling of its folder)
│   │   └── {collection_slug}/
│   │       └── {slug}.yaml
│   ├── main/                               # Main namespace (regular content)
│   │   ├── {slug}.yaml                     # Entities in root collection
│   │   ├── {collection_slug}.yaml          # Collection definition (sibling of its folder)
│   │   └── {collection_slug}/              # Collection contents
│   │       ├── {card_slug}.yaml            # Cards, dashboards, documents, actions, etc.
│   │       ├── {card_slug}/                # A card's or an action's tests (see Data Tests)
│   │       │   └── {test_slug}.yaml
│   │       ├── {dashboard_slug}.yaml       #   — all flat in the same folder
│   │       ├── {child_slug}.yaml           # Child collection definition
│   │       └── {child_slug}/              # Child collection contents
│   │           └── ...
│   ├── snippets/                           # Snippets namespace
│   │   ├── {snippet_slug}.yaml             # Snippets in root snippet collection
│   │   ├── {collection_slug}.yaml          # Snippet collection definition
│   │   └── {collection_slug}/              # Snippet collection contents
│   │       └── {snippet_slug}.yaml
│   └── transforms/                         # Transforms namespace
│       ├── {transform_slug}.yaml
│       └── {transform_slug}/                   # The transform's tests
│           └── {test_slug}.yaml
├── databases/
│   └── {database_slug}/
│       ├── {database_slug}.yaml
│       ├── schemas/
│       │   └── {schema_slug}/
│       │       └── tables/
│       │           └── {table_slug}/
│       │               ├── {table_slug}.yaml
│       │               ├── segments/
│       │               │   ├── {slug}.yaml
│       │               │   └── {slug}/         # The segment's tests
│       │               │       └── {test_slug}.yaml
│       │               └── measures/
│       │                   ├── {slug}.yaml
│       │                   └── {slug}/         # The measure's tests
│       │                       └── {test_slug}.yaml
│       └── tables/                         # Schemaless databases
│           └── {table_slug}/
│               ├── {table_slug}.yaml
│               ├── segments/
│               │   ├── {slug}.yaml
│               │   └── {slug}/         # The segment's tests
│               │       └── {test_slug}.yaml
│               └── measures/
│                   ├── {slug}.yaml
│                   └── {slug}/         # The measure's tests
│                       └── {test_slug}.yaml
├── data_test_fixtures/                     # Test fixtures (see Data Tests)
│   └── {slug}.yaml
├── python_libraries/
│   └── {slug}.yaml
├── services/                               # HTTP services that HTTP actions call (see Service)
│   └── {slug}.yaml
├── test_suites/                            # Test suites (see Data Tests)
│   └── {slug}.yaml
└── transforms/                             # Transform jobs and tags
    ├── transform_jobs/
    │   └── {slug}.yaml
    └── transform_tags/
        └── {slug}.yaml
```

### Path Construction Rules

- Entity files are named `{slug}.yaml` where slug is the slugified entity name (lowercase, spaces to underscores).
- Collection hierarchy is reflected in directory nesting within a namespace.
- A collection's definition file (`{slug}.yaml`) is placed **outside** its folder, as a sibling: e.g., `main/my_collection.yaml` defines the collection whose contents live in `main/my_collection/`.
- All entity types within a collection (cards, dashboards, documents, etc.) are stored flat in the same folder — no type-specific subdirectories.
- Collections are partitioned by namespace: `main/` for regular content, `snippets/` for SQL snippets, `transforms/` for transforms and their tests, `data_actions/` for data actions, `data_apps/` for data apps' collections.

### Entity Ownership and Containers

> **Critical:** Every entity's logical position in the collection hierarchy is determined **exclusively** by its `collection_id` field, not the folder structure on disk. The folder layout is for human organization only; Metabase imports entities based solely on their `collection_id`. **An entity without `collection_id` (or with `collection_id: null`) will appear in the root collection.** If you want a card, dashboard, document, snippet, or transform to be inside a specific collection, you **must** set its `collection_id` to the `entity_id` of that collection. Cards nested under a dashboard or document **must also** set `collection_id` to match the `collection_id` of their parent dashboard or document. Similarly, subcollections **must** set `parent_id` to the `entity_id` of their parent collection — without `parent_id`, a collection is treated as a root-level collection regardless of its position in the directory tree.

Dashboards and documents act as **containers** for cards: a card with `dashboard_id` set is owned by that dashboard, and a card with `document_id` set is owned by that document. Container-owned cards behave as if the dashboard or document were a subcollection:

- **`collection_id`** (**required for all collection items**) — Places the entity in a collection. `null` or omitted means root collection. **Must always be set** to place an entity in a specific collection. Even when `dashboard_id` or `document_id` is set, `collection_id` **must** be set and must match the `collection_id` of the parent dashboard or document.
- **`dashboard_id`** — Nests the card under a dashboard. The card should only be used within that dashboard. To reuse a card outside its dashboard, unset `dashboard_id` and place it directly in a collection.
- **`document_id`** — Nests the card under a document. Same semantics as `dashboard_id`: the card should only be used within that document.

When a dashboard or document moves collections, all cards nested under it move too. A card should never have both `dashboard_id` and `document_id` set.

On disk, cards nested under a dashboard or document are placed in a subfolder matching the parent's slug (e.g., `my_dashboard/card.yaml` as a sibling of `my_dashboard.yaml`, within the same collection folder).

- Segments and measures live under their table's directory in the `databases/` tree.
- A data test lives in a folder named after its subject's file, beside that file: `{subject_slug}/{test_slug}.yaml`. Test fixtures and test suites have top-level directories of their own.
- Database, schema, and table folder names are slugified (e.g., `test-data (h2)` becomes `test_data__h2_`).
- Slashes in names are escaped as `__SLASH__`, backslashes as `__BACKSLASH__`.

---

## MBQL Query

MBQL (Metabase Query Language) queries are constructed via the graphical query editor. Prefer MBQL queries when possible since they are portable across database engines. Use native queries when something is not supported in MBQL.

### Structure

```yaml
"lib/type": mbql/query
database: Sample Database     # Database FK
stages:
- "lib/type": mbql.stage/mbql
  source-table:               # Table FK
  - Sample Database
  - PUBLIC
  - PRODUCTS
```

This is equivalent to `SELECT * FROM PUBLIC.PRODUCTS`.

### Source Table

`source-table` specifies a physical table as the data source using a **Table FK** (array).

```yaml
source-table:
- Sample Database
- PUBLIC
- PRODUCTS
```

### Source Card

`source-card` specifies a saved card (question or model) as the data source using its **Card entity_id** (string). Fields from the card's results are referenced by column name (string) rather than a Field FK:

```yaml
"lib/type": mbql/query
database: Sample Database
stages:
- "lib/type": mbql.stage/mbql
  source-card: f1C68pznmrpN1F5xFDj6d    # entity_id of a saved card
  filters:
  - - ">"
    - {}
    - - field
      - base-type: type/Float
      - PRICE
    - 50
```

### Stages (multi-stage queries)

A query can have multiple stages, where each stage operates on the results of the previous one. Stages are a flat array — there is no nesting. Fields from a previous stage's results are referenced by column name (string) rather than a Field FK. Stages can be stacked to arbitrary depth.

```yaml
"lib/type": mbql/query
database: Sample Database
stages:
- "lib/type": mbql.stage/mbql
  source-table:
  - Sample Database
  - PUBLIC
  - ORDERS
  aggregation:
  - - count
    - "lib/uuid": 11111111-1111-1111-1111-111111111111
  breakout:
  - - field
    - temporal-unit: month
    - - Sample Database
      - PUBLIC
      - ORDERS
      - CREATED_AT
- "lib/type": mbql.stage/mbql
  filters:
  - - ">"
    - {}
    - - field
      - base-type: type/Integer
      - count
    - 10
```

This is equivalent to `SELECT * FROM (SELECT DATE_TRUNC('month', CREATED_AT), COUNT(*) AS count FROM ORDERS GROUP BY 1) WHERE count > 10`.

### Field References

Fields are referenced using a `field` clause with options as the second argument and a Field FK as the third:

```yaml
- field
- {}                          # field options (always a map, never null)
- - Sample Database           # database name
  - PUBLIC                    # schema (null for schemaless)
  - ORDERS                   # table name
  - TOTAL                    # field name
```

Field options (second argument) is always a map (use `{}` when no options are needed):

| Option | Type | Description |
|--------|------|-------------|
| `base-type` | string | Base type hint (e.g., `type/Float`, `type/Integer`) |
| `temporal-unit` | string | Temporal bucketing unit (see [Temporal Bucketing](#temporal-bucketing)) |
| `join-alias` | string | Alias of the join this field belongs to |
| `binning` | map | Binning strategy (see [Binning](#binning)) |
| `source-field` | array | Implicit join: FK field reference in the source table (see below) |
| `source-field-name` | string | Implicit join: FK field by name, for multi-stage queries |
| `source-field-join-alias` | string | Implicit join: join-alias when the FK table is explicitly joined |

#### Implicit Joins

Fields from a related table can be referenced without an explicit `joins` clause by specifying how to traverse the foreign key relationship. This is called an **implicit join**.

Use `source-field` to specify the FK field in the source table that links to the target table:

```yaml
# Get PRODUCTS.TITLE via ORDERS.PRODUCT_ID (implicit join)
- field
- source-field:
  - Sample Database
  - PUBLIC
  - ORDERS
  - PRODUCT_ID
- - Sample Database
  - PUBLIC
  - PRODUCTS
  - TITLE
```

The `source-field` value is a raw Field FK (`[database, schema, table, field]`), not a field clause.

For **multi-stage queries** (when `source-card` is set), additionally set `source-field-name` to reference the FK column by its string name in the previous stage's results. This is needed when the source query returns multiple fields that are both the same FK:

```yaml
- field
- source-field:
  - Sample Database
  - PUBLIC
  - ORDERS
  - PRODUCT_ID
  source-field-name: PRODUCT_ID
- - Sample Database
  - PUBLIC
  - PRODUCTS
  - TITLE
```

When the source (FK) table is itself joined via an explicit `joins` clause, use `source-field-join-alias` to disambiguate which join the FK field comes from. The value must match the `alias` of the corresponding join:

```yaml
- field
- source-field:
  - Sample Database
  - PUBLIC
  - ORDERS
  - PRODUCT_ID
  source-field-join-alias: Joined Orders
- - Sample Database
  - PUBLIC
  - PRODUCTS
  - TITLE
```

Expression references use the `expression` keyword:

```yaml
- expression
- {}
- Profit
```

Aggregation references use the `aggregation` keyword with a UUID that matches the `lib/uuid` of the referenced aggregation clause:

```yaml
- aggregation
- {}
- "11111111-1111-1111-1111-111111111111"
```

### Fields

Restricts which columns are included in the results. Each item is a `field` or `expression` reference:

```yaml
fields:
- - field
  - {}
  - - Sample Database
    - PUBLIC
    - ORDERS
    - TOTAL
- - field
  - {}
  - - Sample Database
    - PUBLIC
    - ORDERS
    - CREATED_AT
- - expression
  - {}
  - Profit
```

When `fields` is omitted, all columns are included. If `fields` is present and the stage has `expressions`, every expression must be included in `fields` as an `expression` reference:

```yaml
fields:
- - field
  - {}
  - - Sample Database
    - PUBLIC
    - ORDERS
    - TOTAL
- - expression
  - {}
  - Profit
expressions:
- - "-"
  - "lib/expression-name": Profit
  - - field
    - {}
    - [Sample Database, PUBLIC, ORDERS, TOTAL]
  - - field
    - {}
    - [Sample Database, PUBLIC, ORDERS, TAX]
```

### Joins

Joins combine data from multiple tables. Each join has its own `stages` array (defining the joined data source) and a `conditions` array (one or more join conditions):

```yaml
joins:
- stages:
  - "lib/type": mbql.stage/mbql
    source-table:
    - Sample Database
    - PUBLIC
    - PRODUCTS
  conditions:
  - - =
    - {}
    - - field
      - {}
      - - Sample Database
        - PUBLIC
        - ORDERS
        - PRODUCT_ID
    - - field
      - {}
      - - Sample Database
        - PUBLIC
        - PRODUCTS
        - ID
  alias: Products
  strategy: left-join
  fields: all
```

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `stages` | array | Yes | Array of stage objects defining the joined data source |
| `conditions` | array | Yes | Array of join conditions, each a filter clause |
| `alias` | string | Yes | Join alias (used in field references) |
| `strategy` | string | Yes | `"left-join"`, `"right-join"`, `"inner-join"`, `"full-join"` |
| `fields` | any | No | `"all"`, `"none"`, or list of field clauses |

Joined fields are referenced with a `join-alias` option:

```yaml
- field
- join-alias: Products
- - Sample Database
  - PUBLIC
  - PRODUCTS
  - TITLE
```

### Expressions

Computed columns defined as an array of clauses. Each expression operator's options map includes `lib/expression-name` to name the resulting column:

```yaml
expressions:
- - "-"
  - "lib/expression-name": Profit
  - - field
    - {}
    - - Sample Database
      - PUBLIC
      - ORDERS
      - TOTAL
  - - field
    - {}
    - - Sample Database
      - PUBLIC
      - ORDERS
      - TAX
```

See [Expression Operators](#expression-operators) for the full operator reference.

### Filters

`filters` is an array of filter clauses that restrict which rows are included. Multiple clauses are implicitly ANDed together. To use OR logic, include an explicit `[or, {}, ...]` clause as one of the array items.

```yaml
filters:
- - <operator>
  - {}
  - <column reference>
  - <value>
```

Multiple filter clauses (implicitly ANDed):

```yaml
filters:
- - ">="
  - {}
  - - field
    - {}
    - - Sample Database
      - PUBLIC
      - PRODUCTS
      - PRICE
  - 10
- - "<"
  - {}
  - - field
    - {}
    - - Sample Database
      - PUBLIC
      - PRODUCTS
      - PRICE
  - 100
```

To use OR, place an explicit `or` clause as an item in the array:

```yaml
filters:
- - or
  - {}
  - - =
    - {}
    - - field
      - {}
      - - Sample Database
        - PUBLIC
        - PRODUCTS
        - CATEGORY
    - Widget
  - - =
    - {}
    - - field
      - {}
      - - Sample Database
        - PUBLIC
        - PRODUCTS
        - CATEGORY
    - Gadget
```

See [Filter Operators](#filter-operators) for the full operator reference.

### Breakouts

Breakouts group results by columns (like `GROUP BY`):

```yaml
breakout:
- - field
  - temporal-unit: month
  - - Sample Database
    - PUBLIC
    - ORDERS
    - CREATED_AT
```

### Aggregations

Aggregations compute summary values. Multiple aggregations can be combined. When an aggregation is referenced elsewhere (e.g., in `order-by` or a later stage), its options map must include a `lib/uuid`:

```yaml
aggregation:
- - count
  - {}
- - sum
  - {}
  - - field
    - base-type: type/Float
    - - Sample Database
      - PUBLIC
      - ORDERS
      - TOTAL
```

See [Aggregation Functions](#aggregation-functions) for the full reference.

### Order By

```yaml
order-by:
- - asc                        # "asc" or "desc"
  - {}
  - - field
    - {}
    - - Sample Database
      - PUBLIC
      - PRODUCTS
      - PRICE
```

Sort by aggregation result (using the UUID from the aggregation's `lib/uuid`):

```yaml
order-by:
- - desc
  - {}
  - - aggregation
    - {}
    - "11111111-1111-1111-1111-111111111111"
```

### Limit

```yaml
limit: 10
```

### Temporal Bucketing

The `temporal-unit` field option groups a datetime column into time buckets. This is commonly used in breakouts to group results by month, quarter, etc.

**Bucketing units:** `default`, `millisecond`, `second`, `minute`, `hour`, `day`, `week`, `month`, `quarter`, `year`.

**Extraction units** (return an integer component): `minute-of-hour`, `hour-of-day`, `day-of-week`, `day-of-week-iso`, `day-of-month`, `day-of-year`, `week-of-year`, `week-of-year-iso`, `month-of-year`, `quarter-of-year`, `year-of-era`, `second-of-minute`.

```yaml
# Breakout by month
breakout:
- - field
  - temporal-unit: month
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]

# Breakout by day of week
breakout:
- - field
  - temporal-unit: day-of-week
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
```

Bucketing units truncate the datetime (e.g., `month` groups `2024-03-15` into `2024-03-01`). Extraction units extract a numeric component (e.g., `day-of-week` returns 1–7).

### Binning

The `binning` field option groups a numeric or coordinate column into bins. This is commonly used in breakouts for histograms or geographic grids.

Three strategies are available:

| Strategy | Properties | Description |
|----------|-----------|-------------|
| `num-bins` | `num-bins` (integer) | Split into a fixed number of equal-width bins |
| `bin-width` | `bin-width` (number) | Each bin has a fixed width |
| `default` | — | Let Metabase choose an appropriate binning |

```yaml
# 10 equal bins
breakout:
- - field
  - binning:
      strategy: num-bins
      num-bins: 10
  - [Sample Database, PUBLIC, PRODUCTS, PRICE]

# Bins of width 25
breakout:
- - field
  - binning:
      strategy: bin-width
      bin-width: 25
  - [Sample Database, PUBLIC, PRODUCTS, PRICE]
```

---

### Filter Operators

#### Logical

| Operator | Arguments | Description |
|----------|-----------|-------------|
| `and` | 2+ boolean clauses | Logical AND |
| `or` | 2+ boolean clauses | Logical OR |
| `not` | 1 boolean clause | Logical NOT |

```yaml
# AND
- and
- {}
- - ">"
  - {}
  - - field
    - {}
    - [Sample Database, PUBLIC, PRODUCTS, PRICE]
  - 50
- - "!="
  - {}
  - - field
    - {}
    - [Sample Database, PUBLIC, PRODUCTS, CATEGORY]
  - Doohickey
```

#### Comparison

| Operator | Arguments | Description |
|----------|-----------|-------------|
| `=` | 2+ comparable values | Equals (multi-value = IN) |
| `!=` | 2+ comparable values | Not equals (multi-value = NOT IN) |
| `<` | 2 orderable values | Less than |
| `>` | 2 orderable values | Greater than |
| `<=` | 2 orderable values | Less than or equal |
| `>=` | 2 orderable values | Greater than or equal |
| `between` | expr, min, max | Inclusive range check |
| `inside` | lat, lon, lat-max, lon-min, lat-min, lon-max | Geographic bounding box |

```yaml
# Equals
- =
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, CATEGORY]
- Widget

# Multi-value equals (IN)
- =
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, CATEGORY]
- Widget
- Gadget
- Gizmo

# Between
- between
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, PRICE]
- 10
- 100

# Inside (bounding box)
- inside
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, LATITUDE]
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, LONGITUDE]
- 40.8    # north latitude
- -74.1   # west longitude
- 40.6    # south latitude
- -73.9   # east longitude
```

#### Null / Empty

| Operator | Arguments | Description |
|----------|-----------|-------------|
| `is-null` | 1 expression | Is NULL |
| `not-null` | 1 expression | Is not NULL |
| `is-empty` | 1 string expression | Is NULL or empty string |
| `not-empty` | 1 string expression | Is not NULL and not empty string |

```yaml
- is-null
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, DISCOUNT]

- not-empty
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, EMAIL]
```

#### String

All string filter operators accept a `case-sensitive` option (default: `true`). They are N-ary — multiple values are combined with OR. The options map is always in the **second position** (after the operator, before the field).

| Operator | Arguments | Description |
|----------|-----------|-------------|
| `contains` | 2+ string values | Contains substring |
| `does-not-contain` | 2+ string values | Does not contain substring |
| `starts-with` | 2+ string values | Starts with prefix |
| `ends-with` | 2+ string values | Ends with suffix |

```yaml
# Single value, case-insensitive
- contains
- case-sensitive: false
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, TITLE]
- widget

# Multiple values (empty options)
- starts-with
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, NAME]
- John
- Jane

# Multiple values, case-insensitive
- starts-with
- case-sensitive: false
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, NAME]
- John
- Jane
- Charlie
```

#### Temporal

| Operator | Arguments | Description |
|----------|-----------|-------------|
| `time-interval` | temporal-field, n, unit | Relative time interval. `n` can be an integer, `current`, `last`, or `next`. |
| `relative-time-interval` | temporal-field, value, bucket, offset-value, offset-bucket | Relative interval with offset |

**Valid units** for `time-interval` and `relative-time-interval`: `millisecond`, `second`, `minute`, `hour`, `day`, `week`, `month`, `quarter`, `year` (truncation units only).

```yaml
# Last 30 days
- time-interval
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
- -30
- day

# Current month
- time-interval
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
- current
- month

# Last 30 days, offset by 1 month
- relative-time-interval
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
- -30
- day
- -1
- month
```

#### Segment Reference

Reference a saved segment by entity_id:

```yaml
- segment
- {}
- aB3kLmN9pQrStUvWxYz1a
```

---

### Aggregation Functions

#### Basic

| Function | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `count` | none or 1 expression | integer | Count rows (with arg: count non-NULL) |
| `sum` | 1 numeric | numeric | Sum of values |
| `avg` | 1 numeric | float | Average |
| `min` | 1 orderable | same type | Minimum value |
| `max` | 1 orderable | same type | Maximum value |
| `distinct` | 1 expression | integer | Count of distinct values |

```yaml
# Count all rows
aggregation:
- - count
  - {}

# Sum with field
aggregation:
- - sum
  - {}
  - - field
    - base-type: type/Float
    - [Sample Database, PUBLIC, ORDERS, TOTAL]

# Multiple aggregations
aggregation:
- - count
  - {}
- - avg
  - {}
  - - field
    - base-type: type/Float
    - [Sample Database, PUBLIC, ORDERS, TOTAL]
```

#### Cumulative

| Function | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `cum-count` | none or 1 expression | integer | Running count |
| `cum-sum` | 1 numeric | numeric | Running sum |

```yaml
aggregation:
- - cum-sum
  - {}
  - - field
    - base-type: type/Float
    - [Sample Database, PUBLIC, ORDERS, TOTAL]
```

#### Statistical

| Function | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `stddev` | 1 numeric | float | Standard deviation |
| `var` | 1 numeric | float | Variance |
| `median` | 1 numeric | numeric | Median value |
| `percentile` | numeric, p (0.0–1.0) | numeric | Percentile value |

```yaml
# 90th percentile
aggregation:
- - percentile
  - {}
  - - field
    - base-type: type/Float
    - [Sample Database, PUBLIC, ORDERS, TOTAL]
  - 0.9
```

#### Conditional

| Function | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `count-where` | 1 boolean clause | integer | Count rows matching condition |
| `sum-where` | numeric, boolean clause | numeric | Sum where condition is true |
| `distinct-where` | expression, boolean clause | integer | Count distinct where condition is true |
| `share` | 1 boolean clause | float (0–1) | Proportion of rows matching condition |

```yaml
# Count where
aggregation:
- - count-where
  - {}
  - - ">"
    - {}
    - - field
      - {}
      - [Sample Database, PUBLIC, ORDERS, TOTAL]
    - 100

# Share
aggregation:
- - share
  - {}
  - - =
    - {}
    - - field
      - {}
      - [Sample Database, PUBLIC, PRODUCTS, CATEGORY]
    - Widget
```

#### Named Aggregations

Aggregations can have a custom display name by setting `display-name` and/or `name` directly in the aggregation clause's options:

```yaml
aggregation:
- - sum
  - display-name: Total Revenue
    name: total_revenue
  - - field
    - base-type: type/Float
    - [Sample Database, PUBLIC, ORDERS, TOTAL]
```

#### Metric and Measure References

A `metric` clause references a saved metric (a card with `type: metric`) by its entity_id:

```yaml
aggregation:
- - metric
  - {}
  - f1C68pznmrpN1F5xFDj6d           # entity_id of a metric card
```

A `measure` clause references a saved measure by its entity_id. Measures can reference other measures but cannot reference metrics:

```yaml
aggregation:
- - measure
  - {}
  - xK7mPqR2sT4uVwXyZ9a1b           # entity_id of a saved measure
```

---

### Expression Operators

#### Arithmetic

| Operator | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `+` | 2+ numeric (or temporal + interval) | numeric / temporal | Addition |
| `-` | 1+ numeric (or temporal − interval) | numeric / interval | Subtraction (unary = negation) |
| `*` | 2+ numeric | numeric | Multiplication |
| `/` | 2+ numeric | float | Division (always returns float) |

**Note:** The `-` operator must be quoted as `"-"` in YAML when it appears as the first element of a list, to avoid being parsed as a list indicator.

```yaml
# Subtraction: TOTAL - TAX
expressions:
- - "-"
  - "lib/expression-name": Profit
  - - field
    - {}
    - [Sample Database, PUBLIC, ORDERS, TOTAL]
  - - field
    - {}
    - [Sample Database, PUBLIC, ORDERS, TAX]

# Date arithmetic: CREATED_AT + 7 days
expressions:
- - +
  - "lib/expression-name": Due Date
  - - field
    - {}
    - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
  - - interval
    - {}
    - 7
    - day
```

#### Math Functions

| Operator | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `abs` | 1 numeric | same type | Absolute value |
| `ceil` | 1 numeric | integer | Round up to integer |
| `floor` | 1 numeric | integer | Round down to integer |
| `round` | 1 numeric | integer | Round to nearest integer |
| `power` | base, exponent | numeric | Raise to power |
| `sqrt` | 1 numeric | float | Square root |
| `exp` | 1 numeric | float | Exponential (e^x) |
| `log` | 1 numeric | float | Natural logarithm |

```yaml
# Absolute value
- abs
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, DISCOUNT]

# Power
- power
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, RATING]
- 2

# Square root
- sqrt
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, PRICE]
```

#### String Functions

| Operator | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `concat` | 2+ expressions | text | Concatenate strings |
| `substring` | str, start, length? | text | Extract substring (1-indexed) |
| `replace` | str, find, replace | text | Replace all occurrences |
| `regex-match-first` | str, regex | text | Extract first regex match |
| `split-part` | str, delimiter, position | text | Split and get Nth part |
| `trim` | 1 string | text | Trim whitespace (both ends) |
| `ltrim` | 1 string | text | Trim leading whitespace |
| `rtrim` | 1 string | text | Trim trailing whitespace |
| `upper` | 1 string | text | Convert to uppercase |
| `lower` | 1 string | text | Convert to lowercase |
| `length` | 1 string | integer | String length |
| `host` | 1 string (URL) | text | Extract host from URL |
| `domain` | 1 string (URL) | text | Extract domain from URL |
| `subdomain` | 1 string (URL) | text | Extract subdomain from URL |
| `path` | 1 string (URL) | text | Extract path from URL |

```yaml
# Concat
- concat
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, NAME]
- " <"
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, EMAIL]
- ">"

# Substring (characters 1-3)
- substring
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, TITLE]
- 1
- 3

# Replace
- replace
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, EMAIL]
- "@example.com"
- "@company.com"

# Regex match
- regex-match-first
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, EMAIL]
- "^[^@]+"

# Domain from URL
- domain
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PEOPLE, SOURCE]
```

#### Temporal Functions

| Operator | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `now` | none | datetime | Current date and time |
| `today` | none | date | Today's date |
| `interval` | amount, unit | interval | Create a temporal interval |
| `datetime-add` | temporal, amount, unit | temporal | Add interval to date/time |
| `datetime-subtract` | temporal, amount, unit | temporal | Subtract interval from date/time |
| `datetime-diff` | datetime1, datetime2, unit | integer | Difference between two dates |
| `convert-timezone` | temporal, target-tz, source-tz? | temporal | Convert timezone |
| `get-year` | 1 temporal | integer | Extract year |
| `get-quarter` | 1 temporal | integer | Extract quarter (1–4) |
| `get-month` | 1 temporal | integer | Extract month (1–12) |
| `get-day` | 1 temporal | integer | Extract day of month |
| `get-hour` | 1 temporal | integer | Extract hour (0–23) |
| `get-minute` | 1 temporal | integer | Extract minute (0–59) |
| `get-second` | 1 temporal | integer | Extract second (0–59) |
| `get-day-of-week` | temporal, mode? | integer | Day of week. Mode: `iso` (Mon=1), `us` (Sun=1), `instance` |
| `get-week` | temporal, mode? | integer | Week number. Mode: `iso`, `us`, `instance` |
| `temporal-extract` | temporal, unit, mode? | integer | Generic extraction (see units below) |
| `month-name` | 1 integer (1–12) | text | Month name from number |
| `quarter-name` | 1 integer (1–4) | text | Quarter name from number |
| `day-name` | 1 integer | text | Day name from number |

Interval units for `datetime-add`, `datetime-subtract`: `year`, `quarter`, `month`, `week`, `day`, `hour`, `minute`, `second`, `millisecond`.

Difference units for `datetime-diff`: `year`, `quarter`, `month`, `week`, `day`, `hour`, `minute`, `second`.

Extraction units for `temporal-extract`: `year-of-era`, `quarter-of-year`, `month-of-year`, `week-of-year-iso`, `week-of-year-us`, `week-of-year-instance`, `day-of-month`, `day-of-week`, `day-of-week-iso`, `hour-of-day`, `minute-of-hour`, `second-of-minute`.

```yaml
# Add 7 days
- datetime-add
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
- 7
- day

# Difference in months
- datetime-diff
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
- - now
  - {}
- month

# Extract year
- get-year
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]

# Convert timezone
- convert-timezone
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, CREATED_AT]
- America/New_York
- UTC
```

#### Type Conversion

| Operator | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `integer` | string or numeric | integer | Convert to integer |
| `float` | string | float | Convert to float |
| `text` | 1 expression | text | Convert to text |

```yaml
- integer
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, PRODUCTS, PRICE]
```

#### Conditional

| Operator | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `case` | pairs of [condition, value], optional default expression | value type | Conditional expression (if/then/else). The default value is supplied as a 4th positional argument. |
| `if` | same as `case` | value type | Alias for `case` |
| `coalesce` | 2+ expressions | first non-null type | First non-null value |

```yaml
# Case expression
expressions:
- - case
  - "lib/expression-name": Price Tier
  - - - - ">"
        - {}
        - - field
          - {}
          - [Sample Database, PUBLIC, PRODUCTS, PRICE]
        - 100
      - Premium
    - - - "<="
        - {}
        - - field
          - {}
          - [Sample Database, PUBLIC, PRODUCTS, PRICE]
        - 20
      - Budget
  - Standard  # default (4th positional arg)

# Coalesce
- coalesce
- {}
- - field
  - {}
  - [Sample Database, PUBLIC, ORDERS, DISCOUNT]
- 0
```

#### Window Functions

Window functions can only be used inside the `aggregation` clause.

| Operator | Arguments | Returns | Description |
|----------|-----------|---------|-------------|
| `offset` | expression, n | same type | Value from n rows before (negative) or after (positive). |

```yaml
aggregation:
- - sum
  - {}
  - - field
    - base-type: type/Float
    - [Sample Database, PUBLIC, ORDERS, TOTAL]
- - offset
  - {}
  - - sum
    - {}
    - - field
      - base-type: type/Float
      - [Sample Database, PUBLIC, ORDERS, TOTAL]
  - -1
```

---

## Native Query

Native queries use plain SQL with Metabase template tags for dynamic values.

### Structure

```yaml
"lib/type": mbql/query
database: Sample Database
stages:
- "lib/type": mbql.stage/native
  native: SELECT * FROM PRODUCTS
  template-tags: []
```

### Template Tags

Template tags are placeholders in native SQL queries (`{{tag_name}}`) that become interactive filters or dynamic references. They are defined in the `template-tags` list, where each tag's `name` must be unique within the list.

#### Common Properties

All template tags share these properties:

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `type` | string | Yes | Tag type: `text`, `number`, `date`, `boolean`, `dimension`, `temporal-unit`, `card`, `snippet`, `table` |
| `name` | string | Yes | Tag name — must match the `{{name}}` in the SQL and be unique within `template-tags` |
| `id` | string | Yes | UUID identifier |
| `display-name` | string | Yes | Label shown in the UI |

---

### `text`

A string variable. Metabase wraps the value in single quotes in the compiled SQL.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `default` | string | No | Default value |
| `required` | boolean | No | Whether a value must be provided |

```yaml
native:
  query: "SELECT * FROM PRODUCTS WHERE CATEGORY = {{category}}"
  template-tags:
    - type: text
      name: category
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Category
      default: Widget
      required: true
```

Compiled SQL (value `Widget`): `SELECT * FROM PRODUCTS WHERE CATEGORY = 'Widget'`

---

### `number`

A numeric variable. The value is inserted as-is (no quoting).

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `default` | number | No | Default value |
| `required` | boolean | No | Whether a value must be provided |

```yaml
native:
  query: "SELECT * FROM PRODUCTS WHERE PRICE > {{min_price}}"
  template-tags:
    - type: number
      name: min_price
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Minimum Price
      default: null
```

Compiled SQL (value `50`): `SELECT * FROM PRODUCTS WHERE PRICE > 50`

---

### `date`

A date variable. The value is wrapped in single quotes.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `default` | string | No | Default date value (ISO format) |
| `required` | boolean | No | Whether a value must be provided |

```yaml
native:
  query: "SELECT * FROM ORDERS WHERE CREATED_AT > {{after_date}}"
  template-tags:
    - type: date
      name: after_date
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: After Date
      default: null
```

Compiled SQL (value `2024-01-01`): `SELECT * FROM ORDERS WHERE CREATED_AT > '2024-01-01'`

---

### `boolean`

A boolean variable. Metabase replaces the tag with `1 = 1` (true) or `1 <> 1` (false). When no value is provided, defaults to `1 = 1`.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `default` | boolean | No | Default value |
| `required` | boolean | No | Whether a value must be provided |

```yaml
native:
  query: "SELECT * FROM PRODUCTS WHERE {{is_active}}"
  template-tags:
    - type: boolean
      name: is_active
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Is Active
      default: true
```

Compiled SQL (true): `SELECT * FROM PRODUCTS WHERE 1 = 1`
Compiled SQL (false): `SELECT * FROM PRODUCTS WHERE 1 <> 1`

---

### `dimension`

A field filter that maps a template tag to a specific database field. Metabase generates smart filter widgets (date pickers, category dropdowns) and replaces the tag with the appropriate SQL expression. The tag must be used in a `WHERE` clause context.

When no value is provided, the entire `WHERE {{tag}}` clause is omitted (the query runs unfiltered).

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `field-id` | array | Yes | Field FK of the field to filter (see [Field References](#field-references)). Older exports have a `dimension` field clause `[field, options, Field FK]` instead, which is still accepted. |
| `widget-type` | string | Yes | Filter widget type — any value from [Parameter Types](#parameter-types) |
| `default` | any | No | Default filter value |
| `required` | boolean | No | Whether a value must be provided |
| `options` | map | No | Options appended to the generated filter clause (e.g., `{case-sensitive: false}`) |

```yaml
native:
  query: "SELECT * FROM PRODUCTS WHERE {{category_filter}}"
  template-tags:
    - type: dimension
      name: category_filter
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Category
      field-id:
      - Sample Database
      - PUBLIC
      - PRODUCTS
      - CATEGORY
      widget-type: string/=
      default: null
```

Compiled SQL (`widget-type: string/=`, value `Widget`): `SELECT * FROM PRODUCTS WHERE CATEGORY = 'Widget'`

Compiled SQL (`widget-type: date/range`, value `2024-01-01~2024-12-31`): `SELECT * FROM ORDERS WHERE CREATED_AT >= '2024-01-01' AND CREATED_AT < '2025-01-01'`

---

### `temporal-unit`

A temporal grouping variable. Metabase replaces the tag with a `DATE_TRUNC(unit, column)` expression. The user selects a temporal granularity (month, quarter, year, etc.) from a dropdown.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `field-id` | array | Yes | Field FK of the temporal column to group. Older exports have a `dimension` field clause `[field, options, Field FK]` instead, which is still accepted. |
| `default` | string | No | Default temporal unit (e.g., `month`) |
| `alias` | string | No | Overrides the SQL column name used inside the generated expression. By default Metabase uses the column name of `field-id` (e.g., `CREATED_AT`). When the SQL uses a table alias, set `alias` to match so the generated expression references the correct name. |

Without `alias` — Metabase uses the column name of `field-id` (`CREATED_AT`):

```yaml
native:
  query: "SELECT {{created_at}} AS created_at, COUNT(*) FROM ORDERS GROUP BY {{created_at}}"
  template-tags:
    - type: temporal-unit
      name: created_at
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Created At
      default: month
      field-id:
      - Sample Database
      - PUBLIC
      - ORDERS
      - CREATED_AT
```

Compiled SQL (value `month`): `SELECT DATE_TRUNC('month', CREATED_AT) AS created_at, COUNT(*) FROM ORDERS GROUP BY DATE_TRUNC('month', CREATED_AT)`

With `alias` — when the query uses a table alias (`o`), set `alias` so the generated expression uses `o.CREATED_AT` instead of the fully-qualified column name:

```yaml
native:
  query: "SELECT {{created_at}} AS created_at, COUNT(*) FROM ORDERS o GROUP BY {{created_at}}"
  template-tags:
    - type: temporal-unit
      name: created_at
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Created At
      default: month
      alias: o.CREATED_AT
      field-id:
      - Sample Database
      - PUBLIC
      - ORDERS
      - CREATED_AT
```

Compiled SQL (value `month`): `SELECT DATE_TRUNC('month', o.CREATED_AT) AS created_at, COUNT(*) FROM ORDERS o GROUP BY DATE_TRUNC('month', o.CREATED_AT)`

---

### `card`

Reference a saved card (question) as a CTE subquery using `{{#<numeric_id>-<slug>}}` syntax. The SQL template uses the card's numeric ID; the `card-id` property stores the card's entity_id (NanoID) for portability. Metabase replaces the tag with the card's query wrapped in a `WITH` clause.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `card-id` | string | Yes | Card FK (entity_id of the referenced card) |

Note: `default` and `required` are not applicable for card tags.

```yaml
native:
  query: "SELECT * FROM {{#42-products_question}} WHERE PRICE > 50"
  template-tags:
    - type: card
      name: "#42-products_question"
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Products Question
      card-id: f1C68pznmrpN1F5xFDj6d
```

Compiled SQL (assuming the card's query is `SELECT * FROM PUBLIC.PRODUCTS`):

```sql
WITH products_question AS (SELECT * FROM PUBLIC.PRODUCTS)
SELECT * FROM products_question WHERE PRICE > 50
```

---

### `snippet`

Reference a reusable SQL snippet using `{{snippet: Snippet Name}}` syntax. Metabase replaces the tag with the snippet's SQL content inline.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `snippet-name` | string | Yes | Name of the snippet |
| `snippet-id` | string | No | Snippet FK (entity_id of the snippet) |

Note: `default` and `required` are not applicable for snippet tags.

```yaml
native:
  query: "SELECT * FROM ORDERS WHERE {{snippet: Active Order Filter}}"
  template-tags:
    - type: snippet
      name: "snippet: Active Order Filter"
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: "Snippet: Active Order Filter"
      snippet-name: Active Order Filter
      snippet-id: xK7mPqR2sT4uVwXyZ9a1b
```

Compiled SQL (snippet content: `STATUS = 'active' AND TOTAL > 0`):

```sql
SELECT * FROM ORDERS WHERE STATUS = 'active' AND TOTAL > 0
```

---

### `table`

Reference a table dynamically. The user selects a table from a dropdown and Metabase replaces the tag with the fully qualified table name.

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `table-id` | array | Yes | Table FK `[database, schema, table]` |
| `emit-alias` | boolean | No | Whether to emit the table name as an alias |

```yaml
native:
  query: "SELECT * FROM {{source_table}}"
  template-tags:
    - type: table
      name: source_table
      id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
      display-name: Source Table
      table-id:
      - Sample Database
      - PUBLIC
      - PRODUCTS
```

Compiled SQL (with `PUBLIC.PRODUCTS` selected): `SELECT * FROM PUBLIC.PRODUCTS`

---

## Visualization Settings

Visualization settings control how query results are displayed. They are stored in the `visualization_settings` field of Cards and DashboardCards. DashboardCard visualization settings override the card's own settings and can additionally include click behaviors.

### Common Settings

| Setting | Type | Description |
|---------|------|-------------|
| `column_settings` | map | Per-column formatting keyed by column reference string |
| `"dashcard.background"` | boolean | Show/hide dashcard background (dashcards only) |

### Custom Visualization Settings

Apply to `custom:<identifier>` displays. A [Custom Viz Plugin](#custom-viz-plugin) defines its own settings in its bundle; each is stored under the key `custom:<identifier>:<setting>`, namespaced by the plugin's identifier so two plugins' settings can't collide (which is why an identifier can't contain `:`). Host settings such as `column_settings` keep their usual keys. Dashcard overrides use the same keys.

| Setting                           | Type | Description                                                                          |
| --------------------------------- | ---- | ------------------------------------------------------------------------------------ |
| `"custom:<identifier>:<setting>"` | any  | A setting the plugin `<identifier>` defines, with the value shape the plugin expects |


### Graph Settings

Apply to `line`, `bar`, `area`, `combo`, `scatter`, `waterfall`, `row`, `boxplot` displays.

| Setting | Type | Description |
|---------|------|-------------|
| `"graph.show_values"` | boolean | Show values on data points |
| `"graph.label_values_frequency"` | string | Value label frequency: `"fit"`, `"all"` |
| `"graph.show_stack_values"` | string | `"total"`, `"individual"`, `"all"` |
| `"graph.x_axis.title_text"` | string | X-axis title |
| `"graph.x_axis.scale"` | string | `"ordinal"`, `"histogram"`, `"timeseries"`, `"linear"`, `"pow"`, `"log"` |
| `"graph.x_axis.axis_enabled"` | boolean/string | `true`, `false`, `"compact"`, `"rotate-45"`, `"rotate-90"` |
| `"graph.y_axis.title_text"` | string | Y-axis title |
| `"graph.y_axis.scale"` | string | `"linear"`, `"pow"`, `"log"` |
| `"graph.y_axis.auto_range"` | boolean | Auto-scale Y axis |
| `"graph.y_axis.min"` | number | Y-axis minimum (when auto_range is false) |
| `"graph.y_axis.max"` | number | Y-axis maximum |
| `"graph.show_goal"` | boolean | Show goal line |
| `"graph.goal_value"` | number | Goal line value |
| `"graph.goal_label"` | string | Goal line label |
| `"graph.show_trendline"` | boolean | Show trend line |
| `"graph.dimensions"` | array | Dimension column names |
| `"graph.metrics"` | array | Metric column names |
| `"graph.series_order"` | array | Series display order |
| `"graph.max_categories_enabled"` | boolean | Limit number of categories |
| `"graph.max_categories"` | number | Maximum categories shown |
| `"graph.other_category_aggregation_fn"` | string | `"sum"`, `"avg"`, `"min"`, `"max"` |
| `"stackable.stack_type"` | string | `null`, `"stacked"`, `"normalized"` |

### Series Settings

Per-series overrides keyed by series name:

```yaml
series_settings:
  Revenue:
    display: line
    color: "#509EE3"
    "line.style": solid           # "solid", "dashed", "dotted"
    "line.size": normal           # "S", "M", "L"
    "line.interpolate": linear    # "linear", "cardinal", "step-before", "step-after"
    "line.missing": interpolate   # "interpolate", "zero", "none"
    "line.marker_enabled": true
    axis: left                    # "left", "right"
    show_series_values: true
```

### Table Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"table.columns"` | array | Column order and visibility — each entry: `{name, enabled}` |
| `"table.column_formatting"` | array | Conditional formatting rules |
| `"table.cell_column"` | string | Column to use for cell values (in pivot mode) |
| `"table.pivot"` | boolean | Enable pivot mode |
| `"table.pivot_column"` | string | Column to pivot on |

### Conditional Formatting

Each rule in `"table.column_formatting"`:

```yaml
table.column_formatting:
- columns:
  - Total
  type: single                    # "single" or "range"
  operator: ">"                   # "=", "!=", "<", ">", "<=", ">=", "is-null", "not-null"
  value: 100
  color: "#84BB4C"
  highlight_row: false
- columns:
  - Rating
  type: range
  colors:
  - "#ED6E6E"
  - "#F9CF48"
  - "#84BB4C"
  min_type: custom                # "min", "max", "custom"
  min_value: 1
  max_type: custom
  max_value: 5
```

### Pivot Table Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"pivot_table.column_split"` | object | `{rows: [...column_names], columns: [...column_names], values: [...column_names]}` |
| `"pivot_table.collapsed_rows"` | object | `{rows: [...collapsed_keys], value: []}` |
| `"pivot_table.show_row_totals"` | boolean | Show row totals |
| `"pivot_table.show_column_totals"` | boolean | Show column totals |

### Pie Chart Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"pie.dimension"` | string | Dimension column |
| `"pie.metric"` | string | Metric column |
| `"pie.show_legend"` | boolean | Show legend |
| `"pie.show_total"` | boolean | Show total in center |
| `"pie.percent_visibility"` | string | `"off"`, `"legend"`, `"inside"`, `"both"` |
| `"pie.slice_threshold"` | number | Minimum percentage to show as separate slice |
| `"pie.colors"` | object | Color map keyed by dimension value |

### Scalar / Number Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"scalar.field"` | string | Field to display |
| `"scalar.switch_positive_negative"` | boolean | Invert positive/negative colors |
| `"scalar.compact_primary_number"` | string | `"auto"`, `"yes"`, `"no"` |

### Smart Scalar Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"scalar.comparisons"` | array | Comparison definitions (see below) |

Comparison types:

```yaml
scalar.comparisons:
- id: comp1
  type: previousPeriod            # vs. previous time period
- id: comp2
  type: previousValue             # vs. previous value
- id: comp3
  type: periodsAgo                # vs. N periods ago
  value: 12
- id: comp4
  type: staticNumber              # vs. fixed number
  value: 1000
  label: Target
```

### Gauge Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"gauge.segment_colors"` | array | Segment colors |
| `"gauge.segments"` | array | Gauge segments with `min`, `max`, `color`, `label` |

### Map Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"map.type"` | string | `"region"`, `"pin"`, `"grid"` |
| `"map.latitude_column"` | string | Latitude column name |
| `"map.longitude_column"` | string | Longitude column name |
| `"map.metric_column"` | string | Metric column for coloring |
| `"map.region"` | string | Region map identifier |
| `"map.colors"` | array | Color scale |
| `"map.zoom"` | number | Initial zoom level |
| `"map.center_latitude"` | number | Center latitude |
| `"map.center_longitude"` | number | Center longitude |
| `"map.pin_type"` | string | `"tiles"`, `"markers"`, `"heat"` |

### Funnel Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"funnel.dimension"` | string | Dimension column |
| `"funnel.metric"` | string | Metric column |
| `"funnel.type"` | string | `"funnel"` or `"bar"` |
| `"funnel.rows"` | array | Row order definitions |

### Waterfall Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"waterfall.increase_color"` | string | Color for increases |
| `"waterfall.decrease_color"` | string | Color for decreases |
| `"waterfall.total_color"` | string | Color for total bar |
| `"waterfall.show_total"` | boolean | Show total bar |

### Sankey Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"sankey.source"` | string | Source column |
| `"sankey.target"` | string | Target column |
| `"sankey.value"` | string | Value column |
| `"sankey.node_align"` | string | `"left"`, `"right"`, `"center"`, `"justify"` |
| `"sankey.show_edge_labels"` | boolean | Show labels on edges |

### BoxPlot Settings

| Setting | Type | Description |
|---------|------|-------------|
| `"boxplot.whisker_type"` | string | `"min-max"`, `"tukey"`, `"percentile"` |
| `"boxplot.points_mode"` | string | `"none"`, `"outliers"`, `"all"` |
| `"boxplot.show_mean"` | boolean | Show mean marker |

### Column Settings

Per-column formatting stored in `column_settings`, keyed by column name (e.g., `["name","COLUMN_NAME"]`):

```yaml
column_settings:
  '["name","TOTAL"]':
    number_style: currency
    currency: USD
    currency_style: symbol        # "symbol", "code", "name"
    number_separators: ".,"       # decimal + thousands separator
    decimals: 2
    scale: 1                      # multiply values by this factor
    prefix: ""
    suffix: ""
    column_title: "Total Revenue"
  '["name","CREATED_AT"]':
    date_style: "MMMM D, YYYY"   # moment.js format
    date_separator: "/"
    date_abbreviate: false
    time_enabled: null            # null, "minutes", "seconds", "milliseconds"
    time_style: "h:mm A"         # "HH:mm", "h:mm A", etc.
  '["name","EMAIL"]':
    view_as: link                 # "link", "image", "email", "auto"
    link_text: "Send email"
    link_url: "mailto:{{value}}"
```

### Virtual Card Settings

For dashcards with `card_id: null`:

```yaml
# Heading
visualization_settings:
  virtual_card:
    display: heading
  text: "Section Title"

# Text (markdown)
visualization_settings:
  virtual_card:
    display: text
  text: "**Bold** and _italic_ markdown content"

# Text with parameter placeholders. Each `{{name}}` is wired to a dashboard
# parameter through `parameter_mappings` on the dashcard, with target
# `[text-tag, name]`. At render time the placeholder is replaced with the
# parameter's current value.
visualization_settings:
  virtual_card:
    display: text
  text: "Showing results for {{product_category}}"

# Link (URL)
visualization_settings:
  virtual_card:
    display: link
  link:
    url: "https://example.com"

# Link (entity reference)
visualization_settings:
  virtual_card:
    display: link
  link:
    entity:
      id: f1C68pznmrpN1F5xFDj6d
      model: question              # "question", "dashboard", "collection", "database", "table"

# iFrame
visualization_settings:
  virtual_card:
    display: iframe
  iframe: '<iframe src="https://example.com/embed"></iframe>'

# Placeholder
visualization_settings:
  virtual_card:
    display: placeholder
```

---

## Click Behavior

Click behaviors define what happens when a user clicks on a dashboard card or a specific column within a table. They are stored in `visualization_settings.click_behavior` on dashcards, or per-column in `visualization_settings.column_settings[column].click_behavior`.

### Click Behavior Types

| Type | Description |
|------|-------------|
| `actionMenu` | Default drill-through menu (no explicit config needed) |
| `crossfilter` | Filter the dashboard using the clicked value |
| `link` | Navigate to a URL, question, or dashboard |

### Crossfilter

Maps clicked column values to dashboard parameters to filter other cards:

```yaml
click_behavior:
  type: crossfilter
  parameterMapping:
    a1b2c3d4-uuid-of-param:
      id: a1b2c3d4-uuid-of-param
      source:
        id: CATEGORY
        name: Category
        type: column
      target:
        id: a1b2c3d4-uuid-of-param
        type: parameter
```

### Link to URL

Navigate to an arbitrary URL. Supports template variables:

- `{{column_name}}` — value of the clicked row's column
- `{{filter:parameter_name}}` — dashboard parameter value

```yaml
click_behavior:
  type: link
  linkType: url
  linkTemplate: "https://example.com/orders/{{ORDER_ID}}?status={{filter:status}}"
  linkTextTemplate: "View Order {{ORDER_ID}}"
```

### Link to Dashboard

Navigate to another dashboard, optionally mapping values to the target dashboard's parameters:

```yaml
click_behavior:
  type: link
  linkType: dashboard
  targetId: Q_jD-f-9clKLFZ2TfUG2h     # entity_id of target dashboard
  parameterMapping:
    target-param-uuid:
      id: target-param-uuid
      source:
        id: USER_ID
        name: User ID
        type: column
      target:
        id: target-param-uuid
        type: parameter
```

### Link to Question

Navigate to another question/card:

```yaml
click_behavior:
  type: link
  linkType: question
  targetId: f1C68pznmrpN1F5xFDj6d     # entity_id of target card
  parameterMapping:
    target-dimension:
      id: target-dimension
      source:
        id: PRODUCT_ID
        name: Product ID
        type: column
      target:
        id: target-dimension
        type: dimension
        dimension:
        - dimension
        - - field
          - {}
          - - Sample Database
            - PUBLIC
            - PRODUCTS
            - ID
```

### Parameter Mapping Structure

Each entry in `parameterMapping`:

| Field | Type | Description |
|-------|------|-------------|
| `id` | string | Parameter ID or dimension reference |
| `source` | object | Where the value comes from |
| `source.id` | string | Column name or parameter ID |
| `source.name` | string | Display name |
| `source.type` | string | `"column"` or `"parameter"` |
| `target` | object | Where the value goes |
| `target.id` | string | Target parameter ID or dimension |
| `target.type` | string | `"parameter"`, `"dimension"`, or `"variable"` |
| `target.dimension` | array | Parameter target (same format as dashboard parameter mapping targets — see [Parameter Targets](#parameter-targets)) |

---

## Parameter

A parameter is a filter control on a dashboard or card. Parameters are not standalone entities — they are embedded in the `parameters` array of their parent.

On **dashboards**, parameters define filter controls shown at the top of the dashboard. They are wired to card columns via `parameter_mappings` on each dashcard.

On **cards**, parameters are typically empty `[]` for MBQL queries. For native queries, they expose template tag variables as filter controls.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string | Yes | Unique identifier within the dashboard or card. UUIDs are recommended, but any unique non-empty string is accepted (e.g., `9d9cddd4`). |
| `name` | string | Yes | Display name |
| `slug` | string | Yes | URL-friendly identifier |
| `type` | string | Yes | Filter widget type (see below) |
| `default` | any | No | Default value |
| `required` | boolean | No | Whether a value is required |
| `sectionId` | string | No | Parameter section grouping |
| `temporal_units` | array | No | Allowed temporal units (for `temporal-unit` type) |
| `values_query_type` | string | No | `"list"`, `"search"`, or `"none"` — controls how values are fetched |
| `values_source_type` | string | No | `null`, `"card"`, or `"static-list"` — where values come from |
| `values_source_config` | map | No | Source configuration (see below) |

### Values Source Configuration

When `values_source_type` is `"static-list"`, the config provides inline values:

```yaml
values_source_type: static-list
values_source_config:
  values:
  - [1, "One"]
  - [2, "Two"]
```

When `values_source_type` is `"card"`, the config references a card:

```yaml
values_source_type: card
values_source_config:
  card_id: f1C68pznmrpN1F5xFDj6d
  value_field:
  - field
  - {}
  - - Sample Database
    - PUBLIC
    - PRODUCTS
    - ID
  label_field:
  - field
  - {}
  - - Sample Database
    - PUBLIC
    - PRODUCTS
    - TITLE
```

| Property | Type | Description |
|----------|------|-------------|
| `values` | array | Static list of `[value, label]` pairs (for `static-list`) |
| `card_id` | string | Card entity_id to source values from (for `card`) |
| `value_field` | array | Field clause for extracting values from card results |
| `label_field` | array | Field clause for extracting display labels from card results |

### Parameter Types

| Type | Description |
|------|-------------|
| `string/=` | String equals |
| `string/!=` | String not equals |
| `string/contains` | String contains |
| `string/does-not-contain` | String does not contain |
| `string/starts-with` | String starts with |
| `string/ends-with` | String ends with |
| `number/=` | Number equals |
| `number/!=` | Number not equals |
| `number/>=` | Number greater than or equal |
| `number/<=` | Number less than or equal |
| `number/between` | Number between |
| `date/single` | Single date |
| `date/range` | Date range |
| `date/month-year` | Month and year |
| `date/quarter-year` | Quarter and year |
| `date/relative` | Relative date (e.g., "last 7 days") |
| `date/all-options` | All date filter options |
| `boolean/=` | Boolean equals |
| `temporal-unit` | Temporal unit selector |
| `none` | No filter widget (unconfigured) |

### sectionId

The `sectionId` property restricts which columns are available for mapping in the UI. It is optional — when omitted, Metabase infers it from the parameter type.

| sectionId | Available columns | Typical parameter types |
|-----------|-------------------|------------------------|
| `string` | Text columns | `string/=`, `string/!=`, `string/contains`, etc. |
| `number` | Numeric columns | `number/=`, `number/!=`, `number/between`, etc. |
| `date` | Date/time columns | `date/single`, `date/range`, `date/relative`, etc. |
| `boolean` | Boolean columns | `boolean/=` |
| `temporal-unit` | Temporal unit selector | `temporal-unit` |
| `id` | Only PK and FK columns | `number/=` or `string/=` with `sectionId: id` |
| `location` | Only location columns (country, city, etc.) | `string/=` with `sectionId: location` |

Use `sectionId: id` to make a `number/=` or `string/=` parameter map only to primary key and foreign key columns. Use `sectionId: location` to restrict mapping to location-typed columns.

### Parameter Targets

Parameter targets specify which column or variable a parameter maps to. The outer wrapper is `dimension`, `variable`, or `text-tag`:

- **`dimension`** — for MBQL column references (`field`, `expression`) and for native template tags of type `dimension` or `temporal-unit`
- **`variable`** — for native template tags of type `text`, `number`, `date`, or `boolean`
- **`text-tag`** — for placeholders inside text/heading virtual cards (see [Virtual Card Settings](#virtual-card-settings))

An optional third element `{stage-number: N}` or `null` can specify which query stage the target belongs to (0 = first stage).

**Important:** Field and expression references inside parameter targets use **legacy format** (`[field, Field-FK, null-or-options]`, `[expression, name]`), not pMBQL format. This differs from references inside `dataset_query.stages`, which use pMBQL format (`[field, options, Field-FK]`).

**MBQL — field reference:**

```yaml
target:
- dimension
- - field
  - - Sample Database
    - PUBLIC
    - PRODUCTS
    - CATEGORY
  - null
```

**MBQL — multi-stage field reference (column name, not Field FK):**

```yaml
target:
- dimension
- - field
  - CATEGORY
  - null
- stage-number: 1
```

**MBQL — expression reference:**

```yaml
target:
- dimension
- - expression
  - Profit
```

**Native — field filter (`dimension`) or time grouping (`temporal-unit`) template tag:**

```yaml
target:
- dimension
- - template-tag
  - category_filter
```

**Native — other template tags (`text`, `number`, `date`, `boolean`):**

```yaml
target:
- variable
- - template-tag
  - min_price
```

**Text card placeholder:**

```yaml
target:
- text-tag
- product_category
```

---

## Collection

A collection is a folder-like container for organizing cards, dashboards, and other entities. Collection hierarchy is reflected in the directory structure.

> **Critical:** Subcollections **must** set `parent_id` to the `entity_id` of their parent collection. Without `parent_id`, a collection is treated as a root-level collection regardless of where its file is located on disk. All items inside a collection (cards, dashboards, documents, etc.) **must** set their `collection_id` to that collection's `entity_id` to appear within it.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Collection name |
| `entity_id` | string | Yes | NanoID identifier |
| `serdes/meta` | array | Yes | Identity path with `model: Collection` |
| `description` | string | No | Description |
| `slug` | string | No | URL-friendly name |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `archived_directly` | boolean | No | Archived directly vs. inherited |
| `type` | string | No | `null`, `"instance-analytics"`, `"trash"`, `"tenant-specific-root-collection"`, or a Library type: `"library"`, `"library-data"`, `"library-metrics"`, `"library-dashboards"` |
| `namespace` | string | No | `null`, `"transforms"`, `"snippets"`, `"data-actions"`, `"data-apps"`, `"shared-tenant-collection"`, or `"tenant-specific"` |
| `authority_level` | string | No | `null` or `"official"` |
| `parent_id` | string | No | Collection FK (entity_id of parent). **Must** be set for subcollections; `null`/omitted = root-level collection |
| `personal_owner_id` | string | No | User FK (email) for personal collections |
| `is_sample` | boolean | No | Sample collection flag |
| `created_at` | string | No | ISO 8601 timestamp |

### Example

**Root collection:**

```yaml
name: Minimal
entity_id: cOlMiNiMaL000ExAmPlx2
slug: minimal
serdes/meta:
- model: Collection
```

**Subcollection** (with `parent_id`):

```yaml
name: Reports
entity_id: cOlRePorTs000ExAmPlx2
parent_id: cOlMiNiMaL000ExAmPlx2
serdes/meta:
- model: Collection
```

### Library

The Library is a root collection of type `library` with fixed subcollections: Data (`library-data`, tables), Metrics (`library-metrics`, metrics) and Dashboards (`library-dashboards`, dashboards and their questions). Metabase creates them with fixed entity IDs, so every instance exports the same ones:

```yaml
name: Dashboards
entity_id: librarylibrarydashbrd
slug: dashboards
type: library-dashboards
parent_id: librarylibrarylibrary
serdes/meta:
- model: Collection
is_remote_synced: true
```

---

## Card

A card represents a Question, Model, or Metric in Metabase. Cards are the primary way to save and share queries. Each card holds a `dataset_query` — see [MBQL Query](#mbql-query) and [Native Query](#native-query).

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Card name |
| `entity_id` | string | Yes | NanoID identifier |
| `display` | string | Yes | Visualization type (see below): a built-in display type, or `custom:<identifier>` |
| `creator_id` | string | Yes | User FK (email) |
| `dataset_query` | object | Yes | Query definition — MBQL or native |
| `visualization_settings` | map | Yes | Display settings (can be empty `{}`) |
| `serdes/meta` | array | Yes | Identity path with `model: Card` |
| `description` | string | No | Description |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `archived_directly` | boolean | No | Archived directly vs. inherited |
| `type` | string | No | `"question"`, `"model"`, or `"metric"` |
| `collection_id` | string | No | Collection FK (entity_id). **Set this to place the card in a collection**; `null`/omitted = root collection. When `dashboard_id` or `document_id` is set, must match the parent's `collection_id` |
| `collection_position` | integer | No | Position within collection |
| `collection_preview` | boolean | No | Show preview in collection (default: `true`) |
| `dashboard_id` | string | No | Dashboard FK (entity_id). Card's `collection_id` must match the dashboard's `collection_id` |
| `document_id` | string | No | Document FK (entity_id). Card's `collection_id` must match the document's `collection_id` |
| `database_id` | string | No | Database FK (database name). Only included when not derivable from `dataset_query` (e.g., empty query); re-derived from the query on import when present. |
| `parameters` | array | No | Card parameters (see [Parameter](#parameter)) |
| `parameter_mappings` | array | No | Unused, always empty `[]` |
| `result_metadata` | array | No | Query result column metadata |
| `enable_embedding` | boolean | No | Embedding enabled |
| `embedding_params` | map | No | Embedding parameter config |
| `embedding_type` | string | No | `null`, `"static-legacy"`, `"guest-embed"` |
| `public_uuid` | string | No | Public sharing UUID |
| `made_public_by_id` | string | No | User FK (email) |
| `metabase_version` | string | No | Metabase version that created the card |
| `card_schema` | integer | No | Internal card schema version |
| `created_at` | string | No | ISO 8601 timestamp |

### Display Types

`table`, `bar`, `line`, `area`, `row`, `pie`, `scalar`, `smartscalar`, `combo`, `pivot`, `funnel`, `map`, `scatter`, `waterfall`, `progress`, `gauge`, `object`, `list`, `heading`, `text`, `link`, `iframe`, `action`, `sankey`, `boxplot`, `number`.

A card rendered by a [Custom Viz Plugin](#custom-viz-plugin) has `display: custom:<identifier>`, where `<identifier>` is the plugin's identifier (e.g., `custom:thumbs`). The plugin need not be in the repository: it may be installed on the instance directly. Its settings are stored under `custom:<identifier>:<setting>` keys (see [Custom Visualization Settings](#custom-visualization-settings)).

### Card Parameters

Card parameters define what filter inputs the card accepts. For MBQL queries, `parameters` is typically empty `[]`. For native queries, card parameters expose template tag variables as filter controls with the same shape as dashboard parameters (see [Parameter](#parameter)).

### Example

```yaml
name: Products question
entity_id: f1C68pznmrpN1F5xFDj6d
display: table
creator_id: internal@metabase.com
type: question
dataset_query:
  "lib/type": mbql/query
  database: Sample Database
  stages:
  - "lib/type": mbql.stage/mbql
    source-table:
    - Sample Database
    - PUBLIC
    - PRODUCTS
visualization_settings: {}
collection_id: M-Q4pcV0qkiyJ0kiSWECl
parameters: []
parameter_mappings: []
serdes/meta:
- model: Card
```

---

## Action

An action writes to a database or, as an HTTP action, calls an external HTTP API. A **query** action runs parameterized native SQL; without a model it lives in the data actions namespace (its root, exported under `collections/data_actions/`, or a data actions collection), set by `collection_id`, and its permissions follow that collection. An **implicit** action creates, updates, or deletes one row of a table: without a model, the table its `implicit` entry names, in the same collections as a query action or in a data app's collection; with a model, the model card's table. A data app's collection holds only implicit actions on a table, and a data app never runs a query action: it writes through those implicit actions and the implicit and HTTP actions its `allowed_actions` lists. Attaching any action to a model (`model_id`) is **deprecated**: it remains only for actions made before actions had their own collection. Author actions without a `model_id`.

An action is exported with its collection, like a card, under that collection's namespace folder (`collections/main/…`, `collections/data_actions/…`, `collections/data_apps/…`); the data actions root is `collections/data_actions/{slug}.yaml`. Older exports kept them under a top-level `actions/` directory, which import still reads. Exactly one of the nested `implicit` and `query` arrays holds the action's definition, the one its `type` names; the other is empty. An HTTP action has neither.

An **HTTP action** (`type: http_action`) calls an external HTTP API on behalf of a data app's user. Like a query action without a model, it lives in the data actions namespace: its root, exported as `collections/data_actions/{slug}.yaml`, or a data actions collection, never a regular collection or a data app's. Its `http_action` map names the **service** it calls (see [Service](#service)) by entity id and adds the specifics of its call: typed parameters, the method, the path after the service's URL, headers, query and body, and how it reads the response where it differs from its service. The two are merged when the action runs, so a change to a service reaches every action of it. A service that this Metabase doesn't have still lets the action import, and the action is reported as broken until the service comes.

Its `name` starts with a letter and holds only letters, digits and underscores, since a data app's generated types use it as a key, and Metabase refuses a name that another HTTP action has, ignoring case. Its file is that name in lower case (`requestDiscount` is `requestdiscount.yaml`). The file holds `name`, `description`, `entity_id`, `collection_id` in a folder, `type`, the definition map and `serdes/meta`, and none of `query`, `implicit`, `parameters`, `parameter_mappings`, `visualization_settings`, `model_id` or `public_uuid`, which Metabase refuses.

A data app runs an HTTP action for a viewer only when the app lists the action in its `allowed_actions` (see Data App) and one of the viewer's groups can read the action's collection, or the data actions root for an action there. Those permissions are instance configuration and aren't part of the representation. Metabase removed the old action type `http`, and an import skips a file of it.

Secrets and variables belong to a service and are instance configuration: an HTTP action's `{{secrets.*}}` and `{{variables.*}}` placeholders name those of its service, and no file holds their values, so a file carries no credential. An action sends a secret only in a header: Metabase refuses a `{{secrets.*}}` in its `path`, `query` or `body`, on import too, since a service can keep those where others read them (see [Service](#service) for how secrets and variables differ).

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Action name |
| `entity_id` | string | Yes | NanoID identifier |
| `type` | string | Yes | `"query"`, `"implicit"` or `"http_action"` |
| `serdes/meta` | array | Yes | Identity path with `model: Action` |
| `collection_id` | string | No | Collection FK (entity_id); `null`/omitted for the data actions root. An action without a model goes only in the data actions root, a data actions collection, or, for an implicit action on a table, a data app's collection; an action with a model is always in its model's collection. An HTTP action goes only in the data actions root or a data actions collection |
| `model_id` | string | No | **Deprecated.** Card FK (entity_id) of the model the action is attached to. Omit it, or leave it `null`; an implicit action without one names its table instead |
| `query` | array | No | `[{database_id, dataset_query}]` when `type` is `query`, otherwise `[]`. `database_id` is a Database FK that Metabase derives from `dataset_query` on import, so omit it when authoring; `dataset_query` is a [Native Query](#native-query) whose template tags the parameters target |
| `implicit` | array | No | `[{kind, table_id}]` when `type` is `implicit`, otherwise `[]`. `kind`: `row/create`, `row/update`, `row/delete`, `bulk/create`, `bulk/update`, `bulk/delete`. `table_id` is a Table FK `[database, schema, table]`, required without a `model_id`, omitted or `null` with one; the table must have exactly one primary key, and be published to the Library for an action in a data app's collection; a table missing on import is created as a stub |
| `http_action` | map | When `type` is `http_action` | The definition of an HTTP action (see [HTTP actions](#http-actions)) |
| `parameters` | array | No | The action's inputs (an HTTP action has none: Metabase computes them from its definition): `id`, `type`, and for a query action a `target` on one of its template tags (see [Parameter Targets](#parameter-targets)), plus optional `name`, `slug`, `required`. An implicit action's parameters are computed from its table's fields (without sensitive and retired ones) or its model's, so they are stored empty `[]` |
| `parameter_mappings` | array | No | Unused, usually empty `[]` |
| `visualization_settings` | map | No | The action's form (see below) |
| `creator_id` | string | No | User FK (email). An HTTP action's file omits it: git records who wrote it |
| `description` | string | No | Description |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `archived_directly` | boolean | No | Archived directly vs. inherited |
| `public_uuid` | string | No | Public sharing UUID |
| `made_public_by_id` | string | No | User FK (email) |
| `created_at` | string | No | ISO 8601 timestamp |

### HTTP actions

**`http_action`** map:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `service` | string | Yes | The entity id of the service the action calls (see [Service](#service)) |
| `parameters` | array | No | Typed inputs, checked on the server before the call. Each has a `slug` (a letter, then letters, digits and underscores) and a `type`: `string`, `integer`, `number`, `boolean`, `date`, `datetime`, `enum` or `list`. Optional fields: `name`, `description`, `required`, `default`, and `hidden` (not shown to the caller and fixed to its `default`, which it needs). `min` and `max` apply to `integer` and `number`, `max_length` to `string` (a string without one is capped at 65536 characters), and `values` (at least one) is required for `enum`. `date` and `datetime` values are ISO 8601 strings. A `list` takes `items` (required), a map with the item `type` (`string`, `integer`, `number`, `date`, `datetime` or `enum`, never `boolean` or `list`) and that type's limits (`max_length`, `min`, `max` or `values`); `min_items` and `max_items` (integers from 0 to 1000) bound its length, and without `max_items` a list holds at most 100 items. Its `default` is an array of strings and numbers. A list in a whole JSON value is an array; in a whole query or form value it repeats the key, once per item; inside other text its items are joined with commas. Metabase checks what the schema can't: slugs are unique and every `{{params.*}}` names one, `min_items` is at most `max_items` (or 100 without it), and each `default` is within its parameter's limits (a list's items against the item type) |
| `request` | map | Yes | What the action adds to its service's request |
| `response` | map | No | How the response is read, where it differs from the service's |

`request`:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `method` | string | Yes | `GET`, `POST`, `PUT`, `PATCH` or `DELETE`. A `GET` has no body |
| `path` | string | No | A template appended to the service's `url`: empty (the default), or a `/` and more but not `//`, with no query or fragment, so that an action can't send its service's secrets to another host |
| `headers` | map | No | Header name, an HTTP token (RFC 9110: no spaces, colons or line breaks), to a template that holds no line break, added to the service's headers. A name equal to one of the service's, ignoring case, replaces it. Metabase refuses two names that are equal ignoring case |
| `query` | map | No | Query parameter name to template; a service's URL has no query. A list value repeats the key, and an optional value that is missing drops it |
| `body` | map | No | `{type, content}`: `json` (any JSON value but null), `form` (a map of name to template), `text` (one template), or `none` (the default). Or `{type: graphql, query, variables}`: `query` is a non-empty string sent as written, and never templated; `variables` is an optional map of GraphQL variables, filled in as a `json` body's content is. It is sent as `{"query": ..., "variables": ...}` |
| `timeout_ms` | integer | No | 1 to 30000; replaces the service's, which defaults to 10000 |

Templates use `{{namespace.name}}` placeholders and `[[optional]]` blocks. The namespaces are `params.*` (validated values, defaults applied), `user.*` (`id`, `email`, `first_name`, `last_name`, `groups`), `variables.*`, `secrets.*`, `request.id` (an idempotency key), `app.slug`, `app.entity_id` and `action.entity_id`. `secrets.*` and `variables.*` name those of the action's service. A value is rendered once and never parsed again.

The identity that `sign_identity` sends is a JWT, signed with HS256 and the instance's JWT SSO shared secret, which the service verifies with the same secret. It is valid for 60 seconds and holds the user's email, first name, last name and group names, under the claim names that JWT SSO reads (`email`, `first_name`, `last_name` and `groups` by default), their tenant's slug when tenants are on (`@tenant` by default), and `sub`, their Metabase user id. Its other claims bind it to the one request: `iss` (the site URL), `aud` (the request's origin), `htm` (the method), `htu` (the URL without its query), `app` (the data app's slug), `action` (the action's entity id), `jti` (the request's `request.id`), `iat` and `exp`. It also carries `metabase/token_use: http-action-identity`, and JWT login refuses a token with it, so the identity can't sign anyone in to Metabase. Only the service decides whether it is sent (see [Service](#service)): an action's `request` can't have `sign_identity`. An action whose service sends it needs JWT SSO with its shared secret set, and fails with `not-configured` otherwise.

Escapes: in a run of backslashes right before `{{`, `}}`, `[[` or `]]`, each `\\` is one backslash, and an odd last `\` makes the pair literal text, so `\{{` is the text `{{` and `\\{{params.n}}` is a backslash followed by the value. Backslashes anywhere else stay as written. A lone `}}` or `]]` is text without an escape. An unescaped lone `{{` or `[[` is refused. In YAML, plain, single-quoted and block (`|`) scalars keep the backslash (`text: 'Use \{{name}} as is'`); a double-quoted scalar needs `\\{{`. JSON is `"\\{{"`. A `graphql` `query` is not template text, so nothing in it is escaped, but text in it that names a placeholder of a known namespace (`{{params.x}}`) is refused: pass values as `$name` through the body's `variables`. Only Metabase reads the escapes, checks that a `query` is valid GraphQL that names no placeholder, and applies the GraphQL defaults below.

`response`, each of whose keys replaces the service's key of the same name, except `cache`, which only narrows the service's:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `success_status` | array | No | Statuses that count as success, 100 to 599; any 2xx when omitted |
| `error_message` | string | No | Path of the error message in a JSON error body. Without it, or when it finds no text, a `text/plain` body of up to 500 characters is the message, such as `Not found`; otherwise Metabase writes its own, such as `The request failed with status 404` |
| `failure_when` | array | No | Conditions that make a response with a success status a failure; any match fails it. Each is `{path}` (matches a value that isn't missing, null, `false`, `""`, `[]` or `{}`), `{path, equals}` (matches a value that equals `equals` as JSON; `equals` can't be null) or `{path, absent: true}` (matches a path that finds nothing or a null). `equals` and `absent` can't both be set. An action without it that sends a `graphql` body uses `[{path: errors}]`, and without `error_message` uses `errors[0].message`; an action's own list replaces the default, and `[]` means no conditions |
| `result` | map | No | The only fields that reach the caller, by name. A value is a type (`string`, `integer`, `number`, `boolean`, `json`), which reads the top-level field of that name, or `{type, path}`, or `{type: enum, values, path}` |
| `cache` | `false` or map | No | Narrows the service's cache, which applies to the action when it doesn't set one: `false` keeps no result, and `{ttl_seconds}`, an integer from 1 to 3600, lowers the service's TTL. A failure is never kept |

The schema can't check the rules of `cache` that need the service, which Metabase checks when the action is saved: a `ttl_seconds` on an action of a service that doesn't cache, or one higher than the service's (an equal one is allowed), and, for an action that keeps a result, a `{{request.id}}` anywhere in the merged request (every run's key differs, so nothing could be reused) or a write: a GraphQL `mutation` or `subscription`, or `PUT`, `PATCH` and `DELETE`, which the schema refuses with a TTL. So an action that writes to a service that caches sets `cache: false`. A service changed later never makes its actions invalid: a TTL above the service's new one uses the service's, and a service that stops caching gives its actions no cache.

A path is `a.b`, `a[0]` or `a['x.y']`, with no filters or wildcards. A name of digits only needs brackets: `errors[0]`, not `errors.0`.

**A data actions folder** (`collections/data_actions/crm.yaml`):

```yaml
name: CRM
namespace: data-actions
entity_id: cRmAcTiOnS0ExAmPlE0x1
serdes/meta:
- model: Collection
```

**HTTP action in that folder** (`collections/data_actions/crm/requestdiscount.yaml`), an action of the service `services/crm.yaml` (see [Service](#service)):

```yaml
name: requestDiscount
description: Send a discount request to the CRM for approval
entity_id: 2cfpNUk0Pb5sItOz4jVAg
collection_id: cRmAcTiOnS0ExAmPlE0x1
type: http_action
http_action:
  service: cRmSeRvIcE0ExAmPlE0x1
  parameters:
  - slug: deal_id
    type: integer
    required: true
  - slug: discount_pct
    type: number
    required: true
    min: 0
    max: 50
  - slug: reason
    type: string
    max_length: 500
  - slug: priority
    type: enum
    values: [low, normal, high]
    default: normal
  request:
    method: POST
    path: "/api/v2/deals/{{params.deal_id}}/discounts"
    headers:
      X-Idempotency-Key: "{{request.id}}"
    query:
      source: metabase
    body:
      type: json
      content:
        discount: "{{params.discount_pct}}"
        reason: "{{params.reason}}"
        priority: "{{params.priority}}"
        requested_by: { id: "{{user.id}}", email: "{{user.email}}" }
    timeout_ms: 10000
  response:
    success_status: [201]
    result:
      request_id: { path: id, type: string }
      status: { type: enum, values: [approved, pending_approval] }
      approved_by: string
serdes/meta:
- model: Action
```

**HTTP action that reads GraphQL** (`collections/data_actions/listprojects.yaml`), of the Linear service that Metabase ships: a `graphql` body, the default failure condition listed out, and a cache of a minute, lower than the service's five. See also `collections/data_actions/crm/getdeal.yaml` for a cached `GET`, and `collections/data_actions/echotypes.yaml` for every parameter type.

**HTTP action of a service that Metabase ships** (`collections/data_actions/posttoslack.yaml`, at the data actions root): it names the Slack service by its fixed entity id, and the service sends the bot token and fails on Slack's `200 {ok: false, error}`:

```yaml
name: postToSlack
description: Post a message to the support channel
entity_id: sLaCkPoStMeSsAgE0ExA1
type: http_action
http_action:
  service: IV7OKnQHmFV6Q2_ugBPA_
  parameters:
  - slug: text
    type: string
    required: true
    max_length: 500
  request:
    method: POST
    path: /chat.postMessage
    body:
      type: json
      content:
        channel: C0123456789
        text: "{{params.text}}"
    timeout_ms: 8000
  response:
    result:
      ts: string
serdes/meta:
- model: Action
```

### Form Settings

`visualization_settings.fields` maps a parameter `id` to that field's settings in the action's form. Two of them change what executing the action accepts:

| Setting | Effect |
|---------|--------|
| `hidden` | The field is not shown, and executing the action **rejects** a value for it |
| `defaultValue` | Used when the action is executed without a value for the field |

The rest (`title`, `description`, `placeholder`, `order`, `required`, `inputType`, `fieldType`, `valueOptions`, ...) only control how Metabase's own form shows the field. Settings left unset are omitted; an action whose form was never customized has no `visualization_settings`.

### Example

**Query action** (`collections/data_actions/apply_discount.yaml`, at the data actions root):

```yaml
name: Apply discount
entity_id: NJksetfXk2oh530o3RD_5
creator_id: admin@example.com
type: query
implicit: []
query:
- database_id: Sample Database
  dataset_query:
    "lib/type": mbql/query
    database: Sample Database
    stages:
      - "lib/type": mbql.stage/native
        native: "UPDATE ORDERS SET DISCOUNT = {{discount}} WHERE ID = {{order_id}}"
        template-tags:
          discount:
            type: number
            name: discount
            id: 0b6f6e0a-5c2b-4c47-9a4e-4f3d2c1b0a99
            display-name: Discount
          order_id:
            type: number
            name: order_id
            id: 7d2f1c3e-9b8a-4e6d-8c5b-1a2b3c4d5e6f
            display-name: Order ID
parameters:
- id: discount
  name: Discount
  slug: discount
  type: number/=
  target:
  - variable
  - - template-tag
    - discount
- id: order_id
  name: Order ID
  slug: order_id
  type: number/=
  required: true
  target:
  - variable
  - - template-tag
    - order_id
parameter_mappings: []
serdes/meta:
- model: Action
```

**Implicit action on a table** (`collections/data_actions/update_order.yaml`, at the data actions root). Its parameter ids, and the keys of `visualization_settings.fields`, are the table's column names, slugified:

```yaml
name: Update order
entity_id: Tq3vYp8mWc1LxNz5RbK0d
creator_id: admin@example.com
type: implicit
implicit:
- kind: row/update
  table_id:
  - Sample Database
  - PUBLIC
  - ORDERS
query: []
parameters: []
parameter_mappings: []
visualization_settings:
  fields:
    discount:
      id: discount
      hidden: true
serdes/meta:
- model: Action
```

**Implicit action of a model** (deprecated; `collections/main/queries/create_order.yaml`):

```yaml
name: Create order
entity_id: XgqYIEGPfvCklZUxOLp9m
creator_id: admin@example.com
type: implicit
collection_id: cOlQuErIeS0ExAmPlE2x1
model_id: 4eroqa4ZYl4WkNjP8XTvu
implicit:
- kind: row/create
query: []
parameters: []
parameter_mappings: []
visualization_settings:
  fields:
    DISCOUNT:
      id: DISCOUNT
      hidden: true
    QUANTITY:
      id: QUANTITY
      defaultValue: 1
serdes/meta:
- model: Action
```

---

## Service

A service holds the setup that every HTTP action of one backend shares: where it is, how it authenticates, how long a call may take, whether it sends the user's identity, and how its actions read the response. Each HTTP action names one service by entity id and adds the specifics of its call (see [HTTP actions](#http-actions)). A service is exported as `services/{slug}.yaml` at the root of the export, outside any collection. Metabase ships services of its own, such as Slack and Linear, with fixed entity ids, which an action names like any other: they are never exported, and Metabase refuses to import a file with the entity id of one.

A service's secrets and variables are set on each Metabase instance and never written to a file. A secret is a credential, such as an API token: its value is write-only, never shown, exported or put in an error message, and is sent only to the origins allowed for it, and by an action only in a header. A variable is plain configuration, such as an account id or an API's base URL: its value can be read, goes anywhere in a request, to any host, and the service's `default` is used while it isn't set. Every `{{secrets.<name>}}` and `{{variables.<name>}}` in the service or its actions names a secret or variable of the service, listed or not: the `secrets` and `variables` lists only give some of them details. Removing an entry removes only its details.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Service name, 1 to 254 characters. Metabase refuses a name that another service has, ignoring case |
| `entity_id` | string | Yes | NanoID identifier |
| `serdes/meta` | array | Yes | Identity path with `model: HttpService` |
| `description` | string | No | Description |
| `secrets` | array | No | Details of some of its secrets, each once: `name` (required; a letter, then letters, digits and underscores), `description`, and `allowed_hosts`, the origins (`scheme://host[:port]`, http or https, at least one) that the form setting the secret starts with |
| `variables` | array | No | Details of some of its variables, each once: `name` (required), `description`, and `default`, the text its actions use while the instance hasn't set a value |
| `request` | map | Yes | The part of the request that every action of the service sends |
| `response` | map | No | How its actions read the response, unless they say otherwise |
| `creator_id` | string | No | User FK: the creator's email, as every `user_id` is. A service's file omits it: git records who wrote it, and an import ignores it |

`request`:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `url` | string | Yes | The root of the URL, a template that each action's `path` follows. Its scheme and host must be literal or come from `{{variables.*}}`, and it has no query or fragment: actions add them |
| `headers` | map | No | Header name, an HTTP token, to a template that holds no line break, sent by every action. An action's header of the same name, ignoring case, replaces it |
| `timeout_ms` | integer | No | 1 to 30000, default 10000 |
| `sign_identity` | boolean | No | Send the user's identity as a signed `X-Metabase-Identity` header, a JWT whose claims [HTTP actions](#http-actions) lists, with every action's request. An action can't change it |

A service's templates use the placeholders of an action's but `params.*`, which only an action has: Metabase refuses a `{{params.*}}` in a service.

`response` has the keys of an action's `response` (`success_status`, `error_message`, `failure_when` and `result`), each the default of the actions that don't set it, and `cache`, `{ttl_seconds}` from 1 to 3600, which lets its actions keep a result: an action can lower the TTL or turn it off, never raise it, and a service without a `cache` gives its actions none. Metabase refuses a service that caches and uses `{{request.id}}`.

### Example

`services/crm.yaml`, the service of the CRM actions in [HTTP actions](#http-actions):

```yaml
name: CRM
description: The CRM's REST API, called with an API token
entity_id: cRmSeRvIcE0ExAmPlE0x1
secrets:
  - name: crm_api_token
    description: An API token, from the CRM's admin settings
    allowed_hosts: [https://crm.example.com]
variables:
  - name: crm_base_url
    description: The CRM's root URL
    default: https://crm.example.com
request:
  url: "{{variables.crm_base_url}}"
  headers:
    Authorization: "Bearer {{secrets.crm_api_token}}"
  timeout_ms: 10000
  sign_identity: true
response:
  error_message: error.message
serdes/meta:
  - model: HttpService
```

---

## Dashboard

A dashboard is a collection of cards arranged in a grid layout. Dashboards contain dashboard cards (`dashcards`), parameters for filtering, and optional tabs.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Dashboard name |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `serdes/meta` | array | Yes | Identity path with `model: Dashboard` |
| `description` | string | No | Description |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `archived_directly` | boolean | No | Archived directly vs. inherited |
| `collection_id` | string | No | Collection FK (entity_id). **Set this to place the dashboard in a collection**; `null`/omitted = root collection |
| `collection_position` | integer | No | Position within collection |
| `position` | integer | No | Display position |
| `auto_apply_filters` | boolean | No | Auto-apply filter changes (default: `true`) |
| `width` | string | No | `"fixed"` or `"full"` |
| `enable_embedding` | boolean | No | Embedding enabled |
| `embedding_params` | map | No | Embedding parameter config |
| `embedding_type` | string | No | `null`, `"static-legacy"`, `"guest-embed"` |
| `public_uuid` | string | No | Public sharing UUID |
| `made_public_by_id` | string | No | User FK (email) |
| `show_in_getting_started` | boolean | No | Show in getting started (default: `false`) |
| `caveats` | string | No | Known limitations |
| `points_of_interest` | string | No | Noteworthy features |
| `initially_published_at` | string | No | ISO 8601 timestamp |
| `parameters` | array | No | Dashboard filter parameters (see [Parameter](#parameter)) |
| `tabs` | array | No | Dashboard tabs (see below) |
| `dashcards` | array | No | Dashboard cards (see below) |
| `created_at` | string | No | ISO 8601 timestamp |

### Dashboard Grid

The dashboard uses a 24-column grid. Cards are positioned using `col` (0–23) and `row` (0+) with sizes `size_x` and `size_y` in grid units. Cards cannot overlap. Constraint: `col + size_x <= 24`.

Default card sizes by visualization type:

| Display | Default (w × h) | Minimum (w × h) |
|---------|-----------------|-----------------|
| `table`, `list`, `pivot`, `object` | 12 × 9 | 4 × 3 (list: 12 × 6) |
| `bar`, `line`, `area`, `row`, `scatter`, `combo`, `funnel`, `progress`, `boxplot` | 12 × 6 | 4 × 3 |
| `pie` | 12 × 8 | 4 × 3 |
| `waterfall` | 14 × 6 | 4 × 3 |
| `sankey` | 16 × 10 | 4 × 3 |
| `map`, `gauge` | 12 × 6 | 4 × 3 |
| `iframe` | 12 × 8 | 4 × 3 |
| `scalar`, `smartscalar` | 6 × 3 | 2 × 2 |
| `number` | 6 × 3 | 2 × 2 |
| `heading` | 24 × 1 | 1 × 1 |
| `text` | 12 × 3 | 1 × 1 |
| `link` | 8 × 1 | 1 × 1 |
| `action` | 4 × 1 | 1 × 1 |

### Dashboard Tabs

Tabs organize dashboard content into separate pages. Each dashcard can be assigned to a tab via `dashboard_tab_id`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entity_id` | string | Yes | NanoID identifier |
| `name` | string | Yes | Tab name |
| `position` | integer | Yes | Display order (ascending) |

Deleting a tab deletes all dashcards assigned to it.

### Dashboard Parameters

Dashboard parameters define filter controls that appear at the top of the dashboard. They are wired to specific card columns via `parameter_mappings` on each dashcard. See [Parameter](#parameter) for the full schema.

### DashboardCard

A dashboard card places a card (question) on the dashboard grid. Most dashboard cards reference an existing card via `card_id`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entity_id` | string | Yes | NanoID identifier |
| `card_id` | string | No | Card FK (entity_id), `null` for virtual cards (text, heading, link, iframe, placeholder) |
| `row` | integer | Yes | Grid row position (0+) |
| `col` | integer | Yes | Grid column position (0–23) |
| `size_x` | integer | Yes | Width in grid units (1–24) |
| `size_y` | integer | Yes | Height in grid units (1+) |
| `serdes/meta` | array | Yes | Identity path: Dashboard → DashboardCard |
| `dashboard_tab_id` | string | No | Tab entity_id, `null` for untabbed |
| `inline_parameters` | array | No | List of parameter UUIDs to display directly on this dashcard |
| `parameter_mappings` | array | No | Parameter-to-card mappings (see below) |
| `series` | array | No | Overlay series (see below) |
| `visualization_settings` | map | No | Display settings |
| `created_at` | string | No | ISO 8601 timestamp |

### ParameterMapping

Connects a dashboard parameter to a specific card column or variable. Each mapping lives in the `parameter_mappings` array of a DashboardCard. The `target` field specifies which column or variable the parameter maps to — see [Parameter Targets](#parameter-targets).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `card_id` | string | No | Card FK (entity_id). Omit for mappings on virtual cards (e.g., text-tag placeholders). |
| `parameter_id` | string | Yes | Matches a dashboard parameter's `id` |
| `target` | array | Yes | Parameter target |

### DashboardCardSeries

Overlays additional cards on the same dashboard card visualization (e.g., multiple lines on one chart).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `card_id` | string | Yes | Card FK (entity_id of the series card) |
| `position` | integer | Yes | Display order (starting at 0) |

### Example

```yaml
name: Orders Overview
entity_id: Q_jD-f-9clKLFZ2TfUG2h
creator_id: internal@metabase.com
width: fixed
auto_apply_filters: true
parameters:
- id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
  name: Category
  slug: category
  type: string/=
tabs:
- entity_id: tAb1dEntIdHere1234x5
  name: Overview
  position: 0
- entity_id: tAb2dEntIdHere1234x5
  name: Details
  position: 1
dashcards:
- entity_id: UkpFcfUZMZt9ehChwnrAO
  card_id: f1C68pznmrpN1F5xFDj6d
  dashboard_tab_id: tAb1dEntIdHere1234x5
  row: 0
  col: 0
  size_x: 12
  size_y: 6
  parameter_mappings:
  - card_id: f1C68pznmrpN1F5xFDj6d
    parameter_id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
    target:
    - dimension
    - - field
      - - Sample Database
        - PUBLIC
        - PRODUCTS
        - CATEGORY
      - null
  series:
  - card_id: OMuZ0wHe2O5Z_59-cLmn4
    position: 0
  visualization_settings: {}
serdes/meta:
- model: Dashboard
```

---

## Document

A document is a rich-text page that can contain prose, headings, lists, embedded cards/queries, and references to other entities. Documents use a [ProseMirror](https://prosemirror.net/)-compatible tree structure stored as JSON.

Cards can be nested under a document via `card.document_id`, similar to how cards nest under dashboards. Embedded cards appear inline within the document content as `cardEmbed` nodes.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Document name (1-254 characters) |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `document` | object | Yes | ProseMirror AST (see Document Nodes below) |
| `serdes/meta` | array | Yes | Identity path with `model: Document` |
| `content_type` | string | No | Always `"application/json+vnd.prose-mirror"` |
| `description` | string | No | Description |
| `collection_id` | string | No | Collection FK (entity_id). **Set this to place the document in a collection**; `null`/omitted = root collection |
| `collection_position` | integer | No | Position within collection |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `archived_directly` | boolean | No | Archived directly vs. inherited |
| `public_uuid` | string | No | Public sharing UUID |
| `made_public_by_id` | string | No | User FK (email) |
| `view_count` | integer | No | Number of times viewed |
| `created_at` | string | No | ISO 8601 timestamp |

### Document Nodes

The `document` field contains a recursive tree of nodes. The root node is always `type: doc`.

#### Node Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `type` | string | Yes | Node type name (see Node Types below) |
| `content` | array | No | Child nodes (recursive) |
| `attrs` | map | No | Node-specific attributes (see Node Types below) |
| `text` | string | No | Text content (only for `text` nodes) |
| `marks` | array | No | Inline formatting marks (only for `text` nodes) |

#### Mark Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `type` | string | Yes | Mark type: `bold`, `italic`, `code`, `link`, `underline`, `strike` |
| `attrs` | map | No | Mark attributes (e.g., `href` for `link` marks) |

#### Node Types

**Block nodes (no attrs):**

| Node Type | Description |
|-----------|-------------|
| `doc` | Root node |
| `paragraph` | Text block |
| `blockquote` | Quoted text |
| `codeBlock` | Code block |
| `bulletList` | Unordered list (contains `listItem` nodes) |
| `orderedList` | Ordered list (contains `listItem` nodes) |
| `listItem` | List item (contains paragraphs or other blocks) |
| `table` | Data table (contains `tableRow` nodes) |
| `tableRow` | Table row (contains `tableCell` or `tableHeader` nodes) |
| `tableCell` | Table cell |
| `tableHeader` | Table header cell |
| `supportingText` | Text cell next to a card in a `flexContainer` (contains `paragraph`, `heading`, `bulletList`, `orderedList`, `blockquote`, or `codeBlock` nodes) |

**Block nodes (with attrs):**

| Node Type | Description | Required Attributes |
|-----------|-------------|---------------------|
| `heading` | Heading block | `level` (integer 1–6) |
| `image` | Image embed | `src` (string). Optional: `alt`, `title` |
| `cardEmbed` | Embedded card/query | `id` (card reference path, see below). Optional: `name` |
| `resizeNode` | Gives its child a height (contains one `cardEmbed` or `flexContainer`, see below) | None. Optional: `height`, `minHeight` (pixels) |
| `flexContainer` | Row of side-by-side cells (contains 1–3 `cardEmbed` or `supportingText` nodes) | None. Optional: `columnWidths` (array of width percentages) |
| `smartLink` | Reference to another entity | `entityId` (entity reference path), `model` (string) |

**Inline nodes:**

| Node Type | Required Fields | Description |
|-----------|-----------------|-------------|
| `text` | `text` (string) | Inline text content. May have `marks` for formatting. |
| `hardBreak` | — | Line break within a paragraph |

#### Card Embed Reference Format

The `id` attribute of a `cardEmbed` node is a **serdes path** — an array with exactly one entry containing `model: Card` and the card's entity_id:

```yaml
- type: cardEmbed
  attrs:
    id:
    - model: Card
      id: h5F2EjHsRd73Dqqh8sAtd
    name: My Card
```

The `smartLink` node uses the same path format for `entityId`, but the `model` can be any entity type (card, dashboard, collection, table, etc.).

#### Card Embed Height

Wrap each top-level `cardEmbed` or `flexContainer` in a `resizeNode`. With no `resizeNode`, Metabase shows only the card's title. `height` defaults to 442 and `minHeight` to 280, so you can leave out `attrs`.

### Example

```yaml
name: Product Analysis Report
entity_id: dOc1PrOdAnAlYsIsRpTx2
creator_id: internal@metabase.com
document:
  type: doc
  content:
  - type: heading
    attrs:
      level: 1
    content:
    - type: text
      text: Product Analysis Report
  - type: paragraph
    content:
    - type: text
      text: "Overview of product performance metrics."
  - type: resizeNode
    content:
    - type: cardEmbed
      attrs:
        id:
        - model: Card
          id: h5F2EjHsRd73Dqqh8sAtd
        name: Basic Aggregations
  - type: bulletList
    content:
    - type: listItem
      content:
      - type: paragraph
        content:
        - type: text
          text: Revenue increased 15% quarter over quarter
    - type: listItem
      content:
      - type: paragraph
        content:
        - type: text
          text: Widget category remains the top performer
content_type: "application/json+vnd.prose-mirror"
collection_id: null
serdes/meta:
- model: Document
```

---

## Segment

A segment is a saved filter definition. Segments allow reusable filters that can be applied across multiple questions and dashboards.

Each segment holds a `definition` that specifies the source table and filter criteria. See [MBQL Query](#mbql-query) for filter syntax.

Segments are stored under their table's directory: `databases/{db_slug}/schemas/{schema_slug}/tables/{table_slug}/segments/`.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Segment name |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `definition` | object | Yes | Filter definition with `"lib/type": mbql/query`, `database`, and `stages` containing `source-table` and `filters` |
| `serdes/meta` | array | Yes | Identity path with `model: Segment` |
| `table_id` | array | No | Table FK `[database, schema, table]`. Only included when not derivable from `definition` (e.g., empty or broken definition); re-derived from the definition on import when present. |
| `description` | string | No | Description |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `created_at` | string | No | ISO 8601 timestamp |

### Example

```yaml
name: Widget products
entity_id: aB3kLmN9pQrStUvWxYz1a
creator_id: internal@metabase.com
definition:
  "lib/type": mbql/query
  database: Sample Database
  stages:
  - "lib/type": mbql.stage/mbql
    source-table:
    - Sample Database
    - PUBLIC
    - PRODUCTS
    filters:
    - - =
      - {}
      - - field
        - {}
        - - Sample Database
          - PUBLIC
          - PRODUCTS
          - CATEGORY
      - Widget
serdes/meta:
- model: Segment
```

---

## Measure

A measure is a saved aggregation definition. Measures allow reusable aggregations that can be applied across multiple questions and dashboards.

Each measure holds a `definition` that specifies the database and aggregation clause. See [MBQL Query](#mbql-query) for aggregation syntax.

Measures are stored under their table's directory: `databases/{db_slug}/schemas/{schema_slug}/tables/{table_slug}/measures/`.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Measure name |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `definition` | object | Yes | Aggregation definition with `"lib/type": mbql/query`, `database`, and `stages` containing `source-table` and exactly one `aggregation`. Measures cannot use `filters`. |
| `serdes/meta` | array | Yes | Identity path with `model: Measure` |
| `table_id` | array | No | Table FK `[database, schema, table]`. Only included when not derivable from `definition` (e.g., empty or broken definition); re-derived from the definition on import when present. |
| `description` | string | No | Description |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `created_at` | string | No | ISO 8601 timestamp |

### Example

```yaml
name: Total revenue
entity_id: xK7mPqR2sT4uVwXyZ9a1b
creator_id: internal@metabase.com
definition:
  "lib/type": mbql/query
  database: Sample Database
  stages:
  - "lib/type": mbql.stage/mbql
    source-table:
    - Sample Database
    - PUBLIC
    - ORDERS
    aggregation:
    - - sum
      - {}
      - - field
        - base-type: type/Float
        - - Sample Database
          - PUBLIC
          - ORDERS
          - TOTAL
serdes/meta:
- model: Measure
```

---

## Snippet

A snippet is a reusable SQL fragment that can be referenced in native queries using `{{snippet: Snippet Name}}`. Snippets are stored under `collections/snippets/`, organized by snippet collection hierarchy.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Snippet name (used in `{{snippet: Name}}` references) |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `content` | string | Yes | SQL content of the snippet |
| `serdes/meta` | array | Yes | Identity path with `model: NativeQuerySnippet` |
| `description` | string | No | Description |
| `archived` | boolean | No | Whether archived (default: `false`) |
| `collection_id` | string | No | Collection FK (entity_id). **Set this to place the snippet in a snippet collection**; `null`/omitted = root snippet collection |
| `template_tags` | map | No | Template tag definitions (usually empty `{}`) |
| `created_at` | string | No | ISO 8601 timestamp |

### Example

```yaml
name: Active Order Filter
entity_id: xK7mPqR2sT4uVwXyZ9a1b
creator_id: internal@metabase.com
content: "STATUS = 'active' AND TOTAL > 0"
description: Filter for active orders with positive totals
archived: false
collection_id: Y6d4QwJgGKw-X1tRh3ir2
template_tags: {}
serdes/meta:
- model: NativeQuerySnippet
```

---

## Transform

A transform generates a table in the database by running a query or Python script. Transforms allow materializing results as persistent database tables. Transform entities, and their tests, are stored under `collections/transforms/`. Transform jobs and tags are stored separately under the top-level `transforms/` directory.

The `source` defines how data is produced — either an MBQL/native query (`type: query`) or a Python script (`type: python`). The `target` specifies where the resulting table is written.

### Schema

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Transform name |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `source_database_id` | string | Yes | Database FK (database name) |
| `source` | object | Yes | Source definition — query or Python (see below) |
| `target` | object | Yes | Target table: `database` (Database FK), `type` (`"table"`), `schema`, `name` |
| `serdes/meta` | array | Yes | Identity path with `model: Transform` |
| `description` | string | No | Description |
| `collection_id` | string | No | Collection FK (entity_id). **Set this to place the transform in a collection**; `null`/omitted = root collection |
| `tags` | array | No | Transform tags (see below) |
| `created_at` | string | No | ISO 8601 timestamp |

### Query Source

When `source.type` is `query`, the source wraps an MBQL or native query. See [MBQL Query](#mbql-query) for query syntax.

```yaml
source:
  type: query
  query:
    "lib/type": mbql/query
    database: Sample Database
    stages:
    - "lib/type": mbql.stage/mbql
      source-table:
      - Sample Database
      - PUBLIC
      - PRODUCTS
```

### Python Source

When `source.type` is `python`, the source contains a Python script that receives source tables as pandas DataFrames and must return a DataFrame as the result.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `type` | string | Yes | `"python"` |
| `body` | string | Yes | Python source code |
| `source-tables` | array | Yes | Source tables available to the script |
| `source-database` | string | No | Database FK (database name) |
| `source-incremental-strategy` | object | No | Incremental execution strategy |

Each entry in `source-tables`:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `alias` | string | Yes | Variable name for the table in Python |
| `database_id` | string | Yes | Database FK (database name) |
| `schema` | string | No | Schema name |
| `table` | string | No | Table name |
| `table_id` | integer | No | Metabase table ID |

```yaml
source:
  type: python
  body: |-
    import pandas as pd
    def transform(products):
        return products.groupby('CATEGORY').agg(
            count=('ID', 'count'),
            avg_price=('PRICE', 'mean')
        ).reset_index()
  source-tables:
  - alias: products
    database_id: Sample Database
    schema: PUBLIC
    table: PRODUCTS
  source-database: Sample Database
```

Python libraries (see [PythonLibrary](#pythonlibrary)) are available as imports within the script.

### Transform Tags

Tags categorize transforms for scheduling and organization. Each tag association on a transform references a TransformTag by its entity_id:

```yaml
tags:
- entity_id: TUtH6I5SqautNtUZoZ6Ti
  position: 0
  tag_id: hourlyhourlyhourlyxxx        # entity_id of the TransformTag
```

### TransformTag

A transform tag is a label for categorizing transforms. Tags can be built-in (`hourly`, `daily`, `weekly`, `monthly`) or custom. Stored in `transforms/transform_tags/`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entity_id` | string | Yes | NanoID identifier |
| `name` | string | Yes | Tag name (e.g., `"hourly"`, `"custom-etl"`) |
| `serdes/meta` | array | Yes | Identity path with `model: TransformTag` |
| `built_in_type` | string | No | Built-in category: `"hourly"`, `"daily"`, `"weekly"`, `"monthly"`, or `null` for custom |
| `created_at` | string | No | ISO 8601 timestamp |

### TransformJob

A transform job is a scheduled task that executes transforms matching specific tags. Stored in `transforms/transform_jobs/`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entity_id` | string | Yes | NanoID identifier |
| `name` | string | Yes | Job name (e.g., `"Hourly job"`) |
| `schedule` | string | Yes | Cron expression (e.g., `"0 0 * * * ? *"`) |
| `serdes/meta` | array | Yes | Identity path with `model: TransformJob` |
| `description` | string | No | Human-readable description |
| `built_in_type` | string | No | Built-in category: `"hourly"`, `"daily"`, `"weekly"`, `"monthly"`, or `null` for custom |
| `ui_display_type` | string | No | `"cron/builder"` or `null` |
| `job_tags` | array | No | Tag associations (see below) |
| `created_at` | string | No | ISO 8601 timestamp |

Each entry in `job_tags` connects the job to a TransformTag:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entity_id` | string | Yes | NanoID of this job-tag association |
| `tag_id` | string | Yes | TransformTag entity_id |
| `position` | integer | Yes | Ordering position |
| `serdes/meta` | array | Yes | Identity path with `model: TransformJobTransformTag` |

```yaml
job_tags:
- entity_id: BPhRX8sTqcG5tZrXKeQuP
  position: 0
  tag_id: mXacguzCHQ5bBhqQPt3kd        # entity_id of the "daily" tag
```

A job can reference multiple tags. Transforms tagged with any of the job's tags will be executed when the job runs.

### TransformTest

A transform test runs a transform against test data and checks its output. Its `inputs` stand in for the tables the transform reads, and its `expectations` are checked against the table it writes. A test is stored next to its transform, in a folder named after the transform's file: `collections/transforms/.../{transform_slug}/{test_slug}.yaml`.

A TransformTest has the fields of every data test (see [Data Tests](#data-tests)), with `transform_id`. Expectation SQL names the transform's output by its target table's real name.

```yaml
name: 'Product Revenue Report: category totals'
entity_id: aRvM7DLesF1fOV4kRHidq
transform_id: 7JwIkkAG-06-nsl4jzsaq       # entity_id of the transform
creator_id: admin@example.com
inputs:
- table:
    name: ORDERS
  format: rows
  columns:
  - name: ID
    cast_type: INTEGER
  - name: PRODUCT_ID
    cast_type: INTEGER
  - name: TOTAL
    cast_type: REAL
  rows:
  - ID: 1
    PRODUCT_ID: 1
    TOTAL: 10.0
- table:
    name: PRODUCTS
  format: sql
  sql: SELECT 1 AS ID, 'Gadget' AS CATEGORY
expectations:
- type: equals
  name: revenue per category
  format: rows
  columns:
  - name: CATEGORY
    cast_type: TEXT
  - name: total_revenue
    cast_type: REAL
  rows:
  - CATEGORY: Gadget
    total_revenue: 10.0
- type: empty
  name: one row per category
  sql: SELECT CATEGORY FROM TRANSFORMS.product_revenue_report GROUP BY CATEGORY HAVING COUNT(*) > 1
serdes/meta:
- model: TransformTest
```

### PythonLibrary

A shared Python source file available to transforms. Stored in `python_libraries/`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entity_id` | string | Yes | NanoID identifier |
| `path` | string | Yes | Python file path (e.g., `"common.py"`) |
| `source` | string | Yes | Python source code |
| `serdes/meta` | array | Yes | Identity path with `model: PythonLibrary` |
| `created_at` | string | No | ISO 8601 timestamp |

### Example

```yaml
name: Product summary
entity_id: rT5vWxYz1aBcDeFgHiJkL
creator_id: internal@metabase.com
source_database_id: Sample Database
source:
  type: query
  query:
    "lib/type": mbql/query
    database: Sample Database
    stages:
    - "lib/type": mbql.stage/mbql
      source-table:
      - Sample Database
      - PUBLIC
      - PRODUCTS
target:
  database: Sample Database
  type: table
  schema: PUBLIC
  name: product_summary
collection_id: M-Q4pcV0qkiyJ0kiSWECl
serdes/meta:
- model: Transform
```

---

## Data Tests

A data test runs one entity (its subject) against test data and checks the result. Each input stands in for a table the subject reads or an action writes, and each expectation is checked after the subject runs. There is one test type per subject type:

| Entity | Subject | Subject FK | Stored at | Expectations read |
|--------|---------|------------|-----------|-------------------|
| TransformTest | Transform | `transform_id` | `collections/transforms/.../{transform_slug}/{test_slug}.yaml`, beside the transform's file | The transform's target table, by its real name |
| CardTest | Card | `card_id` | `{card_folder}/{card_slug}/{test_slug}.yaml`, beside the card's file | The card's results, as `{{output}}` |
| SegmentTest | Segment | `segment_id` | `.../tables/{table}/segments/{segment_slug}/{test_slug}.yaml` | The rows of the table that match the segment's filter, as `{{output}}` |
| MeasureTest | Measure | `measure_id` | `.../tables/{table}/measures/{measure_slug}/{test_slug}.yaml` | The measure's value, as `{{output}}`: one row with one column, `result` |
| ActionTest | Action (query actions) | `action_id` | `{action_folder}/{action_slug}/{test_slug}.yaml`, beside the action's file | The tables the action changed, by their real names |

A test file names its subject by the subject's `entity_id`, and lives in a folder named after the subject's file, beside it. Test fixtures, which tests share as input data, and test suites, which run tests together, are files of their own.

### Fields

Every data test has these fields:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Test name |
| `entity_id` | string | Yes | NanoID identifier |
| subject FK | string | Yes | `transform_id`, `card_id`, `segment_id`, `measure_id` or `action_id`: the subject's entity_id |
| `creator_id` | string | Yes | User FK (email) |
| `inputs` | array | Yes | Test data for the tables the subject reads or an action writes (see below) |
| `expectations` | array | Yes | Checks made after the subject runs (see below) |
| `serdes/meta` | array | Yes | Identity path with the test's model |
| `description` | string | No | Description |
| `now` | string | No | Not on ActionTest. The moment the subject reads as the current time when a run compiles it: an ISO-8601 date-time with an offset, from `1970-01-01T00:00:01Z` to `2038-01-19T03:14:07Z`. Quote it: YAML reads an unquoted date-time as a date, which Metabase refuses |
| `parameters` | object | No | ActionTest only. The value of each of the action's parameters, by the parameter's id or slug; values are strings, numbers, booleans or `null` |
| `created_at` | string | No | ISO 8601 timestamp |

### Inputs

Each entry in `inputs` replaces one table. Every table the subject reads needs an input, and so does every table an action writes; a transform's target table needs none. An input for any other table is refused when the test runs.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `table` | object | Yes | The table replaced: `name`, and `schema` (omit or `null` for schemaless databases) |
| `format` | string | Yes | `"rows"` (data written out), `"sql"` (data returned by a query) or `"fixture"` (data read from a test fixture) |
| `columns` | array | With `rows` | At least one column: `name` and `cast_type`, the type its cells are cast to as the warehouse spells it in a `CAST` (e.g. `"INTEGER"`, `"NUMERIC(12,2)"`) |
| `rows` | array | With `rows` | Rows keyed by column name; each row carries exactly the declared columns. Cells are strings, numbers, booleans or `null` |
| `sql` | string | With `sql` | Query run against the subject's database |
| `fixture_id` | string | With `fixture` | TestFixture FK (entity_id of the fixture) |

### Expectations

Each entry in `expectations` is a check named uniquely within the test:

| `type` | Fields | Passes when |
|--------|--------|-------------|
| `equals` | `name`, `format`, and `columns` + `rows` (`format: rows`) or `sql` (`format: sql`) | The output, read over the given columns, holds exactly the given rows: order is ignored, duplicates count, and columns not given are not compared |
| `empty` | `name`, `sql` | The query returns no rows |

SQL in expectations names tables by their real names; the test run rewrites them to the test's temporary tables. SQL in an input runs as written against the subject's database and reads its real tables. No other keys are accepted in an input, a column, a table or an expectation.

### CardTest

A test of a card: a question, model or metric. Expectation SQL reads the card's results as `{{output}}`.

```yaml
name: One row per month
entity_id: J_9YRVtYyLLS3KU_T9n2r
card_id: h5F2EjHsRd73Dqqh8sAtd
creator_id: admin@example.com
description: Orders from two months give two rows
now: '2026-03-01T00:00:00Z'
inputs:
- table:
    name: ORDERS
  format: fixture
  fixture_id: WFO0eULl6YVQa0g0XHt3B
expectations:
- type: empty
  name: no month twice
  sql: SELECT CREATED_AT FROM {{output}} GROUP BY CREATED_AT HAVING COUNT(*) > 1
serdes/meta:
- model: CardTest
```

### SegmentTest

A test of a segment. Expectation SQL reads the rows of the segment's table that match its filter as `{{output}}`.

```yaml
name: Keeps orders over 50
entity_id: iNsXAbyAtAXP_PuT_8Vyq
segment_id: OaFXAvEzPvu9ZXW5PUMRa
creator_id: admin@example.com
inputs:
- table:
    name: ORDERS
  format: rows
  columns:
  - name: ID
    cast_type: INTEGER
  - name: TOTAL
    cast_type: REAL
  rows:
  - ID: 1
    TOTAL: 50.0
  - ID: 2
    TOTAL: 50.01
expectations:
- type: equals
  name: only the order over 50
  format: rows
  columns:
  - name: ID
    cast_type: INTEGER
  rows:
  - ID: 2
serdes/meta:
- model: SegmentTest
```

### MeasureTest

A test of a measure. Expectation SQL reads the measure's value as `{{output}}`: one row with one column, `result`.

```yaml
name: Counts every order
entity_id: CDOz-ovI_vWpC3Oyop9d3
measure_id: DBap2523KuN4Lt-cYrUjF
creator_id: admin@example.com
inputs:
- table:
    name: ORDERS
  format: fixture
  fixture_id: WFO0eULl6YVQa0g0XHt3B
expectations:
- type: equals
  name: three orders
  format: rows
  columns:
  - name: result
    cast_type: BIGINT
  rows:
  - result: 3
serdes/meta:
- model: MeasureTest
```

### ActionTest

A test of a query action, whose SQL changes existing tables. Expectations read those tables, by their real names, after the action runs. An ActionTest has `parameters` and no `now`.

```yaml
name: Discounts one order
entity_id: SMD9_E5veWWb-Nrb1uv8s
action_id: NJksetfXk2oh530o3RD_5
creator_id: admin@example.com
parameters:
  discount: 5
  order_id: 1
inputs:
- table:
    name: ORDERS
  format: rows
  columns:
  - name: ID
    cast_type: INTEGER
  - name: DISCOUNT
    cast_type: REAL
  rows:
  - ID: 1
    DISCOUNT: null
  - ID: 2
    DISCOUNT: null
expectations:
- type: empty
  name: order 1 has the discount
  sql: SELECT ID FROM ORDERS WHERE ID = 1 AND (DISCOUNT IS NULL OR DISCOUNT <> 5)
- type: empty
  name: order 2 is unchanged
  sql: SELECT ID FROM ORDERS WHERE ID = 2 AND DISCOUNT IS NOT NULL
serdes/meta:
- model: ActionTest
```

### TestFixture

Rows for one table, which any number of tests use as the data of an input (`format: fixture`). A fixture names no table; the input that uses it does. Stored in `data_test_fixtures/{fixture_slug}.yaml`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Fixture name |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `format` | string | Yes | Always `"rows"` |
| `columns` | array | Yes | At least one column: `name` and `cast_type` |
| `rows` | array | Yes | Rows keyed by column name; each row carries exactly the declared columns |
| `serdes/meta` | array | Yes | Identity path with `model: TestFixture` |
| `created_at` | string | No | ISO 8601 timestamp |

```yaml
name: Three orders
entity_id: WFO0eULl6YVQa0g0XHt3B
creator_id: admin@example.com
format: rows
columns:
- name: ID
  cast_type: INTEGER
- name: PRODUCT_ID
  cast_type: INTEGER
- name: TOTAL
  cast_type: REAL
- name: CREATED_AT
  cast_type: TIMESTAMP
rows:
- ID: 1
  PRODUCT_ID: 1
  TOTAL: 10.0
  CREATED_AT: '2026-01-05 10:00:00'
- ID: 2
  PRODUCT_ID: 2
  TOTAL: 75.5
  CREATED_AT: '2026-01-20 15:30:00'
- ID: 3
  PRODUCT_ID: 1
  TOTAL: 120.0
  CREATED_AT: '2026-02-02 09:15:00'
serdes/meta:
- model: TestFixture
```

### TestSuite

A named list of tests that run together, in order. Stored in `test_suites/{suite_slug}.yaml`, with its members nested in the file.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Suite name |
| `entity_id` | string | Yes | NanoID identifier |
| `creator_id` | string | Yes | User FK (email) |
| `serdes/meta` | array | Yes | Identity path with `model: TestSuite` |
| `description` | string | No | Description |
| `members` | array | No | The tests (see below); each member's `position` sets the order they run in |
| `created_at` | string | No | ISO 8601 timestamp |

Each member names a test by its type and entity_id. The test need not exist on the importing instance, and its type may be one that instance does not know. A test may be a member at most once.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `test_type` | string | Yes | The test's type: `"transform"`, `"card"`, `"segment"`, `"measure"` or `"action"` in Metabase 66 |
| `test_entity_id` | string | Yes | entity_id of the test |
| `position` | integer | Yes | The member's place in the run order |

```yaml
name: Sample Database checks
entity_id: UMNMasz7uP67TJtvGehP6
creator_id: admin@example.com
description: Every example test
members:
- test_type: transform
  test_entity_id: aRvM7DLesF1fOV4kRHidq
  position: 0
- test_type: card
  test_entity_id: J_9YRVtYyLLS3KU_T9n2r
  position: 1
- test_type: segment
  test_entity_id: iNsXAbyAtAXP_PuT_8Vyq
  position: 2
- test_type: measure
  test_entity_id: CDOz-ovI_vWpC3Oyop9d3
  position: 3
- test_type: action
  test_entity_id: SMD9_E5veWWb-Nrb1uv8s
  position: 4
serdes/meta:
- model: TestSuite
```

---

## Data App

A data app is a custom React application that runs inside Metabase, reading and writing data through the questions and actions in its own collection. Remote sync exports it to its own directory, `data_apps/{app_slug}/`, and loads it on a pull. Unlike the other entities, it is not a single YAML file: it is a manifest (the app's own serialized entity) with a built JavaScript bundle beside it, and a collection of the `data-apps` namespace that the app owns, written under `collections/data_apps/` with the ordinary Card and Action files it holds.

### Directory Layout

```
data_apps/
└── {app_slug}/
    ├── data_app.yaml                   # Manifest (see below)
    └── dist/index.js                   # Built bundle, at the manifest's `path`
collections/
├── data_actions/
│   └── {slug}.yaml                     # The data actions the manifest's `allowed_actions` lists, at the root or in a collection's folder (see Action)
└── data_apps/
    ├── {collection_slug}.yaml          # The app's collection, named in the manifest's `collection`
    └── {collection_slug}/
        └── {slug}.yaml                 # The saved questions and query actions the app runs
```

`{app_slug}` — the directory's name — is the app's slug, the manifest's `slug`, used verbatim as its URL: lowercase letters and numbers separated by single dashes (`sales-dashboard`), and neither `repo-status` nor `sandbox-host`, which collide with Metabase's own routes.

`{collection_slug}` is the collection's name as Metabase slugs it (`data_app__order_desk` for `Data App: order-desk`); Metabase names the collection after the app's slug. As everywhere under `collections/`, the layout is how Metabase exports the content; a pull finds the app's files by their content: the collection whose `entity_id` the manifest's `collection` names, and the cards and actions whose `collection_id` is it. Other YAML under `data_apps/{app_slug}/` is the app's own and is ignored, as are dotfiles and files that aren't YAML, except the bundle at the manifest's `path`.

### Manifest

`data_app.yaml` describes the app. It is the app's serialized entity, identified by its `entity_id` like every other, with a single-entry `serdes/meta` whose `model` is `DataApp`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Display name |
| `slug` | string | Yes | The app's slug, equal to its directory's name |
| `entity_id` | string | Yes | NanoID identifier |
| `path` | string | Yes | Path of the built bundle, relative to the app's directory (e.g., `./dist/index.js`). Must not contain `..` |
| `collection` | string | Yes | Collection FK (entity_id) of the app's collection, a root collection of the `data-apps` namespace under `collections/data_apps/`, which must be in the repository or already on the instance |
| `version` | integer | No | The data app contract version the app was built for: a positive integer, `1` when absent. An app below the version the instance supports is marked outdated and not served |
| `description` | string | No | One-line summary, at most 255 characters |
| `allowed_hosts` | array | No | Origins the app may call with `fetch`: a scheme and host, with an optional `*.` subdomain wildcard and port, and no path (e.g., `https://api.example.com`, `https://*.internal.example.com`). Every other origin is blocked |
| `allowed_actions` | array | No | The data actions the app may run besides those in its own collection, each once as `{action_id: <entity_id>}`: actions with no model, at the data actions root or in a data actions collection, which must be in the repository or already on the instance. A call to an action it neither holds nor lists is refused, and a listed HTTP action runs only for a viewer whose groups can read its collection. The export writes them sorted by entity id, and `[]` for none |
| `serdes/meta` | array | Yes | Identity path with `model: DataApp` |

### The app's collection

The app's collection holds the questions and query actions the app runs; the app's viewers are granted access to this collection only. Each file is an ordinary [Collection](#collection), [Card](#card), or [Action](#action). Metabase enforces these rules through the API, the CLI, or a load: the collection's when an app takes it and on every later change, and those of its cards and actions on every write to a `data-apps` collection.

- **The collection** has `namespace: data-apps` and is a root collection: no `parent_id`, `type`, `authority_level`, `personal_owner_id`, or `archive_operation_id`, and not archived or a sample. It may be remote-synced. It belongs to one app only, and holds only cards and actions: no collection, dashboard, or document.
- **Cards** in it are a `question` or `metric` with a `dataset_query` on a database, not in a dashboard or document, and not archived, public, or embedded. The query is MBQL, not native, and has no source card. Every table it reads is published to the Library: its source table, its joins, the tables it reaches through a foreign key, the tables behind its segments and measures, and the tables of its remapped columns. A load does not check the tables; the next update that touches the card's query, settings, parameters, type, collection or sharing does. Its `metric` aggregations name metrics in the Library's Metrics collection, and its other references, such as a parameter's value source, name only cards in the app's collection.
- **Actions** in it are `query` actions that belong to no model, are not archived or public, take no parameter values from a card, and read no card outside the app's collection.

The app's collection is remote-synced content like the rest of the repository: a pull loads the files that changed, deletes a card or action whose file is gone, and puts back what was changed in Metabase; an export writes the collection and what it holds under `collections/data_apps/`, like any collection of a namespace. A file that breaks these rules fails the pull at that file; files loaded before it stay loaded. A file whose `entity_id` belongs to a card or action elsewhere moves it into the app's collection, as a pull moves any synced entity.

Deleting an app means deleting its directory and its collection's files in one commit: the pull deletes the app, and with it its collection and everything in it.

### Example

**`data_apps/order-desk/data_app.yaml`:**

```yaml
name: Order Desk
slug: order-desk
description: Review orders and apply discounts
version: 1
path: ./dist/index.js
collection: dApPcOlLeCtIoN0ExAmP1
entity_id: dApPmAnIfEsT000ExAmP1
allowed_hosts:
- https://api.example.com
allowed_actions:
- action_id: 2cfpNUk0Pb5sItOz4jVAg
- action_id: sLaCkPoStMeSsAgE0ExA1
serdes/meta:
- model: DataApp
```

**`collections/data_apps/data_app__order_desk.yaml`:**

```yaml
name: "Data App: order-desk"
namespace: data-apps
entity_id: dApPcOlLeCtIoN0ExAmP1
serdes/meta:
- model: Collection
```

**`collections/data_apps/data_app__order_desk/open_orders.yaml`** — a saved question the app queries:

```yaml
name: Open orders
entity_id: dApPqUeStIoN00ExAmP12
collection_id: dApPcOlLeCtIoN0ExAmP1
creator_id: admin@example.com
type: question
display: table
dataset_query:
  "lib/type": mbql/query
  database: Sample Database
  stages:
  - "lib/type": mbql.stage/mbql
    source-table:
    - Sample Database
    - PUBLIC
    - ORDERS
    limit: 100
visualization_settings: {}
serdes/meta:
- model: Card
```

**`collections/data_apps/data_app__order_desk/update_order.yaml`** — an implicit action on a table, the only kind Metabase allows in a data app's collection (no model, not archived, not public):

```yaml
name: Update order
entity_id: dApPaCtIoNcOpYExAmP12
collection_id: dApPcOlLeCtIoN0ExAmP1
creator_id: admin@example.com
type: implicit
implicit:
- kind: row/update
  table_id:
  - Sample Database
  - null
  - ORDERS
query: []
parameters: []
parameter_mappings: []
serdes/meta:
- model: Action
```

---

## Custom Viz Plugin

A custom viz plugin adds a visualization to an instance: a bundle built with `@metabase/custom-viz` that cards render with `display: custom:<identifier>`. It lives in its own directory under `custom_viz_plugins/`, and is loaded when Metabase imports the repository. Like a data app, it is not a single YAML file: it is the plugin's serialized entity with the built bundle beside it, unpacked. It owns no collection and no content; cards that use it live wherever they live and name it only through their `display`.

### Directory Layout

```
custom_viz_plugins/
└── {directory}/
    ├── custom_viz_plugin.yaml          # The plugin's entity (see below)
    ├── metabase-plugin.json            # The bundle's manifest
    └── dist/
        ├── index.js                    # Built bundle
        └── assets/                     # The SVG icon the manifest names
```

The bundle is the output of `npm run build` in a `@metabase/custom-viz` project, laid out as the project is: the manifest at the root, the JavaScript at `dist/index.js`, and its SVG icon under `dist/assets/`. It is the same set of files the project's `pack` command archives for upload through Admin; the repository holds them unpacked so a change to the plugin is reviewable. Every file is text, so a plugin diffs and reviews like the rest of the repository.

**Identity.** A plugin has no `entity_id`: its `identifier` is its identity, as it is wherever the plugin is registered, so two instances that each registered `thumbs` hold the same plugin. It is what cards reference, and the entity's `identifier` and the `name` in `metabase-plugin.json` must agree, or the plugin loads in an error state naming the mismatch. The directory's name is not checked: Metabase exports a plugin to its identifier slugified (lower-cased, characters other than letters, digits, `_` and `.` replaced by `_`), adding a suffix such as `_2` when two plugins' slugs coincide, as it does for collections. A directory added by hand can have any name, but an export writes the plugin's YAML and bundle to the slugified identifier and leaves files Metabase doesn't own where they are, so if you keep source beside the bundle, name the directory with the slug. The validator warns about a directory that isn't the slugified identifier, with or without such a suffix, but doesn't fail it. An import updates the instance's plugin with the file's identifier in place, and creates it when there is none. Identifiers are matched exactly, case and surrounding whitespace included, since that is how cards' `display` names them; but a plugin whose identifier differs only in case from another plugin's, on the instance or in the same import, is refused rather than created. An identifier is any string without `:` that isn't blank, since `:` separates the parts of the `custom:<identifier>:<setting>` keys in visualization settings. Renaming a plugin means every card that uses it changes `display`.

**Files.** The entity's `files` lists the bundle's files beside it, and an import reads only those: the manifest, `dist/index.js`, and the icon the manifest names under `dist/assets/`, which is exactly what `pack` archives. A file it doesn't list is not loaded, so a plugin without `files` loads with an empty bundle, in an error state. Of the listed files, Metabase keeps only those three and drops anything else. Other YAML in the plugin's directory is the plugin's own and is ignored, as are dotfiles and source files a developer keeps beside the bundle (`src/`, `package.json`). Each path must stay inside the plugin's directory: Metabase aborts the whole import on an absolute path, a `..` segment, a backslash or an empty segment. The validator fails the entity when `files` omits the manifest, `dist/index.js` or the icon, or lists a file that isn't there or a path Metabase refuses.

**Icon.** The icon is the one asset an instance serves, and it must be an SVG file: `icon` in the manifest ends in `.svg` (any case). A bitmap icon (PNG, JPEG, GIF, WebP, ...) fails the plugin: `pack` refuses to archive it, an instance refuses the upload, and an import records the plugin as an error naming the icon. The validator fails the entity the same way.

### Entity

`custom_viz_plugin.yaml` is the plugin's serialized entity, with a single-entry `serdes/meta` whose `model` is `CustomVizPlugin`. What Metabase derives from the manifest on load (display name, icon, supported Metabase versions) is not repeated here.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `identifier` | string | Yes | The plugin's identifier and identity, equal to the manifest's `name` |
| `files` | array | Yes | The bundle's files, as paths relative to the plugin's directory (see Files) |
| `created_at` | string | No | ISO 8601 timestamp |
| `serdes/meta` | array | Yes | Identity path with `model: CustomVizPlugin` |

Whether a plugin is enabled is each instance's own setting and is not in the file.

### Manifest

`metabase-plugin.json` is the bundle's manifest, owned by the `@metabase/custom-viz` SDK and written by the developer. Metabase reads it from the bundle on load. The SDK treats every field as optional; the format requires `name`:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | The plugin's identifier; must equal the entity's `identifier`. Without it the plugin has no identity, and the validator fails the entity |
| `icon` | string | No | Filename of the plugin's icon under `dist/assets/`; must be an SVG file (`.svg`) |
| `metabase.version` | string | No | Semver range of Metabase versions the plugin supports (e.g., `">=1.64 <1.66"`); an instance outside it warns |
| `sdk.version` | string | No | Version of `@metabase/custom-viz` the bundle was built with. `pack` stamps it into the archived copy, so it is usually absent on disk; an instance only warns when it's missing or mismatched |

### Example

**`custom_viz_plugins/thumbs/custom_viz_plugin.yaml`:**

```yaml
files:
- dist/assets/icon.svg
- dist/index.js
- metabase-plugin.json
identifier: thumbs
serdes/meta:
- model: CustomVizPlugin
```

**`custom_viz_plugins/thumbs/metabase-plugin.json`:**

```json
{
  "name": "thumbs",
  "icon": "icon.svg",
  "metabase": {
    "version": ">=1.64"
  }
}
```

**A card rendered by it**, anywhere under `collections/`:

```yaml
name: Average Rating (Thumbs)
entity_id: cUsToMvIzCaRd0ExAmP12
collection_id: cOlViZsEtTiNgS0ExAmP1
creator_id: admin@example.com
type: question
display: custom:thumbs
dataset_query:
  "lib/type": mbql/query
  database: Sample Database
  stages:
  - "lib/type": mbql.stage/mbql
    source-table:
    - Sample Database
    - null
    - REVIEWS
    aggregation:
    - - avg
      - "lib/uuid": 0f4b1c2e-6a7d-4e5f-9a8b-1c2d3e4f5a6b
      - - field
        - "lib/uuid": 7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d
        - - Sample Database
          - null
          - REVIEWS
          - RATING
visualization_settings:
  "custom:thumbs:metric": avg
  "custom:thumbs:threshold": 3.5
  "custom:thumbs:show_value": true
serdes/meta:
- model: Card
```

---

## Version History

- **1.9.0**: HTTP actions
  - Action `type: http_action`, which calls an external API through a service, in the data actions namespace
  - New `Service` entity in the new top-level `services/` directory
  - Data App `allowed_actions`: the data actions an app runs besides those of its own collection, each `{action_id}`
- **1.8.0**: Data tests
  - New `CardTest`, `SegmentTest`, `MeasureTest` and `ActionTest` entities, each stored in a folder named after its subject's file, and `TestFixture` and `TestSuite` in the new top-level `data_test_fixtures/` and `test_suites/` directories
  - `TransformTest` accepts `format: fixture` inputs and `now`
- **1.7.0**: Custom Viz Plugin
  - New `CustomVizPlugin` entity at `custom_viz_plugins/{directory}/custom_viz_plugin.yaml`, keyed by `identifier` rather than `entity_id`, with its bundle unpacked beside it and listed under `files`
  - The validator reports warnings, which don't fail a file; it warns about a plugin directory that isn't its slugified identifier
  - Card `display` accepts `custom:<identifier>`; custom visualization settings documented
- **1.0.0**: Initial release
  - Entity key system (NanoID and foreign key references)
  - Folder structure specification with namespace-based collection layout
  - Collection, Card, Dashboard, Document, Segment, Measure, Snippet, Transform, TransformJob, TransformTag, TransformTest, PythonLibrary

---

## License

See LICENSE file for details.
