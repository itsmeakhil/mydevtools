/**
 * The app has no address bar and no browser chrome. If a render throws above
 * the router, or a lazy chunk fails to arrive, there is nothing for the user to
 * click — so every failure has to land on something that offers a reload.
 *
 * Next supplied two of these for free: global-error.tsx above the layout, and a
 * nested error.tsx that kept the shell alive when a page failed. Both were
 * deleted with the framework; this is their replacement.
 *
 * React cannot be rendered in this suite (node environment, no
 * @testing-library/react — see components/api-client/__tests__/tabs-context.test.tsx),
 * so these exercise the boundary's contract directly: the static reducer React
 * calls on a throw, and what render() returns in each state.
 */
import { ErrorBoundary } from "../error-boundary";

type BoundaryProps = React.ComponentProps<typeof ErrorBoundary>;

function make(props: Partial<BoundaryProps> = {}) {
  const full = { children: "content" as unknown as React.ReactNode, ...props };
  return new ErrorBoundary(full as BoundaryProps);
}

describe("ErrorBoundary", () => {
  it("records the error React hands it", () => {
    const boom = new Error("chunk failed");
    expect(ErrorBoundary.getDerivedStateFromError(boom)).toEqual({ error: boom });
  });

  it("renders its children while nothing has thrown", () => {
    const b = make({ children: "the app" as unknown as React.ReactNode });
    b.state = { error: null };
    expect(b.render()).toBe("the app");
  });

  it("renders a fallback instead of the children once something throws", () => {
    const b = make({ children: "the app" as unknown as React.ReactNode });
    b.state = { error: new Error("boom") };
    const out = b.render();
    expect(out).not.toBe("the app");
    expect(out).toBeTruthy();
  });

  it("offers the caller's own fallback when one is supplied", () => {
    // Lets a tool-level boundary keep the shell up instead of replacing it.
    const fallback = "inline notice" as unknown as React.ReactNode;
    const b = make({ children: "the app" as unknown as React.ReactNode, fallback });
    b.state = { error: new Error("boom") };
    expect(b.render()).toBe(fallback);
  });

  it("reports the error so a blank-looking window is still diagnosable", () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const b = make();
      b.componentDidCatch(new Error("boom"), { componentStack: "x" } as React.ErrorInfo);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
