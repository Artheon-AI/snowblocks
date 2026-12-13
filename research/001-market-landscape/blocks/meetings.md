# Meetings: booking, changes, capture, follow-up

[Market survey](../README.md) · [Forms and messaging](messaging.md) · [CRM](crm.md) · [Knowledge and search](knowledge.md)

Research snapshot, 13 Dec 2026. Products covered: Google Calendar appointment schedules with Gemini in Meet, Cal.com (hosted) and its open fork Cal.diy, Calendly, Granola and Fathom, plus the open-source projects nearest to them. Vendor help pages were fetched directly on 13 Dec 2026. Most carry no edit date. Where a page shows one, it is given in the citation.

Evidence labels used below:

- **Doc**: the vendor's own help page, changelog or API reference.
- **Thread**: a dated forum, community or Hacker News post. One person's experience.
- **Press/legal**: journalism, law-firm alerts, docket summaries.
- **Inference**: our reading across sources, not stated by any of them.
- **Unknown**: looked for and not found.

Posts on X came from a separate discovery pass. They were used only as leads and are summarised briefly in §9.

---

## 0. What changed in 2026

The category moved fast this year. Several claims that were true in early 2026 are now out of date.

| Date (2026) | Change | Status on 13 Dec |
|---|---|---|
| 14–15 Apr | Cal.com closes its source. The public repo becomes **Cal.diy** (MIT), with routing forms, workflows and teams removed ([why](https://cal.com/blog/cal-com-goes-closed-source-why); [Cal.diy](https://cal.com/blog/cal-diy-open-source-to-closed-source)) | Shipped. Cal.diy has had no tagged release since v6.2.0 (1 Mar) |
| Apr | **Fathom 3.0**: new desktop app, bot-free capture, live summaries ([release notes](https://help.fathom.video/en/articles/6220097)) | GA. Bot-free capture spread across Zoom, Meet and Windows through December |
| 5 May | Google lets admins **require explicit consent** before notes, recording or transcripts start in Meet ([Workspace Updates](https://workspaceupdates.googleblog.com/2026/04/require-explicit-consent-for-take-notes-with-Gemini-recordings-and-transcripts-in-Google-Meet.html)) | Rolled out. Off by default |
| 30 Jul | *Chamberlain v. Granola* filed in N.D. Cal. | Motions to dismiss and compel arbitration filed 20 Nov. Hearing set for 25 Feb 2027 (§7) |
| 13 Aug | *In re Otter.AI Privacy Litigation*: motion to dismiss granted **in part**. Core wiretap/CIPA claims survive ([Baird Holm, 24 Aug](https://www.bairdholm.com/blog/core-privacy-claims-against-ai-note-taking-platform-survive-dismissal/)) | Proceeding |
| 19 Aug | **Calendly Notetaker** and the Callie assistant launch, English only ([press release](https://calendly.com/newsroom/press-release/calendly-new-ai-product-suite)) | Notetaker GA on the Plus plans. Callie still labelled Beta |
| Oct | Fathom iOS app for in-person capture ([release notes](https://help.fathom.video/en/articles/6220097)) | GA |
| 13 Nov | Granola desktop 7.795.0 lets participants **stop Granola for everyone** from a Heads Up page or live link ([doc](https://docs.granola.ai/help-center/consent-security-privacy/stop-granola-transcription.md)) | Enterprise only |
| 16 Nov | **Cal.com v7.0** ships Cal Desktop for macOS with bot-free **Cal Notes** ([changelog, 16 Nov](https://cal.com/blog/calcom-v7-0)) | macOS GA. Windows "coming soon" |
| Dec | Fathom bot-free recording on Windows 11 ([release notes](https://help.fathom.video/en/articles/6220097)) | New sign-ups. Needs the Chrome extension and an English browser |

**Inference.** By December every scheduler covered here also captures meetings (Google through Gemini notes, Cal.com through Cal Video and Cal Notes, Calendly through Notetaker). Of the two notetakers, Granola now schedules from chat and Fathom drafts follow-ups. The products still differ, but along new lines: who is notified, who owns the record, and whether an edit flows back.

---

## 1. Stage map

| Stage | Google Calendar + Meet | Cal.com (hosted) | Calendly | Granola | Fathom |
|---|---|---|---|---|---|
| Booking page | 1 free; more on paid tiers | Yes | Yes | No (Chat creates Google Calendar events) | No |
| Routing | No | Routing forms, Salesforce owner, attributes (Org/Enterprise) | Routing on Professional+ via HubSpot/Marketo/Pardot forms | — | — |
| Booker can reschedule | **No** (cancel only) | Yes, unless disabled; minimum reschedule notice | Yes; policy text is display-only | — | — |
| Host "request reschedule" | No | Yes (cancels and emails booker) | Manual | — | — |
| No-show | Not documented | Manual mark, plus Cal Video auto-detect for host and guest; Stripe no-show fee | Manual mark; no-show automation | — | — |
| Capture | Gemini "Take notes for me" in Meet, in person (Android) and in Zoom/Teams via Chrome tab-share | Cal Video record/transcribe; Cal Notes desktop (bot-free, on-device) | Bot (Zoom, Meet, Teams) | Bot-free, desktop + mobile | Bot or bot-free; iOS in person |
| Participant notice | Pencil icon; admin-forced consent (May) | Recording banner; ElevenLabs checkbox for guests on every join; Cal Notes: "Let them know" | Host approval; recording message and chat post | Optional chat message/watermark; Enterprise Heads Up + stop | Bot banner; consent email ~24h ahead; optional enforced chat notice |
| User's own notes steer summary | No | Cal Notes: yes | No | **Yes**, with transcript citations | No |
| Edit transcript | Doc is editable text | Unknown | Unknown | Delete chunks (desktop) | Trim (cuts video too); admin can lock |
| CRM push | No | Webhooks/apps | Salesforce, HubSpot, Zapier | Salesforce, HubSpot, Attio, Pipedrive, Affinity | HubSpot, Salesforce; Asana, Zapier, API/webhooks |
| Follow-up email | "Next steps" section only | Cal Notes → Gmail draft | Drafts a follow-up | Auto-suggested drafts + Chat workflows; **sends from Granola** after review | Ask Fathom drafts; human copies/sends |

Sources are cited in the sections below.

---

## 2. Journey A: an external prospect books a call

### Calendly

1. The host shares an event link, or places it behind a HubSpot, Marketo or Pardot form with **Routing** (Professional, Teams, Teams Plus, Enterprise). Salesforce and HubSpot lookups send known leads "to the correct owner". Salesforce lookup skips "bot owners" and falls back to a route such as round robin. Low scores can be sent to a message or URL. Each SDR–AE pair needs its own route ([routing, updated 20 Oct 2026](https://calendly.com/help/calendly-routing); [Salesforce lookup examples](https://calendly.com/help/routing-with-salesforce-lookup-examples)).
2. Round-robin events assign a host by distribution rules ([round robin overview, updated 5 Oct 2026](https://calendly.com/help/round-robin-distribution-overview)).
3. The invitee gets a confirmation with cancel and reschedule links. Reminders and confirmations run as **Automations** attached to event types, not account-wide ([automations overview, updated 23 Sep 2026](https://calendly.com/help/workflows-overview)).
4. If Notetaker is on and the host is on **Standard Plus** or **Teams Plus**, a bot is scheduled to join. Notetaker also creates a Calendly contact for every attendee ([what to expect, updated 26 Oct 2026](https://calendly.com/help/what-to-expect-when-notetaker-joins-your-meetings); [CRM recaps, updated 29 Sep 2026](https://calendly.com/help/how-to-send-recaps-to-your-crm-and-other-apps)).

Plan boundary. Calendly's pricing page shows Standard at $10 and Teams at $16 per seat per month, with Notetaker and Callie as the "Plus" upgrades. Enterprise starts at $15k a year and 50 seats. Notetaker and Callie are English-only ([pricing](https://calendly.com/pricing)). The Plus price was not legible in the fetched page. The Plus rates remain unverified.

### Cal.com (hosted)

1. Routing forms end each route in an event, an external redirect or a message. Fallback goes to a per-route subset of hosts. Salesforce ownership is matched by email, account Website or the contact's domain. Admins see a routing trace for each booking ([routing overview](https://cal.com/help/routing/routing-overview)). Attribute routing needs Organizations or Enterprise ([attributes](https://cal.com/help/routing/routing-with-attributes)). Headless routing takes answers as URL parameters ([headless](https://cal.com/help/routing/headless-routing)).
2. Paid events can take payment at booking or **save the card for a no-show fee**. A last-minute-cancellation window can trigger the fee automatically. No-show fees do not work with seats, and paid bookings do not work with recurring events ([paid bookings](https://cal.com/help/bookings/paid-bookings)).
3. Hosts can attach **private notes** to a booking: prep material, CRM IDs, warnings. These never reach the attendee. In the default mode Cal.com adds a host-only `📝 {title} [Private Note]` calendar entry. In `separate_events` mode the host and guests get two separately synchronised events, and edits the host makes in their own calendar (time, title, location, cancellation) flow back into the booking ([private notes](https://cal.com/docs/features/private-notes.md)).
4. If the location is Cal Video, the event type can **auto-record** once a host joins. Guests who join first are not recorded until a host arrives. Auto-recording still runs when "Disable recording for organizer" is on, and in that case the organizer has no button to stop it ([automatic recording](https://cal.com/docs/features/cal-video-automatic-recording.md)). Auto-record needs a team plan.

### Google Calendar appointment schedules

1. Personal accounts and Business Starter get one booking page. Paid tiers add more pages, up to five non-editable email reminders, and multi-calendar availability checks. Workspace Individual and above add Stripe payments and booker email verification. Secondary calendars and up to 20 co-hosts need Business Standard or higher ([premium features](https://support.google.com/calendar/answer/16287038); [create](https://support.google.com/calendar/answer/10729749)).
2. Since Aug 2025, users with no schedule get a **pre-configured booking page** built from their working hours. It does not follow later changes to working hours. Booking pages can only be created or edited on the web ([Workspace Updates, Aug 2025](https://workspaceupdates.googleblog.com/2025/08/pre-configured-appointment-booking-calendar.html)).
3. Availability: an event marked Busy hides its slots, a Busy all-day event blanks the day, and Yes or Maybe RSVPs also block time. Co-host calendars are not checked by default ([availability](https://support.google.com/calendar/answer/16287054)).
4. With no link at all: Gmail's "Help me schedule" proposes slots inside the email thread. Since Mar 2026 it handles groups of up to 20, but only checks calendars the sender can see ([Workspace Updates, Mar 2026](https://workspaceupdates.googleblog.com/2026/03/use-help-me-schedule-in-gmail-to-easily-set-up-a-meeting-time-with-multiple-guests.html)).

### The notetakers at booking time

Neither Granola nor Fathom has a booking page. Granola Chat can now "find a time and create an event" on Google Calendar, showing conflicts before **Create event**. It only works for "People in your Google Workspace domain", so external prospects are out of scope ([workflows in Chat](https://docs.granola.ai/help-center/getting-more-from-your-notes/workflows-in-chat.md)).

---

## 3. Journey B: the prospect reschedules, cancels, or the host moves the meeting

| Action | Google | Cal.com | Calendly |
|---|---|---|---|
| Booker cancels | Link in confirmation. **Anyone it is forwarded to can also cancel** ([cancel](https://support.google.com/calendar/answer/10737245)) | Link, unless **Disable cancelling** is on. That setting also blocks the organizer ([disable](https://cal.com/help/event-types/disable-canceling-rescheduling)) | Link; policy shown but not enforced |
| Booker reschedules | No self-serve reschedule documented | Link, unless **Disable rescheduling** is on (also blocks the organizer). The event's minimum reschedule notice applies to everyone except the organizer ([manage a booking](https://cal.com/help/bookings/manage-a-booking)) | Link. A cancellation policy "doesn't restrict cancellations or reschedules". To stop changes, remove the links from emails ([policy, updated 24 Aug 2026](https://calendly.com/help/how-to-add-a-cancellation-policy)) |
| Host asks booker to pick a new time | Cancel and re-share the link | **Request reschedule** cancels the booking and emails the booker. Not for seated events | Manual |
| Host moves it directly | Edit the event | Drag in Day/Week calendar view, then **Reschedule**. Hosts see busy and free slot indicators | Reschedule in Calendly, or edit the event in the connected calendar (see failure below) |
| Delete without notice | Deleting a schedule leaves booked events in place | **Delete booking** removes it "without notifying attendees" | — |
| Past or missed meetings | — | **Allow rescheduling past events** lets a no-show rebook on the old link ([allow rescheduling](https://cal.com/help/event-types/allow-rescheduling)) | No-show automation sends a rebook email (§4) |

**Round robin on reschedule (Calendly).** By default a rescheduled round-robin meeting is reassigned through distribution rules. Hosts can switch **Rescheduling preferences** to *Use same hosts as original meeting*. Events with multiple host pools skip host choice when rescheduled from the Meetings page ([round robin, updated 5 Oct 2026](https://calendly.com/help/round-robin-distribution-overview)).

**Failure modes reported by users (Thread):**

- *Calendar edits bypass the same-host rule.* A team set "Use same host". When a host moved the event in Google Calendar, Calendly cancelled it with the reason "Rescheduled from connected calendar event", made a new booking and often gave it to a different host. Moderators asked for details and posted no fix ([Calendly community, 26 Feb 2026](https://community.calendly.com/how-do-i-40/round-robin-use-same-host-setting-is-being-ignored-when-rescheduling-via-google-calendar-5421)).
- *Reschedule ignores availability.* An admin reports that round-robin reschedules "routinely ignore host working hours, existing Calendly meetings and other Google Calendar events". Support said "we don't have a timeline for a fix" ([community, 14–17 Dec 2025](https://community.calendly.com/how-do-i-40/reschedule-ignores-host-working-hours-and-existing-google-calendar-events-5124)). This is just outside the 2026 window. It is included because the Feb 2026 thread describes a related path.
- *No separate notice rule for reschedules.* As of Feb 2026 a community reply confirms there is still no minimum notice for reschedules alone ([community](https://community.calendly.com/how-do-i-40/add-a-minimum-rescheduling-notice-option-for-invitees-3671)). Cal.com does document one.

**Inference.** When the calendar is two-way synced, it is a second editing surface. An edit there arrives in the scheduler as a cancel plus a new booking, and rules attached to the original booking (host, notice, private-note copy) can be lost along the way. Cal.com's `separate_events` mode is the only design found that documents how host-calendar edits are reconciled back to guests.

---

## 4. Journey C: the prospect does not show up

| | Detects absence | Who can be marked | What it triggers |
|---|---|---|---|
| Google | Not documented | — | — |
| Calendly | **No.** Hosts mark no-shows by hand after the start time, per invitee; the mark can be undone and appears in the CSV export ([no-shows, updated 1 Sep 2026](https://calendly.com/help/how-to-mark-no-shows-for-meetings)) | Invitees | "Send an email to a no-show invitee to reschedule". Marked no-shows get **only** no-show automations, not thank-yous or surveys. Needs Standard+ ([automations](https://calendly.com/help/workflows-overview)) |
| Cal.com bookings | **Yes, for Cal Video.** Separate webhook triggers fire when hosts or guests fail to join within *n* minutes | Attendees **and hosts** (`noShowHost`) | `BOOKING_NO_SHOW_UPDATED` fires when "a host or attendee is marked as a no-show" ([webhooks](https://cal.com/help/webhooks)). Stripe **Collect no-show fee** ([manage](https://cal.com/help/bookings/manage-a-booking)) |
| Cal Events (RSVP events, v7) | No | Confirmed guests, from the check-in roster | Attendance record only. It "Doesn't trigger the Booking No-show Updated webhook" or workflows ([Cal Events no-shows](https://cal.com/docs/features/cal-events-no-shows.md)) |

This resolves a contradiction in an earlier version of this chapter. The page saying no webhook fires covers **Cal Events**, Cal.com's ticketing and RSVP product. It does not cover booking no-shows.

**Scale pain (Thread).** A firm running large Zoom sessions through Calendly writes: "if 50 people book slots and only 25 show, I end up manually reviewing and marking no-shows for the other 25 just to trigger any follow-up." The reply: Calendly "doesn't automatically know who attended a Zoom meeting". It suggests exporting the Zoom participant report, diffing it against a Calendly export in a sheet, and marking no-shows through Zapier ([Calendly community, 18–19 Mar 2026](https://community.calendly.com/how-do-i-40/question-about-zoom-no-shows-and-auto-marking-of-who-showed-for-my-zoom-5485)). Zapier offers an "Invitee No-Show Created" trigger, and n8n publishes a template that checks Zoom participants against bookings ([n8n](https://n8n.io/workflows/9959)).

**Inference.** Calendly Notetaker now joins meetings, so it knows who attended. No documentation connects Notetaker attendance to the no-show mark. **Unknown** whether that link exists.

---

## 5. Journey D: capture, notice and consent

### Gemini "Take notes for me" (Google)

- **Where.** It runs in Meet. It also runs **in person** from the Android Meet app ("set your device nearby"), and in **Zoom or Teams calls** by sharing a Chrome tab or window with audio (Chrome on macOS, Windows or ChromeOS only) ([anywhere](https://support.google.com/meet/answer/17020724)). Coverage dates the in-person rollout to around Aug 2026 ([TechRepublic](https://www.techrepublic.com/article/news-google-meet-in-person-meeting-notes/)).
- **Controls in Meet.** Internal participants can stop notes unless host controls are on. A pencil icon shows on every screen. When chosen, screenshots of slides shown for 10 seconds or more trigger a banner: "Gemini may improve your notes with screenshots". "Also turn it on for future instances" is pre-selected ([help](https://support.google.com/meet/answer/14754931)).
- **Admin consent (May 2026).** Participants "on supported devices" must press Start, Join or Continue before notes, recording or transcription start. The setting is off by default and "There is no end user setting". Coverage depends on edition: Frontline Plus gets consent for notes, recordings and transcripts; Enterprise Starter for transcripts and recordings; Essentials editions for recording only ([Workspace Updates](https://workspaceupdates.googleblog.com/2026/04/require-explicit-consent-for-take-notes-with-Gemini-recordings-and-transcripts-in-Google-Meet.html)).
- **Gap (Inference).** For Zoom and Teams tab capture, Google's help page says only that "others can't join your session or view the notes unless you share the doc". It describes no participant notice. On a third-party call, the Meet pencil icon and the consent gate cannot appear, so Google's capture there is bot-free in the same sense as Granola's.

### Cal.com: Cal Video and Cal Notes

- **Cal Video.** Before a host starts recording or transcribing, a confirm dialog appears, and everyone is notified ([during a Cal Video meeting](https://cal.com/help/event-types/cal-video-meetings)). Transcription and captions go to **ElevenLabs** in the US. An admin must approve this once for the account. After that, every guest outside the account sees an **unticked checkbox on every join**, and Join stays disabled until they tick it. A guest who joined before approval keeps that call untranscribed ([ElevenLabs](https://cal.com/help/privacy-and-compliance/elevenlabs); [captions](https://cal.com/docs/features/cal-video-captions.md)). This is the most explicit per-guest consent gate among the five products. It only applies to Cal Video calls on RealtimeKit, not Daily.
- **Cal Notes (16 Nov).** Cal Desktop detects calls on Zoom, Meet, Teams, Slack and Cal Video and offers to take notes. "No bot joins the call." Transcription runs on the Mac, works offline, and audio is "never saved to disk". The transcript and the user's notes go to Cal.com's AI for the summary. Cal.com's own page says: "Because nothing joins the call, the people in it aren't told they're being transcribed. Let them know." ([Notes](https://cal.com/notes); [v7.0](https://cal.com/blog/calcom-v7-0)). Paid plans only. Cloud transcription (Scribe Turbo via ElevenLabs) needs Organizations or Enterprise ([by plan](https://cal.com/docs/features/cal-notes-assistant.md)).
- **Org kill switch.** **Turn off Cal.ai features** disables Cal Video transcription, AI notes and the assistant for the whole organization, owners included ([opt-out](https://cal.com/docs/features/organization-ai-opt-out.md)).

### Calendly Notetaker

At start time the bot joins and waits up to 15 minutes for the host. The host must **Approve** within about 90 seconds, or the bot leaves. If the user is not the host, the bot still joins on their behalf, but the meeting's host must admit and approve it. Attendees see "This meeting is being recorded" with **Got it** or **Leave meeting**, and a chat message is posted. "You're responsible for getting consent" ([what to expect, updated 26 Oct 2026](https://calendly.com/help/what-to-expect-when-notetaker-joins-your-meetings)). Calendly says it "never uses your recaps or data to train AI models" ([blog, 18 Aug 2026](https://calendly.com/blog/what-is-notetaker)).

### Granola

- **Default.** Capture is bot-free from device audio. Audio is used for transcription and then deleted. The user is "responsible for obtaining consent" ([security FAQ](https://docs.granola.ai/help-center/consent-security-privacy/security-privacy-data-faqs.md)). Individual users can turn on two notices: an automated chat message and the **Granola Watermark**, a virtual camera ([transparency](https://docs.granola.ai/help-center/consent-security-privacy/transparency-solutions/introduction.md)).
- **Enterprise additions in H2 2026:**
  - **Heads Up pages** put a link in the invite. Participants see an explanation and **Join meeting**. Each click is logged with meeting ID, timestamp and user agent "as an audit trail". Limits: only the organizer can add Heads Up, so meetings hosted by a customer "never have a Heads Up link". It is often skipped when a conference room is booked. Webex is unsupported ([Heads Up](https://docs.granola.ai/help-center/consent-security-privacy/heads-up-for-enterprise.md)).
  - **Stop Granola for everyone** (desktop ≥7.795.0, 13 Nov). A participant can choose **Join without Granola** → **Block Granola and join**, or stop it mid-call from the live presence page. Only the person who stopped it can resume. On an external call, it is not enforced against an outside Granola user whose workspace has neither Heads Up nor chat messages enabled ([stop transcription](https://docs.granola.ai/help-center/consent-security-privacy/stop-granola-transcription.md)).
  - **Transcribing policies** can require confirmation, warn with an override, or prevent capture. Triggers include external invitees, specific domains or people, in-person meetings (no active meeting app detected), end-to-end-encrypted Zoom, title keywords, or every meeting. Policies read the **calendar invite, not live attendance**, and miss people invited through mailing lists ([policies](https://docs.granola.ai/help-center/consent-security-privacy/transcribing-policies.md)).
- **Model training.** Basic and Business plans may use anonymised data by default. The opt-out is account-wide. Enterprise is opted out by default ([model training](https://docs.granola.ai/help-center/consent-security-privacy/model-training.md)).

### Fathom

- **Capture modes:** Bot Video, Bot-Free Video, Audio, Transcript. The bot banner ("Recording and taking notes") applies only to bot capture ([consent](https://help.fathom.video/en/articles/294272)).
- **Auto Request Recording Consent.** On Fathom 3.0+, every external attendee of every *scheduled* event gets an email about 24 hours ahead. Impromptu calls get none. On Zoom the user must be the host. On Meet and Teams attending is enough. A single "No, I'd prefer not to be recorded" turns auto-capture off for that meeting. But "a reply to the email isn't required to start recording", and "A lack of response should not be treated as consent". Attendees may get duplicate emails when several colleagues attend; Fathom calls this a known issue.
- **Chat notice.** Since Sep 2026, Team admins can enforce it for bot-free capture only. It is not supported in Slack huddles.
- **Org controls.** Since Aug 2026 admins can block bot-free capture entirely, and they can set capture and visibility defaults separately for external, internal and unscheduled meetings ([release notes](https://help.fathom.video/en/articles/6220097)).
- **Deletion requests.** "The meeting host is the data controller". An attendee who objects must ask the recording owner ([consent](https://help.fathom.video/en/articles/294272)).

### Consent models side by side

| Model | Who decides | Where an outsider can say no | Example |
|---|---|---|---|
| Per-join checkbox | Each guest, every join | Before joining | Cal Video with ElevenLabs |
| Admin-forced prompt | The host's admin | In the Meet UI (supported devices) | Google, since May 2026 |
| Host approval + banner | The host | Leave the meeting | Calendly Notetaker |
| Pre-meeting email, opt-out | The recorder; any single decline disables auto-capture | Reply to the email | Fathom |
| Invite page + stop button | The recorder's admin | Heads Up page or live link, if the recorder's workspace enabled them | Granola Enterprise |
| Advisory only | The recorder | Nowhere in product | Granola Basic/Business by default, Cal Notes, Google on Zoom/Teams, Meetily, Yogurt |

**Inference.** In every model except Cal Video's, the person being recorded has no account and no setting of their own. Whatever they can do depends on the *recorder's* configuration. That is the gap the plaintiffs in *Chamberlain* point at (§7).

---

## 6. Journey E: private notes vs transcript, then corrections

### What gets stored, and where

| | Transcript | User's own notes | AI summary | Owner of record | Retention |
|---|---|---|---|---|---|
| Google | Separate Doc (when on) | — | Doc in organizer's Drive → "Google Meet" folder; attached to the event | Organizer (third-party calls: whoever ran it) | Org's Meet retention policy ([anywhere](https://support.google.com/meet/answer/17020724)) |
| Cal Video | Stored with the booking | — | Recap with transcript email, kept on the booking | Host | Recording files 30 days. Booked-call transcripts stay until deleted. Room transcripts 30 days ([during a meeting](https://cal.com/help/event-types/cal-video-meetings); [ElevenLabs](https://cal.com/help/privacy-and-compliance/elevenlabs)) |
| Cal Notes | On device; sent to Cal.com AI for summary | Steer the summary | Template chosen from meeting title, or 1:1 | User | **Unknown** |
| Calendly | In recap | — | Recap; passcode-protectable | Host | **Unknown** |
| Granola | Cloud. Viewers on `notes.granola.ai` see none; in-app invitees can | **My notes** tab | **Enhanced** tab | Note owner | User choice of 1 day to 1 year. Enterprise adds "After notes generated" (~10 min) ([auto-deletion](https://docs.granola.ai/help-center/consent-security-privacy/transcript-auto-deletion.md)) |
| Fathom | Cloud, with video | Comments/highlights | Summary template | Recording owner ("data controller") | **Unknown** (not found in pages read) |

**Granola's split in detail.** Enhanced notes draw on the transcript, the user's typed notes, the calendar event and their profile. Lines that come from the user's own notes appear in black. A magnifier on each line shows the transcript quotes behind it, and clicking a quote jumps to that point in the transcript ([enhanced notes](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes.md)). Cal Notes copies the idea: "Jot down what matters, and your notes steer the summary" ([Notes](https://cal.com/notes)). Its shared link includes the summary and adds "your notes and the transcript only if you include them". The link is public to anyone who has it, but not indexed ([shared notes](https://cal.com/docs/features/shared-meeting-notes.md)).

**"Private" means different things:**

- Cal.com **private notes** are host prep text attached to a booking.
- Granola **My notes** are what the user typed during the meeting.
- Google calls *all* its output "private Gemini notes and transcripts". They are private to the people the organizer chooses: everyone invited, internal invitees only, or hosts only. "Invited guests" means people on the invite, not people who attended ([help](https://support.google.com/meet/answer/14754931)).
- Fathom admins could see "every meeting owned by members… including meetings marked Private" after an Oct 2026 setting, which is off by default ([release notes](https://help.fathom.video/en/articles/6220097)).

### Correcting a record

| | Fix the summary | Fix the transcript | What a fix overwrites |
|---|---|---|---|
| Google | Edit the Doc | Edit the transcript Doc | Nothing downstream |
| Granola | Edit Enhanced directly; or edit My notes and regenerate; or ask Chat to revise; or switch template. Edits apply to that note only ([enhanced notes](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes.md)) | Delete selected chunks in the Transcript tab, permanently (desktop). PII redaction (Enterprise, English) swaps detected values for labels, and only the owner can reveal them ([PII](https://docs.granola.ai/help-center/consent-security-privacy/pii-redaction.md)) | A synced HubSpot body: "Manual edits… will be overwritten" ([HubSpot](https://docs.granola.ai/help-center/sharing/integrations/hub-spot.md)). Salesforce records are updated on edit and **deleted** when the note is deleted or leaves an auto-sync folder ([Salesforce](https://docs.granola.ai/help-center/sharing/integrations/salesforce.md)) |
| Fathom | Custom instructions → Regenerate Summary → optionally "Apply to Future Summaries" (Premium/Team, web only) ([customizing](https://help.fathom.video/en/articles/3239809)) | **Trim** this section, everything before it, or everything after it. Video is trimmed too and it "cannot be undone" (support may restore it). Not supported for audio-only calls ([trimming](https://help.fathom.video/en/articles/295744)). A Team admin Compliance setting can forbid edits or trims ([release notes, Jun 2025](https://help.fathom.video/en/articles/6220097)) | HubSpot re-syncs "instantly". Edits made in HubSpot "may" be overwritten ([HubSpot](https://help.fathom.video/en/articles/448832)) |
| Calendly | No documented recap editing | Unknown | Recaps pushed to Salesforce/HubSpot |
| Cal Notes | Pick another template and "the summary is written again" | Unknown | Notion/Slack/Linear pushes |

**Deletion knocks out regeneration.** In Granola, once a transcript is deleted by auto-deletion or the API, notes "can't [be] regenerate[d]", and Chat only sees the notes. Turning auto-deletion on starts a **one-week cooldown**, so mistakes can be undone. Turning it off does not cancel deletions already scheduled ([auto-deletion](https://docs.granola.ai/help-center/consent-security-privacy/transcript-auto-deletion.md)). Granola's API can delete a transcript while keeping the note. Enterprise **legal holds** keep notes, transcripts and attachments for named custodians, who "see no change in the product" ([API index](https://docs.granola.ai/llms.txt)).

**Where errors come from (Press/Thread).**

- A practitioner audit of 20 transcripts found errors in 30%. The typical error was a tentative "maybe next quarter" written up as a commitment, and the author notes that errors "travel" into follow-ups ([HackerNoon](https://hackernoon.com/your-ai-meeting-summary-is-probably-missing-something)).
- Zoom users report action items assigned to people who never attended ([Zoom community](https://community.zoom.com/ai-companion-21/ai-companion-and-hallucinations-75452)).
- A Teams forum thread asks who verifies that a summary reflects "what was actually agreed" ([Tech Community](https://techcommunity.microsoft.com/discussions/microsoftteams/who-verifies-teams-meeting-summary-accurately-reflects-what-was-actually-agreed-/4542338)).
- For bot-free capture specifically, the weak point is **speaker attribution**. One HN builder of a hidden recorder: "I have what's been said, but not who said it" ([HN, 11 Nov 2026](https://news.ycombinator.com/item?id=50454625)). Another: local tools fail on "reliable local diarization and speaker identification" ([HN, 10 Aug 2026](https://news.ycombinator.com/item?id=49242739)).
- Granola documents per-platform **speaker tags** setups for Meet, Zoom and Teams to address this ([docs index](https://docs.granola.ai/llms.txt)).

**Inference.** No product found has a step where attendees review or approve the record. Corrections stay with the recorder, and when a CRM is synced, the notetaker's copy wins.

---

## 7. Journey F: the follow-up

| | How the draft is made | Who sends | Guards |
|---|---|---|---|
| **Granola suggested follow-ups** | Automatic for meetings with ≥1 external guest and ≤10 people. Uses transcript, calendar and **past Gmail threads**. It skips the draft when Slack is the active channel, another workspace member owns the follow-up, or there is a blocker ([follow-ups](https://docs.granola.ai/help-center/taking-notes/follow-up-emails.md)) | **Granola sends via Gmail** after the user clicks Send. Undo window ~10 s | Paid plans; Google sign-in only. Draft edits stay on the device. Suggestions expire after 3 days. Dismissed drafts cannot be restored. Gmail alias mismatches fail only at send time |
| **Granola Chat workflows** | On request: email, Slack message, or Google Calendar event | Granola, as the user, after **Send** or **Create event** | Placeholders must be filled. Warns about Slack Connect destinations with outsiders ([workflows](https://docs.granola.ai/help-center/getting-more-from-your-notes/workflows-in-chat.md)) |
| **Fathom** | Ask Fathom "draft a follow-up email" writes in the user's name and company (May 2026). The desktop post-call page has 1-click ChatGPT/Claude handoff ([release notes](https://help.fathom.video/en/articles/6220097)) | User copies it out | — |
| **Calendly** | "Notetaker also drafts a ready-to-send follow-up email" ([blog](https://calendly.com/blog/what-is-notetaker)) | User | Recaps are private by default |
| **Cal Notes** | Summary sent "as a Gmail draft", or to Notion, Slack, Linear (one ticket per open to-do) ([v7.0](https://cal.com/blog/calcom-v7-0); [Notes](https://cal.com/notes)) | User, from Gmail | — |
| **Google** | "Next steps" section in the notes Doc; recap email to the organizer | User | — |

**Change since mid-2026.** Granola now sends the email itself from inside the product, which goes past drafting. Every send path still needs a human click.

---

## 8. Legal and security record

- ***Chamberlain v. Granola*** (N.D. Cal. No. 3:26-cv-07926-EMC). Filed 30 Jul 2026 by a non-user. It names Granola, Inc. and Granola Labs Ltd., with seven counts including ECPA and CIPA §§631/632, and challenges default model training. It quotes the marketing line "Other people in the room won't know it's there". A First Amended Complaint (19 Oct) added a second plaintiff. On 20 Nov Granola moved to compel individual arbitration and to dismiss. Oppositions are due 8 Jan 2027, replies 12 Feb, and the hearing is 25 Feb 2027. Sources: a docket chronology by a competing notetaker vendor, checked against CourtListener on 3 Dec ([Voibe, updated 3 Dec 2026](https://www.getvoibe.com/resources/granola-lawsuit/)), plus law-firm alerts ([Barnes & Thornburg, 12 Aug](https://btlaw.com/en/insights/alerts/2026/what-the-granola-class-action-means-for-companies-building-and-deploying-conversation-capture-tools); [Holland & Knight, 6 Aug](https://www.hklaw.com/en/insights/publications/2026/08/the-wave-continues-to-build)). We did not read the docket directly.
- ***In re Otter.AI Privacy Litigation*** (No. 5:25-cv-06911-EKL). On 13 Aug 2026 the court dismissed some claims and kept the core wiretap and CIPA claims. It did not accept, at the pleading stage, Otter's argument that it is only an extension of the host, because it allegedly kept data for its own model development ([Baird Holm, 24 Aug](https://www.bairdholm.com/blog/core-privacy-claims-against-ai-note-taking-platform-survive-dismissal/)). **Inference.** This is the "own commercial purposes" theory that default-on training in any notetaker invites.
- **Privilege and discovery.** The NYT (9 May 2026) reported lawyers' worry that notetakers may waive privilege. The top HN reply argued the bigger risk is that "casual conversations [become] a permanent record… completely discoverable" ([HN, 192 comments](https://news.ycombinator.com/item?id=48093043)).
- **Exposure incident (adjacent vendor).** A researcher reported more than 180k tl;dv meetings reachable through public sharing. tl;dv fixed it and described the data as public-shared ([HN, 10 Aug 2026, 195 comments](https://news.ycombinator.com/item?id=49242739)). This is relevant because Granola and Cal Notes both offer "anyone with the link" sharing.
- **Granola's published post-mortems** (2025): an AssemblyAI key was exposed in the iOS TestFlight build, affecting 333 beta testers and taking months to triage ([post-mortem](https://docs.granola.ai/help-center/policies/security-reports/post-mortem-assembly-ai-api-key-exposure.md)). Workspace auto-join trusted email domain alone, so legacy unmanaged Google accounts could join ([post-mortem](https://docs.granola.ai/help-center/policies/security-reports/post-mortem-legacy-unmanaged-google-accounts-workspace-auto-join.md)). Both were fixed in 2025.

---

## 9. Practitioner voice

**Praise and adoption (Thread/X, anecdote).**

- One founder runs Notion as the company OS with Fathom recording every call, and takes no notes. This was the most-saved post in the discovery pass, at about 570 bookmarks ([X, 9 Oct](https://x.com/coreyganim/status/2108501395854803180)).
- Several founders paste Fathom or Granola transcripts into Claude or an OpenAI assistant for topic notes, prep and follow-ups, and still edit the drafts before sending ([X, 19 Oct](https://x.com/InsendoMicah/status/2111992695770194205); [X, 12 Dec](https://x.com/gracepace_/status/2131549518231736579)).
- An HN commenter describes Granola output → Poke → Todoist as "a bloody useful workflow" ([HN, 2 Jul 2026](https://news.ycombinator.com/item?id=48755439)).

**Dissent.**

- Joan Westenberg's "I'm Begging You to Leave Your AI Note-Taker at Home" (Jul 2026) drew a 101-comment rebuttal thread ([HN](https://news.ycombinator.com/item?id=48823024)). One board member reported an unannounced AI attendee that "poses issues for formalisms like board minutes" ([HN](https://news.ycombinator.com/item?id=48755439)).
- A high-reach user dropped Granola for Wispr Flow ([X, 16 Nov](https://x.com/BrianRoemmele/status/2122374135288303963)).
- MSP technicians report notetaker bots rejoining meetings, and Zoom users ask for a switch that blocks all bots ([Zoom community](https://community.zoom.com/meetings-2/how-do-i-disable-ai-notetakers-otter-ai-read-ai-fireflies-ai-etc-from-joining-our-meetings-17388/index2.html)).

**On Cal.com closing its source** ([HN, 15 Apr 2026, 317 comments](https://news.ycombinator.com/item?id=47780456)):

- Simon Willison pointed to Drew Breunig's argument for the opposite conclusion, that token-priced auditing makes open code *more* valuable.
- Thunderbird's project head said Thunderbird Appointment "will always be open source".
- Others called the move "a business decision, not a security decision".
- The critical coverage holds: "a selective reading", and "whether AI was the catalyst or the perfect scapegoat" ([It's FOSS](https://itsfoss.com/news/cal-com-goes-proprietary/); [The New Stack](https://thenewstack.io/cal-com-codebase-security-ai/)).

**Missing evidence.** No firsthand founder or agency account of daily Cal.com hosted use turned up in Sep–Dec 2026. No independent accuracy test of Calendly Notetaker was found.

---

## 10. Open source

GitHub API, 13 Dec 2026. "Commits since 13 Sep" counts the default branch and stops at 100.

| Project | Role | License | Stars | Latest release | Commits since 13 Sep | Notes |
|---|---|---|---|---|---|---|
| [calcom/cal.diy](https://github.com/calcom/cal.diy) | Scheduler | MIT | 50.8k | v6.2.0, 1 Mar 2026 | 21 (last 13 Nov) | Community fork after the April close. Docs say "strictly recommended for personal, non-production use" ([It's FOSS](https://itsfoss.com/news/cal-com-goes-proprietary/)) |
| [thunderbird/appointment](https://github.com/thunderbird/appointment) | Scheduler | MPL-2.0 | 562 | r-0964, 12 Nov 2026 | 61 | Mozilla-backed. Small but steady |
| [lukevella/rallly](https://github.com/lukevella/rallly) | Group polls | AGPL-3.0 | 5.4k | v4.17.2, 23 Nov 2026 | ≥100 | Active, solo-led |
| [alextselegidis/easyappointments](https://github.com/alextselegidis/easyappointments) | Booking | GPL-3.0 | 4.5k | 1.6.1, 19 Oct 2026 | 41 | PHP, 12 years old |
| [Zackriya-Solutions/meetily](https://github.com/Zackriya-Solutions/meetily) | Local notetaker | MIT | 33.5k | v0.5.0, 14 Nov 2026 | 83 | Speaker ID, MCP and exports sold as PRO |
| [fastrepl/anarlog](https://github.com/fastrepl/anarlog) (ex-Hyprnote) | Local notetaker | MIT | 10.1k | desktop v2.0.15, 13 Dec 2026 | ≥100 | YC S25. Near-daily releases |
| [FrigadeHQ/yogurt](https://github.com/FrigadeHQ/yogurt) | Local notetaker | MIT | 4.8k | v0.3.117, 11 Dec 2026 | ≥100 | **Created 10 Nov 2026.** Too young to call established. whisper.cpp + llama.cpp; names speakers from Zoom/Teams/Meet; local MCP exposes attendee names and emails to any local app when enabled ([README](https://github.com/FrigadeHQ/yogurt); [Show HN, 308 pts](https://news.ycombinator.com/item?id=50454625)) |

**Cal.diy's scope.** Routing forms, workflows, teams/organizations, instant booking, attributes, SSO, insights and API v1 were removed. The scheduling engine, booking flows, app store and API v2 remain ([Cal.diy post](https://cal.com/blog/cal-diy-open-source-to-closed-source)). The repo agrees: a `remove_routing_forms` migration in March and no `ee` package ([migrations](https://github.com/calcom/cal.diy/tree/main/packages/prisma/migrations)). Since the split, the hosted product has added Cal Notes, the ElevenLabs consent gate, Cal Events and private-note delivery modes. None of these is in the fork (**Inference**, from comparing docs with the repo's November activity, which is mostly removals).

**Notice in local tools.** Yogurt's README tells users to "let the other people on the call know you're recording". Like Meetily and Anarlog, it ships no participant-facing notice. The consent question in *Chamberlain* applies to all of them as much as to Granola.

No maintained open-source project was found that covers routing, reschedule rules, no-show handling, capture and CRM follow-up end to end.

---

## 11. Cross-product findings

1. **Schedulers now capture meetings, and notetakers now act after them.** In H2 2026 Calendly (Aug) and Cal.com (Nov) added capture. Granola added sending and scheduling. Google extended capture to rival meeting platforms.
2. **Bot-free capture is standard, and notice is optional.** Granola, Fathom, Cal Notes, Google (on Zoom/Teams) and the OSS tools all record without a visible participant. Only Granola Enterprise and Fathom Teams can *enforce* a notice. Cal Video is the only one that gates a guest's own join.
3. **No-show detection exists only where the scheduler hosts the video.** Cal Video can detect host and guest absence. Calendly, which now has a bot in the meeting, still relies on hand marks.
4. **Reschedule rules apply only inside the scheduler.** Policy text is unenforced in Calendly, Google lets bookers cancel but not reschedule, and edits made in a synced calendar can bypass host-assignment rules.
5. **The user's notes steering the summary** is Granola's model, and Cal Notes copied it. Google, Fathom and Calendly summarise the transcript alone.
6. **Corrections flow outward and never back.** Notetaker edits overwrite CRM copies, and CRM edits can be lost. Transcript deletion blocks regeneration. No attendee review step exists.
7. **The person being recorded has almost no controls.** Outside Cal Video's checkbox, a non-user's options depend on the recorder's plan and admin settings. That gap is the core of *Chamberlain* and of the surviving claims against Otter.

---

## 12. Unknowns

- Retention periods for Fathom and Calendly recaps and transcripts were not found in the pages read.
- Whether Calendly recaps can be edited, and whether Notetaker attendance feeds no-show marks.
- Cal Notes: where on-device transcripts are stored, retention, and transcript editing.
- Calendly Standard Plus and Teams Plus list prices on the live page (third-party figures only).
- Google third-party-call capture: whether the May 2026 admin consent setting has any effect outside Meet.
- The contents of Granola's 20 Nov motions. Only docket entries are public.
- Reddit could not be read directly, so forum evidence here comes from vendor communities and Hacker News.
