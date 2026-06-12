import { startJs } from "./pipelines/startJs.js";
import { startScss } from "./pipelines/startScss.js";
import { startImg } from "./pipelines/startImg.js";

await Promise.all([
  startJs({ watch: false, minify: true }),
  startScss({ watch: false, minify: true }),
  startImg({ watch: false }),
]);
