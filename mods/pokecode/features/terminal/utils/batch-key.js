const KEY_CHARS = 3;

export const batchKey = (tabs, question, options) =>
  JSON.stringify(
    tabs.length > 0
      ? ["batch", tabs.length, tabs.map((tab) => tab.label.slice(0, KEY_CHARS))]
      : [
          "batch",
          question,
          options.map((option) => (option.role === "type" ? option.role : option.label)),
        ]
  );
