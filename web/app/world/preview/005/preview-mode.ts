export function isHostedWorld005() {
  return process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === "test/world-005-vercel";
}
