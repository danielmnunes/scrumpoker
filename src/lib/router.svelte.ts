/** Router mínimo: o app tem duas rotas, não precisa de mais que isso. */
class Router {
  path = $state(typeof location !== "undefined" ? location.pathname : "/");

  constructor() {
    if (typeof window === "undefined") return;
    addEventListener("popstate", () => {
      this.path = location.pathname;
    });
  }

  navigate(to: string): void {
    history.pushState({}, "", to);
    this.path = to;
  }
}

export const router = new Router();
