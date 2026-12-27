import {test} from "node:test";
import assert from "node:assert/strict";
import {entrypointAssetIssues} from "./entrypoint-assets.mjs";

test("entrypoint detects missing or omitted scripts and styles, including case mismatch",()=>{
 const html='<LINK href="./styles.css?v=1" REL="stylesheet"><script defer src=script.js></script><script src="nested/lib.js#x"></script>';
 assert.deepEqual(entrypointAssetIssues(html,["styles.css","app.js","nested/lib.js"]),["Missing local asset: script.js"]);
 assert.deepEqual(entrypointAssetIssues(html,["script.js","nested/lib.js"]),["Missing local asset: styles.css"]);
 assert.deepEqual(entrypointAssetIssues(html,["styles.css","Script.js","nested/lib.js"]),["Missing local asset: script.js"]);
 assert.deepEqual(entrypointAssetIssues(html,["styles.css","script.js","nested/lib.js"]),[]);
});
test("static check skips comments, raw text, external paths, and non-stylesheet links",()=>{
 const html=`<!-- <script src="ignored.js"></script> -->
 <script>const s='<link rel="stylesheet" href="ignored.css">';</script>
 <textarea><script src="ignored.js"></script></textarea>
 <script src="https://example.com/ext.js"></script><link rel="icon" href="icon.css">
 <script src="actual.js"></script>`;
 assert.deepEqual(entrypointAssetIssues(html,[]),["Missing local asset: actual.js"]);
});
