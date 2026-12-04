// The password session must be revoked before clearing the legacy fallback.
export async function signOutOwner(passwordSession: boolean) {
  if (passwordSession) {
    const response = await fetch("/api/auth/sign-out", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:"{}",
    });
    if (!response.ok) throw new Error("Could not sign out of your account");
  }
  const response = await fetch("/api/world/session", {method:"DELETE"});
  if (!response.ok) throw new Error("Could not clear the owner session");
}
