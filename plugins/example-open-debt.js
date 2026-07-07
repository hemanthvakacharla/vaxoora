import { listTechDebt } from "../src/db.js";

export default function register(api) {
  api.registerFunction({
    id: "plugin_open_debt",
    kind: "metric",
    describe: "Open tech-debt count (example plugin)",
    run: async () => {
      const open = listTechDebt().filter(d => d.status !== "resolved");
      return { value: { open: open.length }, evidence: open.length + " open tech-debt items" };
    },
  });
  return { name: "example-open-debt", version: "1.0.0" };
}
