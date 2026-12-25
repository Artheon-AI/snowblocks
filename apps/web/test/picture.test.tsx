import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { Picture, PictureSource } from "@/components/picture";

afterEach(cleanup);

it("loads a picture again once someone is back whose session had ended", async () => {
  let ended = true;
  let asked = 0;
  const client = createClientWith("https://north.example.test", async () => {
    asked++;
    return ended
      ? Response.json({ error: "unauthorized" }, { status: 401 })
      : Response.json({ type: "image/jpeg", image: "cGhvdG8=" });
  });
  const actor = { instance_id: "one", account_id: "two" };
  const cache = new QueryClient();
  const show = () =>
    render(
      <QueryClientProvider client={cache}>
        <PictureSource value={{ client, actor }}>
          <Picture id="photo" className="" plain="">
            A
          </Picture>
        </PictureSource>
      </QueryClientProvider>,
    );
  const before = show();
  await waitFor(() => expect(asked).toBe(1));
  await waitFor(() => expect(cache.isFetching()).toBe(0));
  // An answer that cannot change is not asked for again.
  expect(asked).toBe(1);
  before.unmount();
  ended = false;
  const { container } = show();
  await waitFor(() =>
    expect(container.querySelector("img")?.src).toBe("data:image/jpeg;base64,cGhvdG8="),
  );
});
