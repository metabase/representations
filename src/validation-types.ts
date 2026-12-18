// Types shared by the schema validator and the model-specific checks it runs.

export type ValidationError = {
  path: string;
  message: string;
};

// Rules a schema can't express because they reach outside the file: its
// path, or a sibling file.
export type Check = (doc: any, fullPath: string) => ValidationError[];
