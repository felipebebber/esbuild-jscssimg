import { startJs } from "./pipelines/startJs.js";
import { startScss } from "./pipelines/startScss.js";
import { startImg } from "./pipelines/startImg.js";

await Promise.all([
  startJs({ watch: true, minify: false }),
  startScss({ watch: true, minify: false }),
  startImg({ watch: true }),
]);
