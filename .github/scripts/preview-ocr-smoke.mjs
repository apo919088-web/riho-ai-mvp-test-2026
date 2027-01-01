const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const pullNumber = process.env.GITHUB_PR_NUMBER;
const previewCommit = process.env.PREVIEW_COMMIT;
if (!token || !repository || !pullNumber || !previewCommit) throw new Error("Missing Preview OCR smoke-test environment.");

const shortSha = previewCommit.slice(0, 7);
const commentsUrl = "https://api.github.com/repos/" + repository + "/issues/" + pullNumber + "/comments?per_page=100";
const headers = {
  authorization: "Bearer " + token,
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
};
let previewUrl = null;
for (let attempt = 0; attempt < 60; attempt += 1) {
  const response = await fetch(commentsUrl, { headers });
  if (!response.ok) throw new Error("GitHub comment lookup failed: HTTP " + response.status);
  const comments = await response.json();
  const matching = comments.find(comment =>
    typeof comment.body === "string" &&
    comment.body.includes("[cloudflare-bot-data]") &&
    comment.body.includes(shortSha) &&
    comment.body.includes(">Preview</a>")
  );
  if (matching) {
    const match = matching.body.match(/https:\/\/[a-z0-9-]+-riho-ai-mvp-test-2026\.apo919088\.workers\.dev/iu);
    if (match) { previewUrl = match[0]; break; }
  }
  await new Promise(resolve => setTimeout(resolve, 10_000));
}
if (!previewUrl) throw new Error("Cloudflare Preview URL was not published for commit " + shortSha);

let response;
let body = {};
for (let attempt = 0; attempt < 3; attempt += 1) {
  response = await fetch(previewUrl + "/api/ocr-self-test", {
    method: "POST",
    headers: { "x-riho-preview-debug": "enabled", accept: "application/json" },
    signal: AbortSignal.timeout(120_000),
  });
  body = await response.json().catch(() => ({}));
  const rateLimited = response.status === 500 && typeof body.debug_error === "string" &&
    /BROWSER_RUN_HTTP_429/u.test(body.debug_error);
  if (!rateLimited || attempt === 2) break;
  const retryAfter = Number(body.debug_error.match(/"retryAfter"\\s*:\\s*(\\d+)/u)?.[1] || 20);
  console.log("Browser Run rate limited; retrying after " + retryAfter + " seconds.");
  await new Promise(resolve => setTimeout(resolve, (retryAfter + 1) * 1000));
}
if (!response.ok) throw new Error("OCR smoke endpoint failed: HTTP " + response.status + " " + JSON.stringify(body));
if (body.totalPages !== 1 || body.ocrPagesAttempted !== 1 || !body.recognizedRiho || body.recognizedTextLength < 3) {
  throw new Error("OCR runtime did not recognize the raster-only fixture: " + JSON.stringify(body));
}
if ((body.ocrPagesSucceeded || 0) + (body.ocrPagesLowConfidence || 0) !== 1) {
  throw new Error("OCR confidence accounting is inconsistent: " + JSON.stringify(body));
}
console.log("PASS: Browser Run raster-only PDF OCR smoke test.");
console.log(JSON.stringify({
  previewUrl,
  totalPages: body.totalPages,
  ocrPagesAttempted: body.ocrPagesAttempted,
  ocrPagesSucceeded: body.ocrPagesSucceeded,
  ocrPagesLowConfidence: body.ocrPagesLowConfidence,
  recognizedRiho: body.recognizedRiho,
  confidence: body.confidence,
  evidenceEligible: body.evidenceEligible,
}));
