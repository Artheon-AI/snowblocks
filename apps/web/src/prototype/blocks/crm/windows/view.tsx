// PROTOTYPE ONLY. A new view of a page, or another name for one.
import { Kanban, Table2 } from "lucide-react";
import { useState } from "react";

import { closeOverlay } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { openWindow, told, type Ask } from "../actions";
import { Segments } from "../segments";
import { addView, KIND_NAME, kindOnPage, saveView, useCrm, type View } from "../model";
import { viewsOf } from "../schema";
import { rememberView } from "../view-state";

export function ViewWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const page = ask.page ?? "companies";
  const views = viewsOf(data, page);
  const there = views.find((view) => view.id === ask.view);
  const [name, setName] = useState(there?.name ?? "");
  const [layout, setLayout] = useState<View["layout"]>("table");
  const [scope, setScope] = useState<View["scope"]>("everyone");
  const [wrong, setWrong] = useState<string | false>(false);
  const list = page.startsWith("list-") ? data.lists[page.slice(5)] : undefined;
  const { many } = KIND_NAME[kindOnPage(page, data)];
  return (
    <FormWindow
      title={there ? "Rename the view" : "New view"}
      {...(there
        ? {}
        : { description: `Another way to look at ${list ? list.name : `your ${many}`}.` })}
      submit={there ? "Rename" : "Add view"}
      close={closeOverlay}
      onSubmit={() => {
        const title = name.trim();
        if (!title) return setWrong("Give it a name.");
        if (views.some((view) => view !== there && view.name.toLowerCase() === title.toLowerCase()))
          return setWrong("A view has this name already.");
        closeOverlay();
        if (there) {
          told(`It is called ${title} now`, saveView({ ...there, name: title }));
          return;
        }
        // It starts with the columns of the page's first view and shows everything.
        const base = views.find((view) => view.layout === "table") ?? views[0];
        rememberView(
          page,
          addView({
            page,
            name: title,
            scope,
            layout,
            filters: [],
            sort: [],
            columns: base?.columns ?? [{ field: "name" }],
            calcs: base?.calcs ?? {},
          }),
        );
      }}
    >
      <TextField
        label="Name"
        autoFocus
        selects
        value={name}
        placeholder={there ? "" : "Customers in the north"}
        error={wrong}
        onChange={(next) => {
          setName(next);
          setWrong(false);
        }}
      />
      {!there && (
        <>
          <Segments
            legend="Shows"
            value={layout}
            onChange={setLayout}
            options={[
              { id: "table", name: "A table", icon: <Table2 /> },
              { id: "board", name: "A board", icon: <Kanban /> },
            ]}
          />
          <Segments
            legend="Who sees it"
            value={scope}
            onChange={setScope}
            options={[
              { id: "everyone", name: "Everyone" },
              { id: "mine", name: "Only you" },
            ]}
          />
          {!list && (
            <p className="text-pretty text-text-2">
              To pick {many} by hand and take them through stages,{" "}
              <button
                type="button"
                onClick={() => openWindow("new-list", { kind: kindOnPage(page, data) })}
                className="rounded-sm font-medium text-foreground underline decoration-foreground/25 underline-offset-[3px] outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                make a list
              </button>
              .
            </p>
          )}
        </>
      )}
    </FormWindow>
  );
}
