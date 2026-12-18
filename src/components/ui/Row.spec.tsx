// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Row, RowList, Surface } from "./Row";

describe("content surfaces", () => {
  it("keeps bare articles and native list semantics without wrappers", () => {
    expect(renderToStaticMarkup(<Surface id="lead">Baker Park</Surface>))
      .toBe('<article id="lead">Baker Park</article>');
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <RowList>
        <Surface as="li" variant="ruled" value={2} className="py-4">Arts</Surface>
        <Row title="Parks" />
        <Row title="Events" href="/events" />
      </RowList>,
    );
    expect(host.querySelectorAll("ul > li")).toHaveLength(3);
    expect(host.querySelector("li")?.outerHTML).toContain('value="2"');
    expect(host.querySelector("li")?.className).toBe("py-4 border-b");
    expect(host.querySelector("li")?.style.borderColor).toBe("var(--app-border)");
    expect(host.querySelector("li > a")?.getAttribute("href")).toBe("/events");
  });

  it("keeps the native article ref, accessible name and separate hit targets", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    const root = createRoot(host);
    const ref = createRef<HTMLElement>();
    const save = vi.fn();
    try {
      await act(async () => root.render(
        <Surface variant="linked" ref={ref} data-decision-id="fixture" aria-labelledby="heading" style={{ padding: "1rem" }}>
          <a id="heading" href="#event" className="min-h-11">Events</a>
          <button type="button" onClick={save}>Save</button>
        </Surface>,
      ));
      const article = host.querySelector("article")!;
      expect(ref.current).toBe(article);
      expect(article.dataset.decisionId).toBe("fixture");
      expect(article.getAttribute("aria-labelledby")).toBe("heading");
      expect(article.className).toContain("has-[>a:focus-visible]:outline-2");
      expect(article.style.padding).toBe("1rem");
      expect(article.querySelector("a")?.className).toBe("min-h-11");
      article.querySelector<HTMLButtonElement>(":scope > a + button")!.click();
      expect(save).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
    expect(ref.current).toBeNull();
  });
});
