// Rebuild the offline example with Node 22.17+ from this directory.
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const read = f => readFileSync(new URL(f,import.meta.url),"utf8");
const engine = stripTypeScriptTypes(read("forge/src/shared/capacity.ts")).replaceAll("export function ", "function ");
const input=JSON.stringify(JSON.parse(read("example.json"))).replaceAll("<","\\u003c");
const scenes=JSON.stringify(JSON.parse(read("chapters.json"))).replaceAll("<","\\u003c");
const tour=read("tour.js").replace("/* CHAPTERS */",()=>scenes);
const html=read("view.html.in")
  .replace("/* ENGINE */",()=>engine).replace("/* DATA */",()=>input)
  .replace("</style>",()=>read("tour.css")+"\n</style>")
  .replace("<!-- TOUR -->",()=>read("tour.html.in"))
  .replace("</script>",()=>tour+"\n</script>");
writeFileSync(new URL("NOCRelay.html",import.meta.url),html);


