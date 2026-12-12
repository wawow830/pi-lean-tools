import { VERSION } from "@earendil-works/pi-coding-agent";
import { measure } from "./tools.ts";

console.log(`Pi ${VERSION} · OpenAI Responses tool JSON · o200k_base`);
console.table(measure());
