// Tiny client for the Starstead server.

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export const api = {
  offset: 0,

  now() { return Date.now() / 1000 + this.offset; },

  sync(serverTime) {
    if (typeof serverTime === "number") this.offset = serverTime - Date.now() / 1000;
  },

  async state() {
    let res;
    try { res = await fetch("/api/state", { credentials: "same-origin", cache: "no-store" }); }
    catch (e) { throw new ApiError("Can't reach the Starstead server. Is it still running?", 0); }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(body.error || "Something went wrong.", res.status);
    this.sync(body.serverTime);
    return body;
  },

  async act(op, data = {}) {
    let res;
    try {
      res = await fetch("/api/act", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, ...data }),
      });
    } catch (e) {
      throw new ApiError("Can't reach the Starstead server. Is it still running?", 0);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(body.error || "Something went wrong.", res.status);
    if (body.serverTime) this.sync(body.serverTime);
    if (body.state?.serverTime) this.sync(body.state.serverTime);
    return body;
  },
};
