/**
 * Keyboard activation for elements that act as buttons but cannot be one.
 *
 * Plenty of rows, cards and chips in this app carry an onClick and nothing
 * else, so a keyboard user cannot reach or trigger them at all. The honest fix
 * is usually a real <button>, but not always: a clickable row that already
 * contains its own buttons cannot nest one, and swapping the element would
 * change the layout. Those get these props instead — which must behave the way
 * a button does, or the role is a lie.
 */
import { activateProps } from "../a11y";

type KeyEvt = {
  key: string;
  preventDefault: () => void;
  stopPropagation: () => void;
};

function press(key: string) {
  const calls = { prevented: 0, stopped: 0 };
  const event: KeyEvt = {
    key,
    preventDefault: () => {
      calls.prevented++;
    },
    stopPropagation: () => {
      calls.stopped++;
    },
  };
  return { event, calls };
}

describe("activateProps", () => {
  it("announces itself as a button and is reachable by Tab", () => {
    const props = activateProps(() => {});
    expect(props.role).toBe("button");
    expect(props.tabIndex).toBe(0);
  });

  it("fires on click", () => {
    let fired = 0;
    activateProps(() => fired++).onClick({} as never);
    expect(fired).toBe(1);
  });

  it.each(["Enter", " "])("fires on %s, like a button", (key) => {
    let fired = 0;
    const { event } = press(key);
    activateProps(() => fired++).onKeyDown(event as never);
    expect(fired).toBe(1);
  });

  it("swallows the default on Space so the page does not scroll away", () => {
    const { event, calls } = press(" ");
    activateProps(() => {}).onKeyDown(event as never);
    expect(calls.prevented).toBe(1);
  });

  it("ignores every other key, so typing still reaches the page", () => {
    let fired = 0;
    for (const key of ["a", "Tab", "Escape", "ArrowDown", "Shift"]) {
      const { event } = press(key);
      activateProps(() => fired++).onKeyDown(event as never);
    }
    expect(fired).toBe(0);
  });

  it("can stop the event reaching a clickable ancestor", () => {
    // For controls nested inside an already-clickable row, where activating
    // the inner control must not also activate the row.
    const { event, calls } = press("Enter");
    activateProps(() => {}, { stopPropagation: true }).onKeyDown(event as never);
    expect(calls.stopped).toBe(1);

    const plain = press("Enter");
    activateProps(() => {}).onKeyDown(plain.event as never);
    expect(plain.calls.stopped).toBe(0);
  });

  it("forwards the originating event, so callers can guard on it", () => {
    // Some rows must ignore a click that landed on a checkbox inside them,
    // which is only knowable from the event.
    const seen: unknown[] = [];
    const props = activateProps((event) => seen.push(event));
    const click = { target: "checkbox" };
    props.onClick(click as never);
    expect(seen).toEqual([click]);

    const { event } = press("Enter");
    props.onKeyDown(event as never);
    expect(seen).toHaveLength(2);
    expect((seen[1] as { key: string }).key).toBe("Enter");
  });

  it("takes an accessible name", () => {
    expect(activateProps(() => {}, { label: "Expand note" })["aria-label"]).toBe("Expand note");
    expect(activateProps(() => {})["aria-label"]).toBeUndefined();
  });

  it("can report pressed state for toggles", () => {
    expect(activateProps(() => {}, { pressed: true })["aria-pressed"]).toBe(true);
    expect(activateProps(() => {})["aria-pressed"]).toBeUndefined();
  });

  it("marks a disabled control and stops it firing", () => {
    let fired = 0;
    const props = activateProps(() => fired++, { disabled: true });
    expect(props["aria-disabled"]).toBe(true);
    expect(props.tabIndex).toBe(-1);
    props.onClick({} as never);
    const { event } = press("Enter");
    props.onKeyDown(event as never);
    expect(fired).toBe(0);
  });
});
