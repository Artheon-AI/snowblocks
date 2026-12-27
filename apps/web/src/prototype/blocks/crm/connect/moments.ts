// PROTOTYPE ONLY. The moments of the CRM that take some steps to reach, for the panel "States": each
// puts you at its start.
import { go, openSettings, switchWorkspace } from "../../../nav";
import { store } from "../../../state";
import { setTweak } from "../../../tweaks";
import { openWindow } from "../actions";
import { agentEdit, agentRun } from "../agent";
import { addLead } from "./leads";
import { ALL, IN_CRM } from "./parts";
import { change } from "./store";

function at(page: string, tweaks: Record<string, string> = {}): void {
  switchWorkspace("labs");
  store.set({ overlay: null, settings: null, peek: null });
  setTweak("scenario", "mix");
  setTweak("role", "owner");
  setTweak("crmData", "months");
  setTweak("crmMail", "connected");
  for (const [id, value] of Object.entries(tweaks)) setTweak(id, value);
  go(page);
}

const STEPS: { label: string; run: () => void }[] = [
  { label: "The first five minutes", run: () => at("b/crm/companies", { crmData: "empty" }) },
  {
    label: "Enter the company’s Google app",
    run: () => {
      at("b/crm/companies", { crmMail: "unset" });
      change({ app: { id: "", secret: "" } });
      openWindow("connect");
    },
  },
  {
    label: "A member before that",
    run: () => at("b/crm/companies", { crmMail: "unset", role: "editor" }),
  },
  {
    label: "Connect your Google account",
    run: () => {
      at("b/crm/companies", { crmMail: "off" });
      openWindow("connect");
    },
  },
  { label: "Google took its permission back", run: () => at("inbox", { crmMail: "lost" }) },
  {
    label: "Choose the account the CRM reads",
    run: () => {
      at("b/crm/companies");
      openSettings(IN_CRM);
    },
  },
  {
    label: "See every connection",
    run: () => {
      at("b/crm/companies");
      openSettings(ALL);
    },
  },
  {
    label: "Choose connections in an automation",
    run: () => {
      at("b/automations", { crmApps: "all" });
      openWindow("tools");
    },
  },
  {
    label: "A member leaves",
    run: () => {
      at("b/crm/companies");
      openSettings("workspace/general");
    },
  },
  {
    label: "Bring a lead into the CRM",
    run: () => {
      at("b/leads/leads");
      addLead({
        name: "Signe Toft",
        title: "Site lead",
        company: "Nordhavn Cold Chain",
        from: "leads",
      });
    },
  },
  {
    label: "Your agent changes one company",
    run: () => {
      at("b/crm/companies");
      store.set({ peek: "company:halden" });
      window.setTimeout(() => agentEdit("company:halden"), 1200);
    },
  },
  {
    label: "Your agent changes many companies",
    run: () => {
      at("b/crm/companies");
      agentRun();
    },
  },
];

/**
 * The panel stands around the app, which runs in a frame with records of its own, so a moment is
 * played inside the frame when there is one.
 */
export const MOMENTS = STEPS.map(({ label, run }) => ({
  label,
  run: () => {
    const frame = document.querySelector("iframe")?.contentWindow;
    if (frame) frame.postMessage({ moment: label }, window.location.origin);
    else run();
  },
}));
window.addEventListener("message", ({ origin, data }: MessageEvent<unknown>) => {
  if (origin !== window.location.origin || typeof data !== "object" || data === null) return;
  const label = "moment" in data ? data.moment : undefined;
  STEPS.find((step) => step.label === label)?.run();
});
