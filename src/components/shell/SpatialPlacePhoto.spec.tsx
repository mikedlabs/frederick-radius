// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLandmarkPhoto } from "@/lib/integrations/wikimedia";
import { getOwnedPlacePhoto } from "@/lib/owned-place-photos";
import { SpatialPhotoRow } from "./SpatialPlacePhoto";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("standalone map venue photographs", () => {
  let host: HTMLOListElement;
  let root: Root;
  const select = vi.fn();
  beforeEach(() => {
    select.mockClear();
    host = document.createElement("ol");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  async function row(slug: string, cluster = true) {
    await act(async () => root.render(
      <SpatialPhotoRow key={slug} slug={slug} name={slug} category="park" cluster={cluster}>
        {thumb => <button onClick={select}>{thumb}{slug}</button>}
      </SpatialPhotoRow>,
    ));
  }
  async function loadImage(width = 480) {
    const image = host.querySelector("img")!;
    Object.defineProperties(image, {
      naturalWidth: { value: width, configurable: true },
      naturalHeight: { value: 300, configurable: true },
    });
    await act(async () => image.dispatchEvent(new Event("load")));
  }

  it("adds exact bundled County photos to clusters and preserves permission and source outside selection", async () => {
    const slug = "ballenger-creek-park-frederick";
    await row(slug);
    const source = getLandmarkPhoto(slug)!;
    expect(host.querySelector("img")?.getAttribute("src")).toBe(source.localSrc);
    expect(host.querySelector("details")).toBeNull();
    await loadImage();
    expect(host.querySelector("summary")?.textContent).toBe("Frederick County Parks & Recreation · Used with permission");
    expect(host.querySelector("[data-photo-credit-text]")?.textContent).toContain("Used with permission · Frederick County · edited");
    expect(host.querySelector(`a[href="${source.source_url}"]`)?.textContent).toBe("Frederick County");
    expect(host.querySelector("button a, button summary")).toBeNull();
  });

  it("keeps the Commons capture year, original photographer link and reviewed crop", async () => {
    await row("chappelle-co");
    expect(host.querySelector("img")?.style.objectPosition).toBe("right");
    await row("brewers-alley-frederick", false);
    await loadImage();
    expect(host.querySelector("[data-photo-credit-year]")?.textContent).toBe("2004");
    const original = getLandmarkPhoto("brewers-alley-frederick")!.originalSourceUrl;
    expect(host.querySelector(`a[href="${original}"]`)?.textContent).toBe("Original photograph");
  });

  it("keeps owned first where an independently credited photograph also exists", async () => {
    await row("city-hall-8");
    expect(host.querySelector("img")?.getAttribute("src")).toBe(getOwnedPlacePhoto("city-hall-8")?.src);
    await loadImage();
    expect(host.querySelector("details, [data-photo-credit-line]")).toBeNull();
    await row("visitation-hotel");
    await loadImage();
    expect(host.querySelector("[data-place-photo-reference-context]")?.textContent).toContain("Appearance unverified");
  });

  it.each(["monocacy-national-battlefield-frederick", "unrecognized-place"])(
    "keeps %s selectable without starting a new cluster image request", async slug => {
      await row(slug);
      expect(host.querySelector("img, summary")).toBeNull();
      host.querySelector("button")!.click();
      expect(select).toHaveBeenCalledOnce();
    },
  );

  it("removes a failed image and its credit while preserving the row action", async () => {
    await row("chappelle-co");
    await loadImage();
    const image = host.querySelector("img")!;
    await act(async () => image.dispatchEvent(new Event("error")));
    expect(host.querySelector("img, details")).toBeNull();
    host.querySelector("button")!.click();
    expect(select).toHaveBeenCalledOnce();
  });

  it("rejects a one-pixel placeholder before exposing a credit", async () => {
    await row("chappelle-co");
    await loadImage(1);
    expect(host.querySelector("img, details")).toBeNull();
  });
});
