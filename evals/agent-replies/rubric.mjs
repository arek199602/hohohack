// An llm-rubric assertion from rubrics/<name>.txt with its {{placeholders}} filled here.
// promptfoo does not render test vars inside a rubric loaded with file:// (calibration caught the grader reading a
// literal "{{evidence}}"), so the text is filled before promptfoo sees it. A placeholder left unfilled throws.
import { readFileSync } from "node:fs";

export function rubric(name, values = {}, extra = {}) {
  const template = readFileSync(new URL(`./rubrics/${name}.txt`, import.meta.url), "utf8");
  const value = template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
    if (values[key] === undefined) throw new Error(`rubric ${name}: no value for {{${key}}}`);
    return values[key];
  });
  return { type: "llm-rubric", value, metric: extra.metric ?? name };
}
