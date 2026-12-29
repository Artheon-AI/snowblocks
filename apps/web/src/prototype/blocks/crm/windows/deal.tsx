// PROTOTYPE ONLY. A new deal from anywhere. It needs a company or a contact, and either can be made
// with it. A deal that is open there already is pointed out before there are two.
import { useState } from "react";

import { closeOverlay, openRecord } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { told, type Ask } from "../actions";
import { AskedFields, FormField } from "../form";
import { recordIn } from "../model";
import { isRef, useNewDeal } from "../new-deal";
import { Twins } from "../quick-deal";
import { fieldAt, isMoney, NO_MONEY } from "../schema";
import { Understood } from "../step-input";
import { MoneyFields } from "../value-fields";
import { WhoField } from "../who-field";

export function NewDealWindow({ ask }: { ask: Ask }) {
  const { data, draft, change, who, twins, save } = useNewDeal(ask);
  const [missing, setMissing] = useState(false);
  const { values } = draft;
  const pick = (id: string, placeholder = "") => {
    const field = fieldAt(data, "deal", id);
    return field ? (
      <FormField
        kind="deal"
        field={field}
        value={values[id]}
        placeholder={placeholder}
        onChange={(value) => change({ values: { ...values, [id]: value } })}
      />
    ) : null;
  };
  return (
    <FormWindow
      title="New deal"
      submit="Add deal"
      close={closeOverlay}
      onSubmit={() => {
        if (!who) return setMissing(true);
        const { ref, commit } = save();
        closeOverlay();
        openRecord(ref, { beside: true });
        told(`${recordIn(data, draft.company)?.name ?? who} has a new deal`, commit);
      }}
    >
      <div className="flex gap-(--space-3)">
        <WhoField
          kind="company"
          value={draft.company ? [draft.company] : []}
          error={missing && !who && "Choose a company or a contact."}
          onChange={([company]) => change({ company })}
        />
        <WhoField
          kind="person"
          value={draft.contacts}
          company={draft.company}
          onChange={(contacts) => {
            const [first] = contacts;
            const theirs =
              first && isRef(first) ? recordIn(data, first)?.values.company : undefined;
            change({
              contacts,
              ...(!draft.company && typeof theirs === "string" ? { company: theirs } : {}),
            });
          }}
        />
      </div>
      <Twins data={data} deals={twins} />
      <TextField
        label="What it is about"
        value={draft.about}
        onChange={(about) => change({ about })}
        placeholder="Pilot, 25 seats, renewal"
      />
      <MoneyFields
        value={isMoney(values.value) ? values.value : NO_MONEY}
        onChange={(value) => change({ values: { ...values, value } })}
      />
      <div className="flex gap-(--space-3)">
        {pick("stage")}
        {pick("close", "No date")}
        {pick("owner")}
      </div>
      <AskedFields
        kind="deal"
        values={values}
        onChange={(field, value) => change({ values: { ...values, [field]: value } })}
      />
      <TextField
        label="Next step"
        value={draft.step}
        onChange={(step) => change({ step })}
        placeholder="Send proposal, Friday"
      >
        {draft.step.trim() && <Understood line={draft.step} />}
      </TextField>
    </FormWindow>
  );
}
